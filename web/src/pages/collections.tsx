import { useCallback, useEffect, useState } from 'react'
import { api, CollectionRow, TreeNode, fmtTime } from '../api'
import { Modal } from '../ui'

type Notify = (text: string, error?: boolean) => void

// ---------------------------------------------------------- fs browsing ---
function FsBrowser({ path, onPick }: { path: string; onPick: (p: string) => void }) {
  const [data, setData] = useState<{ path: string; parent: string | null; dirs: string[] } | null>(null)
  const [err, setErr] = useState<string | null>(null)
  const load = useCallback(async (p: string) => {
    try {
      const d = await api(`/api/fs/browse?path=${encodeURIComponent(p)}`)
      setData(d); setErr(null); onPick(d.path)
    } catch (e: any) { setErr(e.message) }
  }, [onPick])
  useEffect(() => { void load(path || '~') }, []) // eslint-disable-line
  return (
    <div>
      <div className="mono" style={{ color: 'var(--accent)', wordBreak: 'break-all' }}>{data?.path ?? path}</div>
      {err && <div className="hint warn">{err}</div>}
      <div className="fs-dirs">
        {data?.parent && <div className="fs-dir" onClick={() => void load(data.parent)}>..</div>}
        {data?.dirs.map((d) => (
          <div key={d} className="fs-dir" onClick={() => void load(`${data.path === '/' ? '' : data.path}/${d}`)}>{d}/</div>
        ))}
        {data && data.dirs.length === 0 && !data.parent && <div className="fs-dir" style={{ color: 'var(--muted)' }}>（空）</div>}
      </div>
      <div className="hint">点击目录进入；当前路径即为选择结果</div>
    </div>
  )
}

// ------------------------------------------------------------- add form ---
function AddModal({ onClose, onDone, notify }: { onClose: () => void; onDone: () => void; notify: Notify }) {
  const [name, setName] = useState('')
  const [path, setPath] = useState('')
  const [pattern, setPattern] = useState('**/*.md')
  const [ignore, setIgnore] = useState('')
  const [busy, setBusy] = useState(false)
  const submit = async () => {
    setBusy(true)
    try {
      await api('/api/collections', { method: 'POST', body: { name, path, pattern, ignore: ignore.split('\n').map((s) => s.trim()).filter(Boolean) } })
      notify(`集合 ${name} 已创建，记得运行索引更新`)
      onDone(); onClose()
    } catch (e: any) { notify(e.message, true) } finally { setBusy(false) }
  }
  return (
    <Modal title="新建集合" onClose={onClose}>
      <label className="field"><span className="lbl">名称（字母数字开头，可含 - _）</span>
        <input type="text" value={name} onChange={(e) => setName(e.target.value)} placeholder="notes" autoFocus />
      </label>
      <label className="field"><span className="lbl">目录（服务器上的绝对路径）</span>
        <input type="text" value={path} onChange={(e) => setPath(e.target.value)} placeholder="/home/user/notes" />
      </label>
      <FsBrowser path={path} onPick={setPath} />
      <label className="field" style={{ marginTop: 12 }}><span className="lbl">glob 掩码</span>
        <input type="text" value={pattern} onChange={(e) => setPattern(e.target.value)} />
      </label>
      <label className="field"><span className="lbl">忽略规则（每行一条 glob，可选）</span>
        <textarea rows={2} value={ignore} onChange={(e) => setIgnore(e.target.value)} placeholder={'Archive/**\n**/drafts/**'} />
      </label>
      <div className="btn-row">
        <button onClick={onClose}>取消</button>
        <button className="primary" disabled={busy || !name || !path} onClick={submit}>创建</button>
      </div>
    </Modal>
  )
}

