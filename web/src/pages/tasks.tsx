import { useEffect, useState } from 'react'
import { api, Task, CollectionRow, fmtTime, fmtDuration } from '../api'
import { StatusBadge, ProgressBar } from '../ui'

type Notify = (text: string, error?: boolean) => void

function TaskCard({ t, notify }: { t: Task; notify: Notify }) {
  const [showLogs, setShowLogs] = useState(t.status === 'running')
  const cancel = async () => {
    try { await api(`/api/tasks/${t.id}/cancel`, { method: 'POST' }); notify('已请求取消') }
    catch (e: any) { notify(e.message, true) }
  }
  const params: string[] = []
  if (t.type === 'update') {
    params.push(t.params.collections?.length ? `集合: ${(t.params.collections as string[]).join(', ')}` : '全部集合')
  } else {
    params.push(t.params.collection ? `集合: ${t.params.collection}` : '全部待嵌入文档')
    if (t.params.force) params.push('强制全量')
    params.push(`分块: ${t.params.chunkStrategy ?? 'regex'}`)
  }
  const pct = t.progress && t.progress.total > 0 ? Math.round((t.progress.current / t.progress.total) * 100) : null
  return (
    <div className="task-card">
      <div className="task-head">
        <span className="t">#{t.id} {t.type === 'update' ? '索引更新' : '向量嵌入'}</span>
        <StatusBadge status={t.status} />
        <span className="mono" style={{ color: 'var(--muted)', fontSize: 12 }}>{params.join(' · ')}</span>
        <span className="time">{fmtTime(t.createdAt)} · {fmtDuration(t)}</span>
        {(t.status === 'running' || t.status === 'queued') && <button className="small danger" onClick={cancel}>取消</button>}
      </div>
      {t.progress && t.status !== 'queued' && (
        <>
          <ProgressBar current={t.progress.current} total={t.progress.total} state={t.status} />
          <div className="mono" style={{ color: 'var(--muted)', fontSize: 11.5 }}>
            {t.status === 'running'
              ? `${t.progress.current}/${t.progress.total} ${t.progress.unit}${pct !== null ? ` (${pct}%)` : ''} ${t.progress.detail ?? ''}`
              : t.status === 'done' ? '100%' : `${t.progress.current}/${t.progress.total} ${t.progress.unit}`}
          </div>
        </>
      )}
      {t.error && <div className="task-error">{t.error}</div>}
      {t.logs.length > 0 && (
        <>
          <button className="small" style={{ marginTop: 8 }} onClick={() => setShowLogs(!showLogs)}>{showLogs ? '收起日志' : `日志 (${t.logs.length})`}</button>
          {showLogs && <div className="task-logs">{t.logs.join('\n')}</div>}
        </>
      )}
    </div>
  )
}

export default function Tasks({ tasks, notify }: { tasks: Task[]; notify: Notify }) {
  const [cols, setCols] = useState<CollectionRow[]>([])
  const [type, setType] = useState<'update' | 'embed'>('update')
  const [scope, setScope] = useState<string>('')      // '' = all
  const [force, setForce] = useState(false)
  const [strategy, setStrategy] = useState<'regex' | 'auto'>('regex')
  const [confirmForce, setConfirmForce] = useState(false)

  useEffect(() => { void api<CollectionRow[]>('/api/collections').then(setCols).catch(() => {}) }, [])

  const submit = async () => {
    try {
      if (type === 'update') {
        await api('/api/tasks/update', { method: 'POST', body: { collections: scope ? [scope] : null } })
        notify('索引更新任务已提交')
      } else {
        await api('/api/tasks/embed', { method: 'POST', body: { force, collection: scope || null, chunkStrategy: strategy } })
        notify('嵌入任务已提交')
      }
      setForce(false)
    } catch (e: any) { notify(e.message, true) }
  }

  const start = () => {
    if (type === 'embed' && force) setConfirmForce(true)
    else void submit()
  }

  const sorted = tasks.slice().sort((a, b) => b.id - a.id)

  return (
    <div>
      <h1 className="page-title">任务中心</h1>
      <p className="page-sub">索引更新与向量嵌入串行执行；嵌入与外部 CLI 通过索引锁互斥</p>

      <div className="panel">
        <h3>新建任务</h3>
        <div className="btn-row" style={{ marginBottom: 12 }}>
          <label className="check"><input type="radio" checked={type === 'update'} onChange={() => setType('update')} />索引更新（扫描文件变化）</label>
          <label className="check" style={{ marginLeft: 12 }}><input type="radio" checked={type === 'embed'} onChange={() => setType('embed')} />向量嵌入（语义搜索）</label>
        </div>
        <div className="btn-row">
          <select value={scope} onChange={(e) => setScope(e.target.value)} style={{ width: 220 }}>
            <option value="">{type === 'update' ? '全部集合' : '全部待嵌入文档'}</option>
            {cols.map((c) => <option key={c.name} value={c.name}>{c.name}{type === 'embed' && c.needsEmbedding > 0 ? `（${c.needsEmbedding} 待嵌入）` : ''}</option>)}
          </select>
          {type === 'embed' && (
            <>
              <select value={strategy} onChange={(e) => setStrategy(e.target.value as any)} style={{ width: 200 }}>
                <option value="regex">regex 分块（默认）</option>
                <option value="auto">auto 分块（代码 AST）</option>
              </select>
              <label className="check"><input type="checkbox" checked={force} onChange={(e) => setForce(e.target.checked)} />强制全量重嵌</label>
            </>
          )}
          <button className="primary" onClick={start}>提交任务</button>
        </div>
        {type === 'embed' && <div className="hint">首次嵌入会自动下载本地 GGUF 嵌入模型（约 300MB）；切换嵌入模型后必须强制全量重嵌，向量不跨模型兼容。</div>}
        {type === 'update' && <div className="hint">若集合配置了 update 钩子（如 git pull），会先执行钩子再扫描；任一钩子失败将中止整轮更新。</div>}
      </div>

      {sorted.length === 0 ? <div className="panel empty-tip">还没有任务记录</div>
        : sorted.map((t) => <TaskCard key={t.id} t={t} notify={notify} />)}

      {confirmForce && (
        <div className="modal-mask" onMouseDown={(e) => e.target === e.currentTarget && setConfirmForce(false)}>
          <div className="modal">
            <h2>确认强制全量重嵌？</h2>
            <p>将清空{scope ? `集合 ${scope} 的` : '全部'}现有向量并重新生成，期间语义搜索不可用，耗时取决于文档量。</p>
            <div className="btn-row">
              <button onClick={() => setConfirmForce(false)}>取消</button>
              <button className="danger" onClick={() => { setConfirmForce(false); void submit() }}>确认重嵌</button>
            </div>
          </div>
        </div>
      )}
    </div>
  )
}
