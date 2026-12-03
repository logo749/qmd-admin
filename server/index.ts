/**
 * qmd-admin — local management UI backend for @tobilu/qmd.
 * Single-user, loopback-only. Never expose this to a network without auth:
 * collection update hooks execute shell commands by design.
 */
import { Hono } from 'hono'
import { streamSSE } from 'hono/streaming'
import { join, resolve, basename } from 'node:path'
import { existsSync, statSync, readdirSync } from 'node:fs'
import { homedir } from 'node:os'
import { getStore, loadConfig, updateCollectionSettings, pendingEmbeddings, closeStore, DATA_DIR, DB_PATH, CONFIG_PATH } from './store'
import * as tasks from './tasks'

const PORT = Number(process.env.QMD_ADMIN_PORT ?? 7717)
const HOST = process.env.QMD_ADMIN_HOST ?? '127.0.0.1'
const WEB_DIST = join(import.meta.dir, '..', 'web', 'dist')
const startedAt = Date.now()

const app = new Hono()

// --- Origin / Host screening (same threat model as qmd's own HTTP server) ---
const LOOPBACK = new Set(['127.0.0.1', 'localhost', '[::1]', '::1'])
app.use('*', async (c, next) => {
  const origin = c.req.header('origin')
  if (origin) {
    try {
      const host = new URL(origin).hostname
      if (!LOOPBACK.has(host)) return c.json({ error: 'cross-origin request rejected' }, 403)
    } catch {
      return c.json({ error: 'invalid origin' }, 403)
    }
  }
  const hostHeader = c.req.header('host')
  if (hostHeader && HOST !== '0.0.0.0') {
    const hostname = hostHeader.replace(/:\d+$/, '')
    if (!LOOPBACK.has(hostname) && hostname !== HOST) {
      return c.json({ error: 'host mismatch' }, 403)
    }
  }
  await next()
})

app.onError((err, c) => {
  const msg = err instanceof Error ? err.message : String(err)
  return c.json({ error: msg }, 400)
})

const NAME_RE = /^[a-zA-Z0-9][a-zA-Z0-9_-]{0,63}$/
function assertName(name: string) {
  if (!NAME_RE.test(name)) throw new Error('集合名只能包含字母、数字、下划线和连字符（字母数字开头，≤64字符）')
}
function assertDir(path: string) {
  const p = resolve(path.replace(/^~(?=\/|$)/, homedir()))
  if (!existsSync(p) || !statSync(p).isDirectory()) throw new Error(`目录不存在: ${p}`)
  return p
}

