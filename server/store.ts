/**
 * qmd-admin store layer.
 * Owns one QMD store bound to a dedicated YAML config + SQLite index under DATA_DIR.
 */
import { createStore, CollectionConfigScope, type QMDStore, type CollectionConfig } from '@tobilu/qmd'
// syncConfigToDb / getHashesNeedingEmbedding(db, collection) are public functions in
// dist/store.js but not re-exported from the package root; import by file path.
import { syncConfigToDb, getHashesNeedingEmbedding } from '../node_modules/@tobilu/qmd/dist/store.js'
import { mkdirSync, existsSync } from 'node:fs'
import { resolve, join } from 'node:path'

export const DATA_DIR = resolve(process.env.QMD_ADMIN_DATA ?? join(import.meta.dir, '..', 'data'))
mkdirSync(DATA_DIR, { recursive: true })

export const DB_PATH = join(DATA_DIR, 'index.sqlite')
export const CONFIG_PATH = join(DATA_DIR, 'index.yml')

let store: QMDStore | null = null
let scope: CollectionConfigScope | null = null

export async function getStore(): Promise<QMDStore> {
  if (store) return store
  // Seed an empty config file on first run so the scope has a publish target.
  if (!existsSync(CONFIG_PATH)) {
    await Bun.write(CONFIG_PATH, '# qmd-admin index config\ncollections: {}\n')
  }
  store = await createStore({ dbPath: DB_PATH, configPath: CONFIG_PATH })
  scope = new CollectionConfigScope({ configPath: CONFIG_PATH })
  return store
}

export function getScope(): CollectionConfigScope {
  if (!scope) throw new Error('store not initialized')
  return scope
}

/** Read the authoritative YAML config (lock-free atomic read). */
export function loadConfig(): CollectionConfig {
  return getScope().load()
}

/**
 * Update per-collection settings the SDK does not expose (update hook,
 * includeByDefault): publish YAML under the config lock, then mirror into
 * SQLite under the same lock so rows and config hash stay in step.
 */
export function updateCollectionSettings(
  s: QMDStore,
  name: string,
  settings: { update?: string | null; includeByDefault?: boolean },
): boolean {
  const sc = getScope()
  const ok = sc.updateCollectionSettings(name, settings)
  if (ok) sc.withLockedConfig((cfg) => syncConfigToDb(s.internal.db, cfg))
  return ok
}

/** Pending-embedding count for one collection (content-hash scoped). */
export function pendingEmbeddings(s: QMDStore, collection?: string): number {
  return getHashesNeedingEmbedding(s.internal.db, collection)
}

export async function closeStore() {
  if (scope) { scope.close(); scope = null }
  if (store) { await store.close(); store = null }
}
