# Feature Specification: 第一期 · qmd 管理 UI

**Feature**: `001-phase1-management-ui` | **Created**: 2026-12-03
**Status**: Implemented (backfilled)
**对应提交**: d918991…6ee971f（logo749/qmd-admin main）
**Input**: "给 tobilu/qmd 开发一个管理用的 UI，先设计" → 概设确认 → "开发"

## User Scenarios & Testing

### US1 - 集合与层级 context 管理 (Priority: P1)

作为知识库维护者，我要把散落的 markdown 目录注册为集合、配置检索规则，并在文件树上
给目录挂描述性 context，让 qmd 检索理解我的内容。

**Why this priority**: 集合与 context 是 qmd 的核心价值入口，没有它们其余页面无意义。
**Independent Test**: 添加一个目录为集合 → 运行索引 → 在树上给根与子目录写 context →
打开文档预览看到继承的 context。

**Acceptance Scenarios**（均已实测：curl + 浏览器，2026-12-03）:

1. **Given** 服务器上存在目录 /tmp/qmd-demo/notes，**When** 通过新建表单（含目录浏览器）提交名称与路径，**Then** 集合创建成功并出现在列表，glob 默认 `**/*.md`。
2. **Given** 集合已索引，**When** 在树的 `/work` 节点保存 context，**Then** 树节点即时显示该 context，且其下文档预览的 context 字段包含根与 `/work` 两级继承文本。
3. **Given** 集合 meetings，**When** 关闭"纳入默认检索"并保存 update 钩子 `git pull --ff-only`，**Then** 列表出现"已排除"标记，钩子持久化到 index.yml 且镜像进 DB。
4. **Given** 修改了 glob/ignore/路径，**When** 保存设置，**Then** 出现"需要运行索引更新才会生效"的提醒。
5. **Given** 删除集合确认框，**When** 确认删除，**Then** 索引中该集合的文档/向量/context 移除，磁盘文件保留。

### US2 - 索引与嵌入任务中心 (Priority: P2)

作为维护者，我要显式触发索引更新与向量嵌入，实时看到进度与日志，能取消，能安全地
强制重建。

**Why this priority**: 配置变更依赖任务生效；嵌入是语义搜索的前提。
**Independent Test**: 提交 embed 任务 → 观察 SSE 进度与日志 → 完成后仪表盘待嵌入清零。

**Acceptance Scenarios**（均已实测）:

1. **Given** 4 个已索引未嵌入文档，**When** 在 UI 提交嵌入任务，**Then** 任务卡显示运行中 spinner，完成后日志记录"4 个文档 / 4 个分块，耗时 19.6s，失败 0"（CPU，首次自动下载 GGUF 模型）。
2. **Given** 任务运行中，**When** 点击取消，**Then** 经 AbortSignal 安全退出，状态标"已取消（部分完成）"。
3. **Given** 勾选"强制全量重嵌"，**When** 提交，**Then** 先弹二次确认，说明清空现有向量的后果。
4. **Given** 外部 CLI 正持有嵌入锁，**When** 提交嵌入任务，**Then** 任务失败并提示"另一个嵌入进程正持有该索引的嵌入锁，请稍后重试"，不出现堆栈。
5. **Given** 两个任务同时提交，**When** 队列执行，**Then** 严格串行，第二个处于"排队中"。

### US3 - 仪表盘健康总览 (Priority: P3)

作为维护者，我打开首页即知索引健康状况与待办，并可一键跳转处理。

**Independent Test**: 造一个缺 context 的集合与未嵌入文档，仪表盘出现对应待办并可跳转。

**Acceptance Scenarios**（均已实测）:

1. **Given** 存在未嵌入文档，**Then** 统计卡"待生成向量"为琥珀色非零值，待办含"去生成向量"入口。
2. **Given** 集合无任何 context，**Then** 待办列出该集合；根 context 存在时其子目录不再误报缺失（按层级继承语义判定）。
3. **Given** 嵌入完成，**When** 任务结束事件到达，**Then** 仪表盘自动刷新，"向量索引"变绿色"就绪"。
4. **Given** 全局 context 未设置，**Then** 待办提示，且面板可保存/清除全局 context。

### Edge Cases

- 集合名不合法（非字母数字开头/含非法字符）→ 400 与中文错误说明。
- 路径不存在或非目录 → 400；重名集合 → 409。
- 跨 Origin 请求或非 loopback Host → 403。
- 文档自索引后被移动/删除 → 预览返回 not_found 及相似文件建议（透传 qmd）。

## Requirements

### Functional Requirements

- **FR-001**: 集合 CRUD：创建（名称/路径/glob/ignore 校验）、列表（含文档数、context 数、待嵌入数）、改名（向量随迁）、删除（仅索引）。
- **FR-002**: 集合设置编辑：路径、glob 掩码、ignore 规则（CLI 无命令，经 SDK 补齐）、includeByDefault 开关、update 钩子（含 shell 风险警示）。
- **FR-003**: 服务器目录浏览器：列目录、进入/返回上级，默认隐藏点目录。
- **FR-004**: 文件树：按已索引文档构建目录树，目录节点可增/改/删 context，根 `/` 支持；文件节点点击预览正文（≤500 行）与继承 context。
- **FR-005**: 全局 context 的读取、保存与清除。
- **FR-006**: 任务中心：update/embed 提交（范围选择、force、regex/auto 分块）、串行队列、SSE 实时进度与日志（节流 ≤~8 次/秒）、取消、force 二次确认。
- **FR-007**: EmbedLockBusyError 转译为友好中文提示；取消语义如实标注部分完成。
- **FR-008**: 状态聚合 API 与仪表盘：文档/待嵌入/待元数据计数、向量索引就绪、滞后天数、缺 context 待办（按继承语义）、全局 context 缺失提示、任务完成后自动刷新。
- **FR-009**: BM25 快速检索 API（POST /api/search/lex，为第二期预留；本期无 UI 入口）。
- **FR-010**: 安全：默认 loopback 绑定、Origin/Host 校验；静态托管前端产物，未构建时给出构建提示。
- **FR-011**: 配置生效提醒：path/mask/ignore 变更后提示需 update；嵌入相关文案说明模型切换需强制重嵌。

## Success Criteria

- **SC-001**: 全链路（建集合→update→context→预览→embed→仪表盘就绪）在样例语料上实测通过 —— 已达成（4 文档，2026-12-03）。
- **SC-002**: 嵌入 4 文档耗时 19.6s（CPU、含模型就绪），零失败 —— 已达成。
- **SC-003**: 三个页面浏览器实测渲染与交互正常，任务状态经 SSE 实时更新 —— 已达成。
- **SC-004**: 非 loopback Origin 请求被 403 拒绝 —— 已实现（中间件逻辑，未做穿透测试，标注：未验证）。

## Assumptions

- 单用户本机使用；操作者与服务器同机，路径为服务器绝对路径。
- 语料以 markdown 为主；其他文件类型沿用 qmd 默认行为。
- 首期不做认证、多索引、模型配置、trust 面板、搜索产品化。

## Known Issues & Deviations

- 上游 `getTopLevelPathsWithoutContext` 前缀格式与 SDK 存储不一致且不识别根继承，本应用在后端自算（见 plan Key Decisions #3）；未上游修复。
- bun.lock 未入库（依赖版本按 ^ 范围解析，存在漂移可能）。
- 文件树仅含已索引文件；无文件且无 context 的目录不可见。
- SSE snapshot 日志截断为末 80 行（完整日志上限 400 行在内存）。
- 无 LICENSE；仓库暂私有。