// ---------------------------------------------------------------- status ---
app.get('/api/status', async (c) => {
  const s = await getStore()
  const [status, health, globalContext, noContext] = await Promise.all([
    s.getStatus(),
    s.getIndexHealth(),
    s.getGlobalContext(),
    Promise.resolve(s.internal.getCollectionsWithoutContext()),
  ])
  const contexts = await s.listContexts()
  // Compute missing top-level dirs ourselves: qmd's internal audit compares
  // prefixes without leading slashes and ignores root '/' inheritance.
  const missingTopLevel: Record<string, string[]> = {}
  for (const col of status.collections) {
    const prefixes = new Set(
      contexts.filter((x) => x.collection === col.name).map((x) => x.path.replace(/^\//, '')),
    )
    if (prefixes.has('')) continue // root context inherits to everything
    const dirs = new Set<string>()
    for (const raw of s.internal.getActiveDocumentPaths(col.name)) {
      const rel = raw.startsWith(`${col.name}/`) ? raw.slice(col.name.length + 1) : raw
      const parts = rel.split('/').filter(Boolean)
      if (parts.length > 1) dirs.add(parts[0])
    }
    const missing = [...dirs].filter((d) => !prefixes.has(d)).sort()
    if (missing.length) missingTopLevel[col.name] = missing.slice(0, 12)
  }
  return c.json({
    status,
    health,
    globalContext: globalContext ?? null,
    collectionsWithoutContext: noContext.map((x) => x.name),
    missingTopLevel,
    contextCount: contexts.length,
    dbPath: DB_PATH,
    configPath: CONFIG_PATH,
    dataDir: DATA_DIR,
    uptimeSec: Math.round((Date.now() - startedAt) / 1000),
    runningTask: tasks.listTasks().find((t) => t.status === 'running')?.id ?? null,
  })
})

// ----------------------------------------------------------- collections ---
async function collectionView(name?: string) {
  const s = await getStore()
  const stats = await s.listCollections()
  const cfg = loadConfig()
  const contexts = await s.listContexts()
  const rows = stats
    .filter((r) => !name || r.name === name)
    .map((r) => {
      const cc = cfg.collections?.[r.name]
      return {
        ...r,
        ignore: cc?.ignore ?? [],
        updateHook: cc?.update ?? null,
        includeByDefault: cc?.includeByDefault !== false,
        contextCount: contexts.filter((x) => x.collection === r.name).length,
        needsEmbedding: pendingEmbeddings(s, r.name),
      }
    })
  return rows
}

app.get('/api/collections', async (c) => c.json(await collectionView()))

app.post('/api/collections', async (c) => {
  const body = await c.req.json<{ name: string; path: string; pattern?: string; ignore?: string[] }>()
  assertName(body.name ?? '')
  const path = assertDir(body.path ?? '')
  const s = await getStore()
  if ((await s.listCollections()).some((r) => r.name === body.name)) {
    return c.json({ error: `集合 ${body.name} 已存在` }, 409)
  }
  await s.addCollection(body.name, {
    path,
    pattern: body.pattern?.trim() || '**/*.md',
    ignore: (body.ignore ?? []).filter(Boolean),
  })
  return c.json((await collectionView(body.name))[0])
})

app.patch('/api/collections/:name', async (c) => {
  const name = c.req.param('name')
  const body = await c.req.json<{
    path?: string; pattern?: string; ignore?: string[]
    includeByDefault?: boolean; updateHook?: string | null
  }>()
  const s = await getStore()
  const cfg = loadConfig()
  const cc = cfg.collections?.[name]
  if (!cc) return c.json({ error: `集合不存在: ${name}` }, 404)

  // path / pattern / ignore go through the SDK (preserves contexts)
  if (body.path !== undefined || body.pattern !== undefined || body.ignore !== undefined) {
    await s.addCollection(name, {
      path: body.path !== undefined ? assertDir(body.path) : cc.path,
      pattern: body.pattern !== undefined ? (body.pattern.trim() || '**/*.md') : cc.pattern,
      ignore: body.ignore !== undefined ? body.ignore.filter(Boolean) : (cc.ignore ?? []),
    })
  }
  // update hook / includeByDefault: YAML settings + DB mirror
  const settings: { update?: string | null; includeByDefault?: boolean } = {}
  if (body.updateHook !== undefined) settings.update = body.updateHook?.trim() ? body.updateHook.trim() : null
  if (body.includeByDefault !== undefined) settings.includeByDefault = body.includeByDefault
  if (Object.keys(settings).length) updateCollectionSettings(s, name, settings)

  return c.json((await collectionView(name))[0])
})

app.post('/api/collections/:name/rename', async (c) => {
  const name = c.req.param('name')
  const { newName } = await c.req.json<{ newName: string }>()
  assertName(newName ?? '')
  const s = await getStore()
  const ok = await s.renameCollection(name, newName)
  if (!ok) return c.json({ error: '重命名未生效（源集合不存在或目标被占用）' }, 400)
  return c.json((await collectionView(newName))[0])
})

app.delete('/api/collections/:name', async (c) => {
  const s = await getStore()
  const ok = await s.removeCollection(c.req.param('name'))
  return c.json({ removed: ok })
})

// ------------------------------------------------------- tree & contexts ---
interface TreeNode {
  name: string
  path: string // collection-relative, dirs start with '/', files without leading slash
  type: 'dir' | 'file'
  context?: string
  children?: TreeNode[]
}

app.get('/api/collections/:name/tree', async (c) => {
  const name = c.req.param('name')
  const s = await getStore()
  const paths = s.internal.getActiveDocumentPaths(name)
  const contexts = (await s.listContexts()).filter((x) => x.collection === name)
  const ctxMap = new Map(contexts.map((x) => [x.path, x.context]))

  const root: TreeNode = { name, path: '/', type: 'dir', children: [] }
  const dirs = new Map<string, TreeNode>([['/', root]])
  const ensureDir = (dirPath: string): TreeNode => {
    if (dirs.has(dirPath)) return dirs.get(dirPath)!
    const parent = ensureDir(dirPath.slice(0, dirPath.lastIndexOf('/')) || '/')
    const node: TreeNode = { name: basename(dirPath), path: dirPath, type: 'dir', children: [] }
    parent.children!.push(node)
    dirs.set(dirPath, node)
    return node
  }
  for (const raw of paths) {
    const rel = raw.startsWith(`${name}/`) ? raw.slice(name.length + 1) : raw
    const slash = rel.lastIndexOf('/')
    const parent = slash >= 0 ? ensureDir('/' + rel.slice(0, slash)) : root
    parent.children!.push({ name: basename(rel), path: rel, type: 'file' })
  }
  // attach contexts (including dirs that hold no indexed file yet)
  for (const [p, text] of ctxMap) {
    const node = p === '/' ? root : dirs.get(p) ?? (p.startsWith('/') ? ensureDir(p) : undefined)
    if (node) node.context = text
  }
  const sortTree = (n: TreeNode) => {
    n.children?.sort((a, b) => (a.type === b.type ? a.name.localeCompare(b.name) : a.type === 'dir' ? -1 : 1))
    n.children?.forEach(sortTree)
  }
  sortTree(root)
  return c.json({ root, contextCount: contexts.length })
})

app.put('/api/collections/:name/context', async (c) => {
  const name = c.req.param('name')
  const { path, text } = await c.req.json<{ path: string; text: string }>()
  if (!text?.trim()) return c.json({ error: 'context 内容不能为空' }, 400)
  const p = path === '/' || path === '' ? '/' : path.startsWith('/') ? path : '/' + path
  const s = await getStore()
  const ok = await s.addContext(name, p, text.trim())
  return c.json({ ok })
})

app.delete('/api/collections/:name/context', async (c) => {
  const name = c.req.param('name')
  const path = c.req.query('path') ?? '/'
  const s = await getStore()
  const ok = await s.removeContext(name, path)
  return c.json({ ok })
})

app.put('/api/global-context', async (c) => {
  const { text } = await c.req.json<{ text: string | null }>()
  const s = await getStore()
  await s.setGlobalContext(text?.trim() ? text.trim() : undefined)
  return c.json({ ok: true })
})

// ------------------------------------------------------------- documents ---
app.get('/api/doc', async (c) => {
  const ref = c.req.query('path')
  if (!ref) return c.json({ error: 'missing path' }, 400)
  const s = await getStore()
  const doc = await s.get(ref)
  if ('error' in doc) return c.json(doc, 404)
  const body = await s.getDocumentBody(ref, { maxLines: 500 })
  return c.json({ ...doc, body })
})

// ------------------------------------------------------------ quick search ---
app.post('/api/search/lex', async (c) => {
  const { query, collection, limit } = await c.req.json<{ query: string; collection?: string; limit?: number }>()
  if (!query?.trim()) return c.json({ results: [] })
  const s = await getStore()
  const results = await s.searchLex(query.trim(), {
    collection: collection || undefined,
    limit: Math.min(limit ?? 10, 50),
  })
  return c.json({ results })
})

// ---------------------------------------------------------------- tasks ---
app.get('/api/tasks', (c) => c.json(tasks.listTasks()))

app.post('/api/tasks/update', async (c) => {
  const body = await c.req.json<{ collections?: string[] }>().catch(() => ({}))
  const t = tasks.enqueue('update', { collections: body.collections ?? null })
  return c.json({ id: t.id })
})

app.post('/api/tasks/embed', async (c) => {
  const body = await c.req.json<{ force?: boolean; collection?: string; chunkStrategy?: string }>().catch(() => ({}))
  const t = tasks.enqueue('embed', {
    force: body.force === true,
    collection: body.collection || null,
    chunkStrategy: body.chunkStrategy === 'auto' ? 'auto' : 'regex',
  })
  return c.json({ id: t.id })
})

app.post('/api/tasks/:id/cancel', (c) => {
  const ok = tasks.cancel(Number(c.req.param('id')))
  return c.json({ ok })
})

app.get('/api/tasks/events', (c) =>
  streamSSE(c, async (stream) => {
    const send = (event: string, data: unknown) => {
      void stream.writeSSE({ event, data: JSON.stringify(data) }).catch(() => {})
    }
    send('snapshot', tasks.listTasks())
    const unsub = tasks.subscribe(send)
    const heartbeat = setInterval(() => send('ping', { t: Date.now() }), 15000)
    try {
      while (!stream.aborted && !stream.closed) {
        await stream.sleep(1000)
      }
    } finally {
      clearInterval(heartbeat)
      unsub()
    }
  }),
)

// ------------------------------------------------------- fs dir browsing ---
app.get('/api/fs/browse', (c) => {
  const raw = c.req.query('path') || homedir()
  const path = resolve(raw.replace(/^~(?=\/|$)/, homedir()))
  if (!existsSync(path) || !statSync(path).isDirectory()) {
    return c.json({ error: `目录不存在: ${path}` }, 404)
  }
  const entries = readdirSync(path, { withFileTypes: true })
    .filter((e) => e.isDirectory() && !e.name.startsWith('.'))
    .map((e) => e.name)
    .sort()
    .slice(0, 200)
  return c.json({ path, parent: path === '/' ? null : resolve(path, '..'), dirs: entries })
})

// ------------------------------------------------------------ static SPA ---
app.get('*', async (c) => {
  const pathname = decodeURIComponent(new URL(c.req.url).pathname)
  const candidate = join(WEB_DIST, pathname === '/' ? 'index.html' : pathname)
  if (candidate.startsWith(WEB_DIST) && existsSync(candidate) && statSync(candidate).isFile()) {
    return new Response(Bun.file(candidate))
  }
  const index = join(WEB_DIST, 'index.html')
  if (existsSync(index)) return new Response(Bun.file(index))
  return c.text('前端尚未构建：请先运行 bun run build:web', 503)
})

// ------------------------------------------------------------- lifecycle ---
const server = Bun.serve({ port: PORT, hostname: HOST, fetch: app.fetch, idleTimeout: 120 })
console.log(`qmd-admin listening on http://${HOST}:${server.port}`)
console.log(`data dir: ${DATA_DIR}`)

let shuttingDown = false
for (const sig of ['SIGINT', 'SIGTERM'] as const) {
  process.on(sig, async () => {
    if (shuttingDown) return
    shuttingDown = true
    console.log('\nshutting down…')
    server.stop()
    await closeStore()
    process.exit(0)
  })
}
