// Tiny API client + shared types
export async function api<T = any>(path: string, opts?: { method?: string; body?: unknown }): Promise<T> {
  const res = await fetch(path, {
    method: opts?.method ?? 'GET',
    headers: opts?.body !== undefined ? { 'content-type': 'application/json' } : undefined,
    body: opts?.body !== undefined ? JSON.stringify(opts.body) : undefined,
  })
  const data = await res.json().catch(() => ({}))
  if (!res.ok) throw new Error((data as any).error ?? `${res.status} ${res.statusText}`)
  return data as T
}

export interface CollectionRow {
  name: string
  pwd: string
  glob_pattern: string
  doc_count: number
  active_count: number
  last_modified: string | null
  includeByDefault: boolean
  ignore: string[]
  updateHook: string | null
  contextCount: number
  needsEmbedding: number
}

export interface TreeNode {
  name: string
  path: string
  type: 'dir' | 'file'
  context?: string
  children?: TreeNode[]
}

export interface Task {
  id: number
  type: 'update' | 'embed'
  params: Record<string, any>
  status: 'queued' | 'running' | 'done' | 'error' | 'cancelled'
  progress: { current: number; total: number; unit: string; detail?: string } | null
  logs: string[]
  result: any
  error: string | null
  createdAt: number
  startedAt: number | null
  finishedAt: number | null
}

export interface StatusResp {
  status: {
    totalDocuments: number
    needsEmbedding: number
    hasVectorIndex: boolean
    pendingMetadata: number
    collections: { name: string; path: string | null; documents: number; lastUpdated: string; metadataKeyCount: number }[]
  }
  health: { needsEmbedding: number; totalDocs: number; daysStale: number | null }
  globalContext: string | null
  collectionsWithoutContext: string[]
  missingTopLevel: Record<string, string[]>
  contextCount: number
  dbPath: string
  configPath: string
  runningTask: number | null
}

export function fmtTime(ts: number | string | null): string {
  if (!ts) return '—'
  const d = typeof ts === 'number' ? new Date(ts) : new Date(ts)
  if (isNaN(d.getTime())) return '—'
  return d.toLocaleString('zh-CN', { month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit' })
}

export function fmtDuration(t: Task): string {
  if (!t.startedAt) return '—'
  const end = t.finishedAt ?? Date.now()
  const s = (end - t.startedAt) / 1000
  return s < 60 ? `${s.toFixed(1)}s` : `${Math.floor(s / 60)}m${Math.round(s % 60)}s`
}
