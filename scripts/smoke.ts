import { createStore } from '@tobilu/qmd'
import { mkdirSync, writeFileSync } from 'node:fs'

mkdirSync('/tmp/qmd-smoke/docs', { recursive: true })
writeFileSync('/tmp/qmd-smoke/docs/auth.md', '# Auth flow\n\nHow users login with tokens and sessions.\n')
writeFileSync('/tmp/qmd-smoke/docs/deploy.md', '# Deploy guide\n\nHow to deploy the service with docker.\n')

const store = await createStore({
  dbPath: '/tmp/qmd-smoke/index.sqlite',
  config: { collections: { docs: { path: '/tmp/qmd-smoke/docs', pattern: '**/*.md' } } },
})
const up = await store.update()
console.log('update:', JSON.stringify(up))
const lex = await store.searchLex('login tokens', { limit: 3 })
console.log('lex:', JSON.stringify(lex.map((r: any) => ({ file: r.file ?? r.displayPath, score: r.score }))))
const cols = await store.listCollections()
console.log('collections:', JSON.stringify(cols))
const st = await store.getStatus()
console.log('status keys:', Object.keys(st))
console.log('status:', JSON.stringify(st).slice(0, 1200))
await store.close()
console.log('SMOKE OK')
