# Tasks: 第一期 · qmd 管理 UI（回补，全部已完成）

**Input**: `specs/001-phase1-management-ui/` spec.md + plan.md
**说明**: 按实际交付重建；[X] 表示已实现并验证。验证方式见 spec 验收场景。

## Phase 1: Setup

- [X] T001 项目骨架与依赖（package.json、bunfig.toml；registry 覆盖）
- [X] T002 SDK 冒烟验证：createStore/update/searchLex/getStatus 在无 llama 二进制下可用（scripts/smoke.ts）
- [X] T003 放行 node-llama-cpp postinstall（bun pm trust），使 embed 可用

## Phase 2: Foundational

- [X] T004 store 层：DATA_DIR 独立索引、ConfigScope 绑定、设置镜像与深导入（server/store.ts）
- [X] T005 串行任务队列：enqueue/drain/cancel、SSE 广播、进度节流、锁错误转译（server/tasks.ts）
- [X] T006 Hono 骨架：Origin/Host 中间件、错误处理、静态 SPA 托管、优雅退出（server/index.ts）

## Phase 3: US1 - 集合与 context 管理 (P1) 🎯 MVP

**Independent Test**: 建集合→update→树挂 context→预览继承 —— 已通过

- [X] T007 [US1] 集合 CRUD/改名 API 与校验（server/index.ts）
- [X] T008 [US1] 设置 PATCH：path/mask/ignore 走 SDK，include/钩子走 ConfigScope（server/index.ts + store.ts）
- [X] T009 [US1] 文件树 API（含 context 附着）与目录浏览 API（server/index.ts）
- [X] T010 [US1] context PUT/DELETE、全局 context、文档预览 API（server/index.ts）
- [X] T011 [P] [US1] 集合页：列表/详情表单/目录浏览器/树与 context 弹窗/预览/改名/删除确认（web/src/pages/collections.tsx）

## Phase 4: US2 - 任务中心 (P2)

**Independent Test**: UI 提交 embed→SSE 进度→完成 —— 已通过（19.6s，4 文档）

- [X] T012 [US2] update/embed 提交、取消、任务列表、SSE 端点（server/index.ts + tasks.ts）
- [X] T013 [P] [US2] 任务页：新建表单（范围/force/分块）、任务卡进度/日志/取消、force 二次确认（web/src/pages/tasks.tsx）

## Phase 5: US3 - 仪表盘 (P3)

**Independent Test**: 缺 context/未嵌入待办出现并可跳转 —— 已通过

- [X] T014 [US3] 状态聚合 API：计数/健康/待办/缺 context 自算（server/index.ts）
- [X] T015 [P] [US3] 仪表盘页：统计卡/待办/集合概览/全局 context 编辑（web/src/pages/dashboard.tsx）
- [X] T016 [US3] 任务完成自动刷新（web/src/app.tsx SSE 订阅）

## Phase 6: Polish

- [X] T017 [P] 深色主题与共享组件（web/src/styles.css、ui.tsx、api.ts）
- [X] T018 [P] README 与 .gitignore
- [X] T019 端到端验证与截图归档（docs/screenshots/，未入库）
- [X] T020 源码推送 GitHub（5 提交）与逐文件核验

## 残留任务（未勾选 = 未做，裁决后另立 feature 或补齐）

- [ ] T021 LICENSE 选型与入库
- [ ] T022 bun.lock 入库（消除依赖漂移）
- [ ] T023 Origin/Host 403 行为的穿透测试（SC-004 目前未验证）
- [ ] T024 截图入库 docs/（可选）

## FR 覆盖对照

FR-001→T007 · FR-002→T008 · FR-003→T009 · FR-004→T009/T010/T011 · FR-005→T010/T015 ·
FR-006→T005/T012/T013 · FR-007→T005 · FR-008→T014/T015/T016 · FR-009→T012(lex 路由 T006) ·
FR-010→T006 · FR-011→T011/T013
