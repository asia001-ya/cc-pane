# 供应商侧边栏入口 + 启动时指定供应商

> 日期：2026-08-21
> 基线：main @ `544366f8` / v0.12.4
> 参考项目：`D:\workspace\tht-panel`（ActivityBar 供应商页 + TerminalCreateDialog 渠道商下拉）

## 1. 背景与结论

用户诉求：侧边栏新增「供应商」菜单；启动终端时能选供应商；**不同终端可同时使用不同的中转供应商**。
「供应商」= 第三方 API 中转商（各自的 `baseUrl` + `apiKey`）。

### 1.1 现状调查结论

cc-pane 的供应商能力**已完整**，语义与诉求完全对应，无需新建数据模型：

- `ProviderType::Proxy` 即中转类型，字段 `["apiKey", "baseUrl"]`（`web/types/provider.ts:186`）
- 预设分类含 `proxy_intl`（国际中转）/ `domestic`（国内），见 `web/constants/providerPresets.ts`
- 每个 Provider 可挂模型列表（`models[]` + `defaultModelId` + `contextSize`）
- 后端 `resolve_provider_plan` 有五级优先级：显式请求 → launch profile → 工作空间绑定 → per-CLI 默认 → 原生凭证

**「不同终端同时用不同供应商」当前架构已支持**，证据三处：

| 证据 | 位置 |
|------|------|
| provider 解析在每次 spawn 内部完成，`env_vars` 是该次 spawn 的局部变量 | `cc-panes-core/src/services/terminal_service.rs:1750` |
| Claude 托管 settings 文件按 session 命名：`claude-provider-<sessionId>.json` | `cc-cli-adapters/src/claude.rs:252` |
| Managed 模式下冲突 env 键先置空再注入，防宿主/他家残留泄漏 | `provider_resolver.rs::managed_provider_conflict_env_keys` |

### 1.2 真正的缺口：UI 路径

| 启动路径 | 能否指定供应商 |
|----------|--------------|
| LauncherDialog（完整启动器） | ✅ 已有（`LauncherProviderRow`：inherit/explicit/none + 下拉 + Launch Profile） |
| 侧边栏右键「用 Claude 启动」等 32 项 | ❌ 不传 `providerId`，只能吃绑定/默认 |
| 侧边栏双击项目 / 首页最近项目 / 最近启动 | ❌ 同上 |

`resolveWorkspaceProjectLaunchOptions` 的 `providerId` / `providerSelection` 参数**本来就支持**（`web/utils/workspaceLaunch.ts:265`），只是这些调用方没传。

另有两处**已写好但未接线的孤儿代码**：
- `web/components/sidebar/ProvidersView.tsx` —— 无任何 import
- `appViewMode: "providers"` + `toggleProvidersMode()` —— 无任何调用点（`useActivityBarStore.ts:145`）

**结论：本次是「补 UI 路径」，不是「造供应商能力」。后端解析与注入逻辑一行不动。**

## 2. 不变式

贯穿全部改动，三条：

1. **解析权威只在后端。** 前端永不复刻优先级逻辑，只显示后端回传的结果。
   *为何*：`ProviderSource` 有五个来源，前端复刻一份必然与后端漂移。
2. **请求值与生效值分开存。** tab 现有的 `providerId` 是请求值（`inherit` 时为 undefined），新增字段存生效值。
   *为何*：混用会导致「显示跟随绑定、实际是甲家」这类最难查的错。
3. **per-session 隔离不得退化。** 新增的 provider 传递路径必须是 per-launch 参数，不引入进程级/全局级的「当前供应商」状态。
   *为何*：全局状态会直接毁掉「不同终端同时不同供应商」这个核心诉求。

第 3 条是对「侧栏切换全局当前供应商」方案的明确拒绝理由——它与核心诉求冲突。侧栏的「设为默认」（Star，已实现）保留，但它只影响**未指定时的回退**，不等于「当前供应商」。

## 3. 方案选择

### 3.1 生效值回传前端：扩展 `CreateSessionOutcome`（选定）

`ResolvedProviderPlan` 有完整解析结果但未回传前端。`terminalService.createSession()` 目前只返回 `sessionId`——`resolvedModelId` 后端已算好并回传到 HTTP 层，前端 `terminalService.ts:487` 拿到却直接丢弃。

顺着 `resolved_model_id` 的既有先例扩展，链路全线已通。

**被否决的替代**：

| 方案 | 否决理由 |
|------|---------|
| 挂到 `SessionStatusInfo` | 该结构是高频推送（每次状态更新全量带上），塞静态身份信息属滥用；provider 启动后不变，走高频通道纯浪费 |
| 前端本地推导 | 解析逻辑双写，前后端必然漂移（违反不变式 1） |

