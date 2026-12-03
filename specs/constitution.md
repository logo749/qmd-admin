# qmd-admin Constitution

## Core Principles

### I. 本机单用户安全边界（不可协商）
服务默认只绑定 loopback（127.0.0.1），逐请求校验 Origin 与 Host（同 qmd 官方 HTTP 服务的
DNS-rebinding 威胁模型）。不提供认证与多租户；任何将服务暴露到非本机网络的用法必须先
自行加认证。update 钩子本质是执行 shell，UI 必须对其给出可信性警示。
来源：概设经用户确认；qmd README 的 Origin/Host 校验设计。

### II. SDK 优先，尊重上游语义
一切 qmd 能力通过 `@tobilu/qmd` SDK 封装获得，不解析 CLI 输出。上游语义（配置生效条件、
向量不跨模型兼容、嵌入排他锁）必须原样传导到 UI；对上游缺陷的绕行必须在 plan 的
Key Decisions 中记录，不得静默魔改。
来源：概设决策；实现事实（server/store.ts、server/tasks.ts）。

### III. 数据隔离
本应用使用独立索引（默认 `./data/index.sqlite` + `index.yml`，可用 QMD_ADMIN_DATA 覆盖），
绝不读写用户 CLI 的默认索引。删除集合只动索引，不动磁盘文件。
来源：概设决策；实现事实（server/store.ts）。

### IV. 写操作串行与锁互斥
update/embed 一律经单一串行队列执行；与外部 CLI 的并发通过 qmd 的 per-index 嵌入锁
互斥，EmbedLockBusyError 必须转译为可理解的提示而非堆栈。长任务必须可取消
（AbortSignal）且取消语义如实标注"部分完成"。
来源：qmd SDK 契约；实现事实（server/tasks.ts）。

### V. UI 诚实
进度、日志、错误如实展示，不伪造完成状态；危险操作（强制全量重嵌、删除集合）必须
二次确认；配置修改与生效条件分离时（改 path/mask/ignore 需 update，改嵌入模型需
embed -f）必须显式提醒并提供行动入口。
来源：概设"关键交互与风险处理"；实现事实（web/src/pages/*）。

### VI. 规格先行（自第二期起）
行为变化一律先改 specs/ 下对应工件并经用户评审，再改实现；实现偏差回写 plan。
小改动（typo、无行为变化的重构）除外。
来源：用户 2026-12-03 决定采用 SDD。

## Additional Constraints

技术栈：Bun + Hono 后端、React + Vite 前端；不引入数据库以外的服务端状态存储。
运行时要求 Node ≥22 或 Bun ≥1.0（qmd 上游要求）。首期不做搜索产品化、多索引切换、
模型配置与 trust 面板（列入后续 feature）。

## Development Workflow

正向流程与门禁见 sdd-spec-kit 技能：specify → plan（含 Constitution Check）→ tasks →
analyze → implement → converge。spec 与 plan 需用户认可后开工。

## Governance

本 constitution 优先于其他实践约定；修订需记录理由并经用户确认；所有 plan 的
Constitution Check 以本文件为准。

**Version**: 1.0.0 | **Ratified**: 2026-12-03 | **Last Amended**: 2026-12-03
