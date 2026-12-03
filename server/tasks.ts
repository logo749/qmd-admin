/**
 * Serial task queue for update / embed runs with SSE progress broadcast.
 * All index-mutating jobs run one at a time; embed additionally contends with
 * external CLI runs through qmd's own per-index lock (EmbedLockBusyError).
 */
import { EmbedLockBusyError } from '@tobilu/qmd'
import { getStore, pendingEmbeddings } from './store'

export type TaskType = 'update' | 'embed'
export type TaskStatus = 'queued' | 'running' | 'done' | 'error' | 'cancelled'

export interface Task {
  id: number
  type: TaskType
  params: Record<string, unknown>
  status: TaskStatus
  progress: { current: number; total: number; unit: string; detail?: string } | null
  logs: string[]
  result: unknown
  error: string | null
  createdAt: number
  startedAt: number | null
  finishedAt: number | null
}

const MAX_TASKS = 60
const MAX_LOGS = 400
let nextId = 1
const tasks: Task[] = []
const queue: Task[] = []
let running: Task | null = null
let abort: AbortController | null = null

type Listener = (event: string, data: unknown) => void
const listeners = new Set<Listener>()

export function subscribe(fn: Listener): () => void {
  listeners.add(fn)
  return () => listeners.delete(fn)
}

function emit(event: string, data: unknown) {
  for (const fn of listeners) {
    try { fn(event, data) } catch { /* drop broken listener */ }
  }
}

function snapshot(t: Task) {
  return { ...t, logs: t.logs.slice(-80) }
}

function log(t: Task, line: string) {
  t.logs.push(line)
  if (t.logs.length > MAX_LOGS) t.logs.splice(0, t.logs.length - MAX_LOGS)
}

export function listTasks(): Task[] {
  return tasks.map(snapshot)
}

export function getTask(id: number): Task | undefined {
  return tasks.find((t) => t.id === id)
}

export function enqueue(type: TaskType, params: Record<string, unknown>): Task {
  const t: Task = {
    id: nextId++,
    type,
    params,
    status: 'queued',
    progress: null,
    logs: [],
    result: null,
    error: null,
    createdAt: Date.now(),
    startedAt: null,
    finishedAt: null,
  }
  tasks.push(t)
  if (tasks.length > MAX_TASKS) tasks.splice(0, tasks.length - MAX_TASKS)
  queue.push(t)
  emit('task', snapshot(t))
  void drain()
  return t
}

export function cancel(id: number): boolean {
  const t = getTask(id)
  if (!t) return false
  if (t.status === 'queued') {
    const i = queue.indexOf(t)
    if (i >= 0) queue.splice(i, 1)
    finish(t, 'cancelled', null, '排队中被取消')
    return true
  }
  if (t.status === 'running' && running === t && abort) {
    log(t, '收到取消请求，等待当前批次安全退出…')
    abort.abort()
    return true
  }
  return false
}

function finish(t: Task, status: TaskStatus, result: unknown, error: string | null) {
  t.status = status
  t.result = result
  t.error = error
  t.finishedAt = Date.now()
  emit('task', snapshot(t))
}

let draining = false
async function drain() {
  if (draining) return
  draining = true
  try {
    while (queue.length > 0) {
      const t = queue.shift()!
      running = t
      abort = new AbortController()
      t.status = 'running'
      t.startedAt = Date.now()
      emit('task', snapshot(t))
      try {
        const result = t.type === 'update' ? await runUpdate(t, abort.signal) : await runEmbed(t, abort.signal)
        finish(t, abort.signal.aborted ? 'cancelled' : 'done', result, abort.signal.aborted ? '已取消（部分完成）' : null)
      } catch (err) {
        if (err instanceof EmbedLockBusyError) {
          finish(t, 'error', null, '另一个嵌入进程（CLI 或其他 SDK 实例）正持有该索引的嵌入锁，请稍后重试。')
        } else if (abort.signal.aborted) {
          finish(t, 'cancelled', null, '已取消（部分完成）')
        } else {
          const msg = err instanceof Error ? err.message : String(err)
          log(t, `错误: ${msg}`)
          finish(t, 'error', null, msg)
        }
      } finally {
        running = null
        abort = null
      }
    }
  } finally {
    draining = false
  }
}

// Throttle progress events so a 20k-file scan does not flood SSE.
function throttledProgress(t: Task, unit: string) {
  let last = 0
  return (current: number, total: number, detail?: string) => {
    t.progress = { current, total, unit, detail }
    const now = Date.now()
    if (now - last > 120 || current === total) {
      last = now
      emit('task', snapshot(t))
    }
  }
}

async function runUpdate(t: Task, signal: AbortSignal) {
  const store = await getStore()
  const collections = (t.params.collections as string[] | undefined)?.filter(Boolean)
  log(t, `开始重建索引${collections?.length ? `（集合: ${collections.join(', ')}）` : '（全部集合）'}`)
  const onProgress = throttledProgress(t, 'files')
  const result = await store.update({
    collections: collections?.length ? collections : undefined,
    signal,
    onProgress: ({ collection, file, current, total }) => {
      onProgress(current, total, `${collection}/${file}`)
    },
  })
  log(t, `完成: 新增 ${result.indexed}，更新 ${result.updated}，未变 ${result.unchanged}，移除 ${result.removed}，跳过 ${result.skipped}`)
  if (result.needsEmbedding > 0) log(t, `有 ${result.needsEmbedding} 个文档等待生成向量（可运行嵌入任务）`)
  t.progress = { current: 1, total: 1, unit: 'done' }
  return result
}

async function runEmbed(t: Task, signal: AbortSignal) {
  const store = await getStore()
  const force = t.params.force === true
  const collection = (t.params.collection as string | undefined) || undefined
  const chunkStrategy = t.params.chunkStrategy === 'auto' ? 'auto' as const : 'regex' as const
  const pending = pendingEmbeddings(store, collection)
  log(t, `开始生成向量嵌入${collection ? `（集合: ${collection}）` : ''}，待处理 ${pending} 个文档${force ? '，强制全量重建' : ''}，分块策略 ${chunkStrategy}`)
  if (force) log(t, '注意: 强制模式会清空现有向量后重新生成')
  const onProgress = throttledProgress(t, 'chunks')
  const result = await store.embed({
    force,
    collection,
    chunkStrategy,
    signal,
    onProgress: (p) => {
      onProgress(p.chunksEmbedded, p.totalChunks, `${p.chunksEmbedded}/${p.totalChunks} chunks`)
      if (p.errors > 0) t.progress!.detail += `（${p.errors} 个失败重试中）`
    },
  })
  if (result.nothingToDo) log(t, '没有待嵌入的文档，索引已是最新')
  else log(t, `完成: ${result.docsProcessed} 个文档 / ${result.chunksEmbedded} 个分块，耗时 ${(result.durationMs / 1000).toFixed(1)}s，失败 ${result.errors}`)
  t.progress = { current: 1, total: 1, unit: 'done' }
  return result
}