代价：`createSession(): Promise<string>` → 返回结构化对象，所有调用方跟改。改动机械，编译器全部指出。

### 3.2 右键菜单形态：顶层一项 + 轻量面板（选定）

现有右键菜单最多 8 CLI × 4 环境 = 32 项，已靠 favorites 收纳（issue #36 的教训）。

**被否决的替代**：
- 每个 CLI 挂二级子菜单 → 叠加「更多启动方式」成三层嵌套，且「点一下直接用默认启动」的快感变成「悬停→选」
- 只给常用项挂子菜单 → 冷门组合无法指定供应商，规则不一致

### 3.3 侧边栏定位：窄栏快捷入口（选定）

复用已写好的 `ProvidersView`（窄栏：CLI 工具 tab + 列表 + 设默认 + 删除），详细编辑仍走设置面板。

**被否决的替代**：全页视图（仿 tht-panel `ProviderView`）——与设置面板功能重复，要处理两处同步。

**连带清理**：既定窄栏方案，`appViewMode: "providers"` 与 `toggleProvidersMode()` 应删除，否则留下第二条语义冲突的死路径。

## 4. 四项改动

### ① 侧边栏供应商快捷入口

走 module registry，不硬编码按钮（ActivityBar 是 registry 驱动的，硬编码会绕过「图标条/右侧停靠/隐藏」三态位置切换）。

| 改动 | 文件 |
|------|------|
| `MODULE_IDS` 加 `"providers"`；注册 `ModuleDef`（`surfaces: ["activityBar","rightDock"]`、`defaultPosition: "activityBar"`、`minimal: false`） | `web/modules/registry.ts` |
| `ActivityView` 联合类型加 `"providers"` | `web/stores/useActivityBarStore.ts` |
| 删除 `appViewMode` 的 `"providers"` 取值与 `toggleProvidersMode()` | 同上 |
| 条件渲染 `{activeView === "providers" && <ProvidersView />}` | `web/components/Sidebar.tsx` |
| `moduleNames.providers` 补 zh-CN + en | `web/i18n/locales/{zh-CN,en}/sidebar.json` |

`ProvidersView.tsx` 本体不改。`sidebar:providers` i18n key 已存在（`sidebar.json:387`）。

图标选用 lucide `Plug`（`Server` 已被 ssh module 占用，重复会导致图标条两个相同图标）。

### ② 右键「指定供应商启动…」+ 轻量面板

顶层加 1 项，不动现有 32 项结构。新建 `ProviderLaunchDialog`：

- 三个下拉：CLI 工具 / 供应商 / 运行环境；+ 启动按钮
- 供应商列表经 `isProviderTypeCompatibleWithCli` 过滤（复用现成工具），当前默认项打标
- 复用 `ProviderAvatar` 保持视觉一致
- 环境下拉沿用 `canLaunchWsl` / `canLaunchSsh` 既有守卫，不可用时禁用并显示原因
- 挂到 `useDialogStore`（与 `openLauncher` 同构）

入口加在 `ProjectListItem` 与 `WorkspaceItem` 两处（只加其一会造成「项目能指定、工作空间不能」的无理由不一致）。

提交时：

```ts
resolveWorkspaceProjectLaunchOptions({
  workspace, project, cliTool, environment, machines,
  providerId,                      // 新传
  providerSelection: "explicit",   // 新传 —— 关键
})
```

**`providerSelection: "explicit"` 是让请求值优先于绑定/默认的开关。** 只传 `providerId` 而不传它会被 `inherit` 语义吞掉——这是本次最易写错的一处，必须有测试守着（见 §6）。

### ③ 终端标签显示当前供应商

```
resolve_provider_plan → ResolvedProviderPlan
  → CreateSessionOutcome { +resolved_provider_id, +resolved_provider_name }
  → [daemon] HTTP CreateSessionResponse 新增 resolvedProviderId / resolvedProviderName
       daemon_client 用 ResponseField::Missing 判旧版 daemon → 降级 None（不报错）
  → [进程内] 直接返回
  → Tauri command
  → terminalService.createSession() 返回结构化对象
  → TerminalTab.resolvedProviderId / resolvedProviderName
  → tab 标题渲染小标识 + tooltip 全名
```

涉及文件：`provider_resolver.rs`（读 plan）、`terminal_backend.rs:42`（`CreateSessionOutcome`）、`daemon_client.rs:263`、`cc-panes-daemon/src/server.rs`（响应结构 + `:852`/`:1768` 两处 `None` 构造点）、`web/services/terminalService.ts:478`、`web/types/terminal.ts`（`TerminalTab` / `TerminalPaneLeaf`）、tab 标题组件。

两个刻意选择：

