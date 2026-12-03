import { ReactNode, useEffect } from 'react'

export function Modal({ title, onClose, children, wide }: { title: string; onClose: () => void; children: ReactNode; wide?: boolean }) {
  useEffect(() => {
    const fn = (e: KeyboardEvent) => e.key === 'Escape' && onClose()
    window.addEventListener('keydown', fn)
    return () => window.removeEventListener('keydown', fn)
  }, [onClose])
  return (
    <div className="modal-mask" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className="modal" style={wide ? { width: 760 } : undefined}>
        <h2>{title}</h2>
        {children}
      </div>
    </div>
  )
}

export interface Toast { id: number; text: string; error?: boolean }

export function Toasts({ items }: { items: Toast[] }) {
  return (
    <div className="toasts">
      {items.map((t) => (
        <div key={t.id} className={`toast${t.error ? ' error' : ''}`}>{t.text}</div>
      ))}
    </div>
  )
}

export function StatusBadge({ status }: { status: string }) {
  const map: Record<string, [string, string]> = {
    queued: ['', '排队中'],
    running: ['blue', '运行中'],
    done: ['green', '完成'],
    error: ['red', '失败'],
    cancelled: ['amber', '已取消'],
  }
  const [cls, label] = map[status] ?? ['', status]
  return <span className={`badge ${cls}`}>{status === 'running' && <span className="spin" style={{ marginRight: 5 }} />}{label}</span>
}

export function ProgressBar({ current, total, state }: { current: number; total: number; state?: string }) {
  const pct = total > 0 ? Math.min(100, Math.round((current / total) * 100)) : 0
  return (
    <div className={`progress ${state === 'done' ? 'done' : state === 'error' ? 'error' : ''}`}>
      <div style={{ width: `${state === 'done' ? 100 : pct}%` }} />
    </div>
  )
}