// ------------------------------------------------------------- tree view ---
function Tree({ node, depth, onEditCtx, onOpenDoc }: {
  node: TreeNode; depth: number
  onEditCtx: (n: TreeNode) => void
  onOpenDoc: (n: TreeNode) => void
}) {
  const [open, setOpen] = useState(depth < 2)
  if (node.type === 'file') {
    return (
      <div className="tree-node">
        <div className="tree-row">
          <span className="tree-toggle">·</span>
          <span className="tree-name" onClick={() => onOpenDoc(node)}>{node.name}</span>
        </div>
      </div>
    )
  }
  return (
    <div className="tree-node">
      <div className="tree-row">
        <span className="tree-toggle" onClick={() => setOpen(!open)}>{open ? '▾' : '▸'}</span>
        <span className="tree-name dir" onClick={() => setOpen(!open)}>{depth === 0 ? `qmd://${node.name}/` : node.name + '/'}</span>
        <span className={`tree-ctx${node.context ? '' : ' empty'}`}>{node.context ?? '无 context'}</span>
        <span className="tree-actions">
          <button className="small" onClick={() => onEditCtx(node)}>{node.context ? '编辑' : '+ context'}</button>
        </span>
      </div>
      {open && node.children && (
        <div className="tree-children">
          {node.children.map((ch) => (
            <Tree key={ch.path + ch.type} node={ch} depth={depth + 1} onEditCtx={onEditCtx} onOpenDoc={onOpenDoc} />
          ))}
        </div>
      )}
    </div>
  )
}