- **回传 name 而非只回 id**：供应商可能在会话存续期被改名或删除，只存 id 会让标签变空或显示陈旧名。存 name 快照 = 显示「这个会话当时用的是谁」。
- **走 HTTP 响应字段，不走 emit**：刻意规避 CLAUDE.md 记的 daemon 边界坑——daemon 侧 emit 落进 `ws_emitter.rs` 的 `_ => {}` 会静默丢失。`resolved_model_id` 已证明 HTTP 这条路通（`server.rs:958`）。

### ④ 并发隔离测试

- **单元**：两份不同 provider 各自 `to_env_vars()`，断言 key 集合与值不交叉污染；`claude-provider-<sessionId>.json` 文件名按 session 区分
- **集成**：两个会话分别 explicit 指定不同供应商启动，断言各自 env 与 settings 文件互不影响

重点覆盖 **codex / gemini 等纯 env 注入路径**——Claude 有独立 settings 文件做物理隔离，纯 env 那批只靠进程边界，目前无测试守着。

## 5. 降级语义

`resolvedProviderName` 缺失有三种成因，**都是合法状态，不得报错**：

| 成因 | UI 表现 |
|------|---------|
| 会话走原生凭证（`plan.provider` 为 `None`，日志记 `<native>`） | 显示「系统默认」 |
| 旧版 daemon 还在跑（`binaries/` 里的 daemon 未重建） | 不显示标识 |
| 恢复出来的历史会话（未经过本次 spawn） | 不显示标识 |

第一种与后两种**表现必须不同**。混为一谈会让「daemon 没更新」伪装成「用的是原生凭证」——这正是 CLAUDE.md 反复强调的同形陷阱模式。

**恢复路径**：跨重启恢复的会话拿不到 `resolvedProviderName`（不在持久化里），选择**不显示**而非写入持久化。理由：写持久化要动 snapshot/restore 结构；且恢复出的会话仍在用旧进程已固定的 env，显示一个可能陈旧的名字不如不显示。

## 6. 错误处理

| 场景 | 处理 |
|------|------|
| 选中供应商与 CLI 不兼容 | 列表已过 `isProviderTypeCompatibleWithCli` 过滤；提交前再复核一次（防 provider 被并发删除） |
| 供应商列表为空 | 面板显示空态 + 「去添加」跳设置面板，而非只禁用按钮 |
| 供应商在面板打开后被删除 | 提交时 `resolve_provider_plan` 报错 → 沿用现有 `formatLaunchIssue` toast |
| 环境不可用（WSL 未装 / 无 SSH 机器） | 下拉项禁用 + 显示原因，沿用既有守卫 |
| `validate_provider_runtime` 失败（如 config_profile 目录不存在） | 已有错误路径，不改 |

**原则：不新增错误通道**，全部汇入已有的 `formatLaunchIssue` / toast。新增通道 = 新增一处可能被静默 swallow 的地方。

## 7. 测试计划

按 co-located 约定（`*.test.ts` 与实现同目录）。

**前端**
- `web/modules/registry.test.ts`：providers module 存在、`surfaces` 含 activityBar、默认位置正确
- `web/stores/useActivityBarStore.test.ts`：`toggleView("providers")` 行为；**删除 `toggleProvidersMode` 相关断言**
- `ProviderLaunchDialog.test.tsx`：兼容性过滤、空态、**提交时 `providerSelection: "explicit"` 必须被传**（守 §4② 的易错点）
- `web/utils/workspaceLaunch.test.ts`：传 providerId 时 options 正确携带

**后端**
- `provider_resolver.rs`：explicit 优先于 workspace 绑定与 per-CLI 默认（核对现有覆盖后补差额）
- `terminal_backend.rs` / `daemon_client.rs`：`resolvedProviderId` 缺失时降级 `None` 而非报错（守旧版 daemon 兼容）
- `cc-panes-daemon/src/server.rs`：响应体含 `resolvedProviderId` 键（对齐 `server.rs:1772` 现有 `resolvedModelId` 测试写法）
- 并发隔离（§4④）

**验证口径**（CLAUDE.md 已记的坑，写此避免实施时重踩）
- 不用 `cargo test | tail` / `npx tsc | head`——管道掩码退出码。用 `echo "EXIT=${PIPESTATUS[0]}"` 或不加管道
- 改了 daemon 必须 `cargo build -p cc-panes-daemon` 并拷到 `<target-dir>/debug/binaries/`，否则「测试全绿但跑的是旧二进制」
- 运行中的 exe 被锁（`os error 32`）时**改名**旧文件再拷新的，不必杀用户实例

## 8. 明确不做（YAGNI）

- 已运行终端内切换供应商（需重启会话，语义上等于新建）
- 供应商用量/额度统计
- 供应商健康检查 / 连通性探测
- 全页供应商视图（与设置面板重复）
- 把 `resolvedProviderName` 写入会话持久化（见 §5 恢复路径）
