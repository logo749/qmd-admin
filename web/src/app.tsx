import { useCallback, useEffect, useRef, useState } from 'react'
import { api, StatusResp, Task, fmtTime } from './api'
import { Toasts, Toast } from './ui'
import Dashboard from './pages/dashboard'
import Collections from './pages/collections'
import Tasks from './pages/tasks'

type Tab = 'dashboard' | 'collections' | 'tasks'

export default function App() {
  const [tab, setTab] = useState<Tab>('dashboard')
  const [tasks, setTasks] = useState<Task[]>([])
  const [toasts, setToasts] = useState<Toast[]>([])
  const [status, setStatus] = useState<StatusResp | null>(null)
  const [statusErr, setStatusErr] = useState<string | null>(null)
  const toastId = useRef(1)

  const notify = useCallback((text: string, error = false) => {
    const id = toastId.current++
    setToasts((ts) => [...ts, { id, text, error }])
    setTimeout(() => setToasts((ts) => ts.filter((t) => t.id !== id)), error ? 6000 : 3500)
  }, [])

  const refreshStatus = useCallback(async () => {
    try {
      setStatus(await api<StatusResp>('/api/status'))
      setStatusErr(null)
    } catch (e: any) {
      setStatusErr(e.message)
    }
  }, [])

  useEffect(() => { void refreshStatus() }, [refreshStatus])

  // shared SSE stream for task updates
  useEffect(() => {
    const es = new EventSource('/api/tasks/events')
    es.addEventListener('snapshot', (e) => setTasks(JSON.parse((e as MessageEvent).data)))
    es.addEventListener('task', (e) => {
      const t: Task = JSON.parse((e as MessageEvent).data)
      setTasks((prev) => {
        const i = prev.findIndex((x) => x.id === t.id)
        if (i < 0) return [...prev, t]
        const next = prev.slice()
        next[i] = t
        return next
      })
      if (t.status === 'done' || t.status === 'error' || t.status === 'cancelled') void refreshStatus()
    })
    return () => es.close()
  }, [refreshStatus])

  const running = tasks.some((t) => t.status === 'running' || t.status === 'queued')

  return (
    <div className="shell">
      <aside className="sidebar">
        <div className="logo">qmd<span>·admin</span></div>
        <div className={`nav-item${tab === 'dashboard' ? ' active' : ''}`} onClick={() => setTab('dashboard')}>仪表盘</div>
        <div className={`nav-item${tab === 'collections' ? ' active' : ''}`} onClick={() => setTab('collections')}>集合与上下文</div>
        <div className={`nav-item${tab === 'tasks' ? ' active' : ''}`} onClick={() => setTab('tasks')}>
          任务中心 {running && <span className="spin" />}
        </div>
        <div className="sidebar-footer">
          {status ? <>index: {status.dbPath.replace(/^\/home\/[^/]+/, '~')}<br />up {Math.round(status.uptimeSec / 60)}m</> : statusErr ?? '连接中…'}
        </div>
      </aside>
      <main className="main">
        {tab === 'dashboard' && <Dashboard status={status} refresh={refreshStatus} notify={notify} goTasks={() => setTab('tasks')} goCollections={() => setTab('collections')} />}
        {tab === 'collections' && <Collections notify={notify} refresh={refreshStatus} running={running} />}
        {tab === 'tasks' && <Tasks tasks={tasks} notify={notify} />}
      </main>
      <Toasts items={toasts} />
    </div>
  )
}