// ---------------------------------------------------------- detail pane ---
function Detail({ row, notify, refresh, onChanged, running }: {
  row: CollectionRow; notify: Notify; refresh: () => void; onChanged: () => void; running: boolean
}) {
  const [path, setPath] = useState(row.pwd)
  const [pattern, setPattern] = useState(row.glob_pattern)
  const [ignore, setIgnore] = useState(row.ignore.join('\n'))
  const [include, setInclude] = useState(row.includeByDefault)
  const [hook, setHook] = useState(row.updateHook ?? '')
  const [browse, setBrowse] = useState(false)
  const [tree, setTree] = useState<TreeNode | null>(null)
  const [ctxNode, setCtxNode] = useState<TreeNode | null>(null)
  const [ctxText, setCtxText] = useState('')
  const [doc, setDoc] = useState<any | null>(null)
  const [renaming, setRenaming] = useState(false)
  const [newName, setNewName] = useState('')
  const [confirmDel, setConfirmDel] = useState(false)
  const [busy, setBusy] = useState(false)

  useEffect(() => {
    setPath(row.pwd); setPattern(row.glob_pattern); setIgnore(row.ignore.join('\n'))
    setInclude(row.includeByDefault); setHook(row.updateHook ?? '')
  }, [row.name]) // eslint-disable-line

  const loadTree = useCallback(async () => {
    try { setTree((await api(`/api/collections/${row.name}/tree`)).root) } catch { setTree(null) }
  }, [row.name])
  useEffect(() => { void loadTree() }, [loadTree])

  const dirty = path !== row.pwd || pattern !== row.glob_pattern || ignore !== row.ignore.join('\n')
    || include !== row.includeByDefault || hook !== (row.updateHook ?? '')

  const save = async () => {
    setBusy(true)
    try {
      await api(`/api/collections/${row.name}`, {
        method: 'PATCH',
        body: { path, pattern, ignore: ignore.split('\n').map((s) => s.trim()).filter(Boolean), includeByDefault: include, updateHook: hook || null },
      })
      notify('设置已保存')
      onChanged(); refresh()
      if (path !== row.pwd || pattern !== row.glob_pattern || ignore !== row.ignore.join('\n')) {
        notify('路径/掩码/忽略规则已变化：需要运行索引更新才会生效', true)
      }
    } catch (e: any) { notify(e.message, true) } finally { setBusy(false) }
  }

  const saveCtx = async (remove = false) => {
    if (!ctxNode) return
    try {
      if (remove) await api(`/api/collections/${row.name}/context?path=${encodeURIComponent(ctxNode.path)}`, { method: 'DELETE' })
      else await api(`/api/collections/${row.name}/context`, { method: 'PUT', body: { path: ctxNode.path, text: ctxText } })
      notify(remove ? 'context 已删除' : 'context 已保存')
      setCtxNode(null)
      await loadTree(); onChanged(); refresh()
    } catch (e: any) { notify(e.message, true) }
  }

  const openDoc = async (n: TreeNode) => {
    try { setDoc(await api(`/api/doc?path=${encodeURIComponent(`qmd://${row.name}/${n.path}`)}`)) }
    catch (e: any) { notify(e.message, true) }
  }

  const doRename = async () => {
    try {
      await api(`/api/collections/${row.name}/rename`, { method: 'POST', body: { newName } })
      notify(`已重命名为 ${newName}`)
      setRenaming(false); onChanged(); refresh()
    } catch (e: any) { notify(e.message, true) }
  }

  const doDelete = async () => {
    try {
      await api(`/api/collections/${row.name}`, { method: 'DELETE' })
      notify(`集合 ${row.name} 已移除（磁盘文件不受影响）`)
      setConfirmDel(false); onChanged(); refresh()
    } catch (e: any) { notify(e.message, true) }
  }

  const runUpdate = async () => {
    try {
      await api('/api/tasks/update', { method: 'POST', body: { collections: [row.name] } })
      notify(`已提交 ${row.name} 的索引更新任务`)
    } catch (e: any) { notify(e.message, true) }
  }

  return (
    <div className="col-detail">
      <div className="panel">
        <div className="task-head" style={{ marginBottom: 12 }}>
          <span className="t" style={{ fontSize: 15 }}>{row.name}</span>
          <span className={`badge ${row.includeByDefault ? 'green' : ''}`}>{row.includeByDefault ? '默认检索' : '已排除'}</span>
          {row.needsEmbedding > 0 && <span className="badge amber">{row.needsEmbedding} 待嵌入</span>}
          <span className="time">更新于 {fmtTime(row.last_modified)}</span>
        </div>
        <label className="field"><span className="lbl">目录路径</span>
          <div style={{ display: 'flex', gap: 8 }}>
            <input type="text" value={path} onChange={(e) => setPath(e.target.value)} />
            <button className="small" style={{ flex: 'none' }} onClick={() => setBrowse(!browse)}>浏览</button>
          </div>
        </label>
        {browse && <FsBrowser path={path} onPick={setPath} />}
        <label className="field" style={{ marginTop: 12 }}><span className="lbl">glob 掩码</span>
          <input type="text" value={pattern} onChange={(e) => setPattern(e.target.value)} />
        </label>
        <label className="field"><span className="lbl">忽略规则（每行一条；node_modules/.git 等内置排除不可取消）</span>
          <textarea rows={2} value={ignore} onChange={(e) => setIgnore(e.target.value)} />
        </label>
        <label className="field"><span className="lbl">update 钩子（每次索引更新前在该目录执行的命令，留空清除）</span>
          <input type="text" value={hook} onChange={(e) => setHook(e.target.value)} placeholder="git pull --ff-only" />
          {hook && <div className="hint warn">⚠ 该命令会以当前用户权限执行，请确认内容可信</div>}
        </label>
        <label className="check">
          <input type="checkbox" checked={include} onChange={(e) => setInclude(e.target.checked)} />
          纳入默认检索（关闭后仅显式指定该集合时才搜索）
        </label>
        <div className="btn-row" style={{ marginTop: 14 }}>
          <button className="primary" disabled={!dirty || busy} onClick={save}>保存设置</button>
          <button onClick={runUpdate} disabled={running}>更新此集合索引</button>
          <span style={{ flex: 1 }} />
          <button className="small" onClick={() => { setNewName(row.name); setRenaming(true) }}>重命名</button>
          <button className="small danger" onClick={() => setConfirmDel(true)}>删除集合</button>
        </div>
      </div>

      <div className="panel">
        <h3>文件树与层级 Context（目录 context 由子路径继承）</h3>
        {tree ? <Tree node={tree} depth={0} onEditCtx={(n) => { setCtxNode(n); setCtxText(n.context ?? '') }} onOpenDoc={openDoc} />
          : <div className="empty-tip">暂无已索引文件——先运行一次索引更新</div>}
      </div>

      {ctxNode && (
        <Modal title={`context · qmd://${row.name}${ctxNode.path === '/' ? '/' : ctxNode.path}`} onClose={() => setCtxNode(null)}>
          <textarea rows={3} value={ctxText} onChange={(e) => setCtxText(e.target.value)} placeholder="描述这个目录的内容，帮助检索理解，例如：API 参考文档…" autoFocus />
          <div className="btn-row">
            {ctxNode.context && <button className="danger" onClick={() => void saveCtx(true)}>删除</button>}
            <span style={{ flex: 1 }} />
            <button onClick={() => setCtxNode(null)}>取消</button>
            <button className="primary" disabled={!ctxText.trim()} onClick={() => void saveCtx()}>保存</button>
          </div>
        </Modal>
      )}

      {doc && (
        <Modal title={doc.title || doc.displayPath} onClose={() => setDoc(null)} wide>
          <div className="mono" style={{ color: 'var(--muted)', marginBottom: 6 }}>{doc.filepath} · #{doc.docid}</div>
          {doc.context && <div className="hint" style={{ marginBottom: 8 }}>context: {doc.context}</div>}
          <div className="doc-body">{doc.body}</div>
        </Modal>
      )}

      {renaming && (
        <Modal title="重命名集合" onClose={() => setRenaming(false)}>
          <label className="field"><span className="lbl">新名称</span>
            <input type="text" value={newName} onChange={(e) => setNewName(e.target.value)} autoFocus />
          </label>
          <div className="hint">文档与向量随名字迁移，无需重新嵌入</div>
          <div className="btn-row">
            <button onClick={() => setRenaming(false)}>取消</button>
            <button className="primary" disabled={!newName || newName === row.name} onClick={doRename}>重命名</button>
          </div>
        </Modal>
      )}

      {confirmDel && (
        <Modal title={`删除集合 ${row.name}？`} onClose={() => setConfirmDel(false)}>
          <p>将从索引中移除 {row.active_count} 个文档及其向量与 context。<b>磁盘上的文件不会被删除。</b></p>
          <div className="btn-row">
            <button onClick={() => setConfirmDel(false)}>取消</button>
            <button className="danger" onClick={doDelete}>确认删除</button>
          </div>
        </Modal>
      )}
    </div>
  )
}

// ------------------------------------------------------------------ page ---
export default function Collections({ notify, refresh, running }: { notify: Notify; refresh: () => void; running: boolean }) {
  const [rows, setRows] = useState<CollectionRow[]>([])
  const [sel, setSel] = useState<string | null>(null)
  const [adding, setAdding] = useState(false)

  const load = useCallback(async () => {
    try {
      const rs = await api<CollectionRow[]>('/api/collections')
      setRows(rs)
      setSel((cur) => (cur && rs.some((r) => r.name === cur)) ? cur : (rs[0]?.name ?? null))
    } catch (e: any) { notify(e.message, true) }
  }, [notify])
  useEffect(() => { void load() }, [load])

  const current = rows.find((r) => r.name === sel) ?? null

  return (
    <div>
      <h1 className="page-title">集合与上下文</h1>
      <p className="page-sub">管理索引目录、glob 规则与层级 context —— context 是 qmd 检索质量的关键</p>
      <div className="cols-layout">
        <div className="col-list">
          <button className="primary" style={{ width: '100%', marginBottom: 10 }} onClick={() => setAdding(true)}>+ 新建集合</button>
          {rows.map((r) => (
            <div key={r.name} className={`col-item${sel === r.name ? ' active' : ''}`} onClick={() => setSel(r.name)}>
              <div className="nm">{r.name}</div>
              <div className="meta">{r.active_count} 文档 · {r.contextCount} context{r.needsEmbedding > 0 ? ` · ${r.needsEmbedding} 待嵌入` : ''}</div>
              {!r.includeByDefault && <span className="badge" style={{ marginTop: 4 }}>已排除</span>}
            </div>
          ))}
          {rows.length === 0 && <div className="empty-tip" style={{ padding: 16 }}>暂无集合</div>}
        </div>
        {current
          ? <Detail key={current.name} row={current} notify={notify} refresh={refresh} onChanged={() => void load()} running={running} />
          : <div className="col-detail"><div className="panel empty-tip">创建或选择一个集合</div></div>}
      </div>
      {adding && <AddModal onClose={() => setAdding(false)} onDone={() => void load()} notify={notify} />}
    </div>
  )
}
