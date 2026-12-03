import { useState } from 'react'
import { api, StatusResp, fmtTime } from '../api'

export default function Dashboard({ status, refresh, notify, goTasks, goCollections }: {
  status: StatusResp | null
  refresh: () => Promise<void>
  notify: (text: string, error?: boolean) => void
  goTasks: () => void
  goCollections: () => void
}) {
  const [gc, setGc] = useState<string | null>(null)
  const [saving, setSaving] = useState(false)
  if (!status) return <div className="empty-tip">加载索引状态…</div>

  const st = status.status
  const todos: { text: string; action?: () => void; actionLabel?: string }[] = []
  if (st.needsEmbedding > 0) todos.push({ text: `${st.needsEmbedding} 个文档已索引但缺少向量，语义搜索不可用`, action: goTasks, actionLabel: '去生成向量' })
  if (st.pendingMetadata > 0) todos.push({ text: `${st.pendingMetadata} 个文档的 frontmatter 元数据待重新提取`, action: goTasks, actionLabel: '去重建索引' })
  for (const name of status.collectionsWithoutContext) {
    todos.push({ text: `集合 ${name} 还没有任何 context，检索质量会受影响`, action: goCollections, actionLabel: '去补充' })
  }
  for (const [col, paths] of Object.entries(status.missingTopLevel)) {
    if (status.collectionsWithoutContext.includes(col)) continue
    todos.push({ text: `${col} 有 ${paths.length} 个顶层目录缺 context（${paths.slice(0, 3).join('、')}${paths.length > 3 ? '…' : ''}）`, action: goCollections, actionLabel: '去补充' })
  }
  if (!status.globalContext) todos.push({ text: '未设置全局 context（对所有集合生效的总体描述）' })

  const saveGlobal = async () => {
    setSaving(true)
    try {
      await api('/api/global-context', { method: 'PUT', body: { text: gc } })
      notify('全局 context 已保存')
      setGc(null)
      await refresh()
    } catch (e: any) { notify(e.message, true) } finally { setSaving(false) }
  }

  const runUpdateAll = async () => {
    try {
      await api('/api/tasks/update', { method: 'POST', body: {} })
      notify('已提交全量索引更新任务')
      goTasks()
    } catch (e: any) { notify(e.message, true) }
  }

  return (
    <div>
      <h1 className="page-title">仪表盘</h1>
      <p className="page-sub">索引健康总览 · 数据目录内的独立索引，不影响 CLI 默认索引</p>

      <div className="stat-grid">
        <div className="stat"><div className="v">{st.totalDocuments}</div><div className="k">已索引文档</div></div>
        <div className={`stat ${st.needsEmbedding > 0 ? 'warn' : 'ok'}`}><div className="v">{st.needsEmbedding}</div><div className="k">待生成向量</div></div>
        <div className={`stat ${st.pendingMetadata > 0 ? 'warn' : ''}`}><div className="v">{st.pendingMetadata}</div><div className="k">待提取元数据</div></div>
        <div className={`stat ${st.hasVectorIndex ? 'ok' : ''}`}><div className="v">{st.hasVectorIndex ? '就绪' : '未建'}</div><div className="k">向量索引</div></div>
        <div className="stat"><div className="v">{status.health.daysStale ?? '—'}</div><div className="k">索引滞后（天）</div></div>
        <div className="stat"><div className="v">{status.contextCount}</div><div className="k">context 条目</div></div>
      </div>

      <div className="btn-row" style={{ marginBottom: 16 }}>
        <button className="primary" onClick={runUpdateAll}>更新全部索引</button>
        <button onClick={goTasks}>生成向量嵌入</button>
        <button onClick={() => void refresh()}>刷新状态</button>
      </div>

      <div className="panel">
        <h3>待处理事项</h3>
        {todos.length === 0 ? <div style={{ color: 'var(--green)' }}>索引状态良好，没有待办 ✓</div> : (
          <table>
            <tbody>
              {todos.map((t, i) => (
                <tr key={i}>
                  <td>{t.text}</td>
                  <td style={{ width: 110, textAlign: 'right' }}>
                    {t.action && <button className="small" onClick={t.action}>{t.actionLabel}</button>}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>

      <div className="panel">
        <h3>集合概览</h3>
        {st.collections.length === 0 ? (
          <div className="empty-tip">还没有集合，去「集合与上下文」添加第一个目录</div>
        ) : (
          <table>
            <thead><tr><th>集合</th><th>路径</th><th>文档数</th><th>元数据键</th><th>最近更新</th></tr></thead>
            <tbody>
              {st.collections.map((c) => (
                <tr key={c.name} className="clickable" onClick={goCollections}>
                  <td className="mono">{c.name}</td>
                  <td className="mono" style={{ color: 'var(--muted)' }}>{c.path}</td>
                  <td className="mono">{c.documents}</td>
                  <td className="mono">{c.metadataKeyCount}</td>
                  <td className="mono">{fmtTime(c.lastUpdated)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>

      <div className="panel">
        <h3>全局 Context</h3>
        <textarea
          rows={2}
          value={gc ?? status.globalContext ?? ''}
          placeholder="对所有集合生效的总体描述，例如：某团队的个人知识库…"
          onChange={(e) => setGc(e.target.value)}
        />
        <div className="btn-row" style={{ marginTop: 8 }}>
          <button className="primary small" disabled={gc === null || saving} onClick={saveGlobal}>保存</button>
          {status.globalContext && <button className="small danger" disabled={saving} onClick={async () => { setGc(''); await api('/api/global-context', { method: 'PUT', body: { text: null } }); notify('全局 context 已清除'); setGc(null); await refresh() }}>清除</button>}
        </div>
      </div>
    </div>
  )
}
