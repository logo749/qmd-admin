# Implementation Plan: 第一期 · qmd 管理 UI

**Feature**: `001-phase1-management-ui` | **Date**: 2026-12-03 | **Spec**: [spec.md](spec.md)

## Summary

本地单机 Web 应用：Bun+Hono 后端封装 qmd SDK 为 REST+SSE，React+Vite 前端提供仪表盘、
集合/context 管理、任务中心三页；独立索引，不触碰 CLI 默认索引。

## Technical Context

**Language/Version**: TypeScript；Bun 1.3.3（Node ≥22 兼容为上游要求）
**Primary Dependencies**: @tobilu/qmd 2.9.0、hono 4.x；react 19、vite 7
**Storage**: qmd 管理的 SQLite（data/index.sqlite）+ YAML（data/index.yml）
**Testing**: scripts/smoke.ts SDK 冒烟 + curl 接口实测 + 浏览器端到端实测（无自动化测试框架）
**Target Platform**: Linux/macOS 本机，loopback
**Project Type**: web-service + SPA
**Performance Goals**: SSE 进度节流 ≤~8 事件/秒；20k 文件扫描不洪泛
**Constraints**: loopback-only、无认证、写任务串行、嵌入与 CLI 锁互斥
**Scale/Scope**: 单用户；三页面；~20 源码文件

## Constitution Check

| 原则 | 符合 | 说明 |
|------|------|------|
| I 安全边界 | ✅ | 默认 127.0.0.1:7717；Origin/Host 中间件；钩子警示文案 |
| II SDK 优先 | ✅ | 全部经 createStore；两处上游缺陷绕行见 Key Decisions |
| III 数据隔离 | ✅ | DATA_DIR 独立索引；删除集合不动磁盘 |
| IV 串行与锁 | ✅ | 单队列 drain；EmbedLockBusyError 转译；AbortSignal 取消 |
| V UI 诚实 | ✅ | force/删除二次确认；生效提醒；取消标"部分完成" |
| VI 规格先行 | ✅* | 本期为回补规格；自第二期起正向执行 |

## Key Decisions

1. **薄后端而非纯前端**：qmd 官方 HTTP 只有 /query /metadata /health，无管理端点；自建 Hono 层直接 import SDK，进度回调原生转 SSE。
2. **设置写入路径**：SDK 未暴露 includeByDefault/update 钩子；用独立 CollectionConfigScope 绑定同一 index.yml，`updateCollectionSettings` 发布 YAML 后经 `withLockedConfig(syncConfigToDb)` 镜像进 DB。`syncConfigToDb`/`getHashesNeedingEmbedding(db, collection)` 是 dist/store.js 公开函数但未从包根导出，按文件路径深导入（包 exports 仅开放根入口）。
3. **缺 context 判定自算**：上游 `getTopLevelPathsWithoutContext` 用无前导斜杠前缀比较且不识别根 `/` 继承，与 SDK 存储格式（`/work`）不符；后端按 listContexts + 文档路径以继承语义重算。
4. **Bun 直跑 TS**：免构建后端；linux 上 node-llama-cpp postinstall 需 `bun pm trust` 放行；环境 NPM_CONFIG_REGISTRY 钉在需认证镜像，安装时逐命令覆盖为官方 registry（已写入 README）。
5. **任务队列**：内存串行队列 + 环形保留 60 任务/400 日志行；进度节流 120ms；SSE 心跳 15s，Bun.serve idleTimeout 120s。
6. **前端零路由/组件库**：tab 状态切换 + 手写深色 CSS，控制依赖面。

## Project Structure

```text
server/
├── index.ts    # Hono 路由、安全中间件、SSE、静态托管
├── store.ts    # createStore 绑定、ConfigScope、设置镜像
└── tasks.ts    # 串行队列、进度广播、取消
web/src/
├── app.tsx / api.ts / ui.tsx / styles.css / main.tsx
└── pages/{dashboard,collections,tasks}.tsx
scripts/smoke.ts
specs/           # 本规格目录
```

**Structure Decision**: 单仓库双包（根后端 + web 前端），前端构建产物由后端静态托管，一条命令启动。

## Complexity Tracking

无违例。

## Actual Deviations

- 概设中"仪表盘含 MCP 守护进程状态、模型加载状态"延后到第三期（qmd SDK 未暴露相应查询，需读 PID 文件/doctor，超出首期范围）。
- 概设的搜索调试页按分期计划属第二期；本期仅预留 BM25 API（FR-009）。
- 其余与概设一致。
