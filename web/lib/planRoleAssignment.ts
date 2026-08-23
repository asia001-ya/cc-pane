// 派发者/执行者角色指派的纯逻辑：默认 plan 锚点 + 注册后的告知文案。
//
// 为什么需要「告知」这一步：注册只解决**权限**（send_to_worker 会校验调用方
// role == Leader），不解决「AI 不知道要派发」。实测把会话命名为「项目经理」后
// 让它派任务，orchestrator 日志里 send_to_worker 调用次数是 0——连一条拒绝都
// 没有，因为它从没尝试调用，而是自己跑 grep 把分析做了。工具名与 worker 名单
// 必须显式送到它上下文里。

/** worker 在告知文案里的最小标识。 */
export interface PlanRoleWorkerRef {
  sessionId: string;
  title: string;
  /** 该执行者所在仓库；跨项目团队（微服务）里 leader 靠它判断该派给谁。 */
  projectPath?: string;
}

export interface LeaderBriefingInput {
  leaderTitle: string;
  workers: PlanRoleWorkerRef[];
}

export interface WorkerBriefingInput {
  workerTitle: string;
  leaderTitle: string;
}

/**
 * 按项目路径 + leader 标签推导该团队的 plan 锚点路径。
 *
 * planPath 是 register_plan_leader 的必填字段，更关键的是它是 leader 的
 * **唯一性键**：后端 `find_leader_by_plan` 按 `(normalized_plan_path,
 * project_path)` 查，命中就 update 而不是新建（`task_binding_service.rs:275`）。
 *
 * 所以团队身份必须锚定到具体的 leader 标签，不能只用项目路径——同一项目里
 * 开两个团队时，第二个团队设派发者会**顶掉**第一个团队的 leader binding
 * （sessionId 被覆盖），而团队A 的 worker 仍挂在那条 binding 下，结果团队B
 * 能派给团队A 的 worker。用 tabId 兜住这个唯一性。
 *
 * 后端 `normalize_plan_path` 只做字符串规范化（正斜杠 + 去重复 + /mnt/ 折叠），
 * **不检查文件是否存在、也不做安全过滤**，所以 tabId 进路径前必须自己清洗。
 *
 * @param projectPath 项目根路径（Windows 反斜杠形式也可）
 * @param leaderTabId 派发者所在标签的 id（团队身份来源）
 * @returns 该团队专属的 plan 锚点路径
 */
export function planPathForTeam(projectPath: string, leaderTabId: string): string {
  const normalized = projectPath.trim().replace(/\\/g, "/").replace(/\/+$/, "");
  // 只留字母数字与横线：`..`、`/`、`\` 都会被清掉，拼出的路径跑不出 .ccpanes/teams/。
  const safeId = leaderTabId.replace(/[^a-zA-Z0-9-]/g, "") || "default";
  return `${normalized}/.ccpanes/teams/${safeId}.md`;
}

/**
 * 组装 leader 注册成功后要投给它的说明文本。
 *
 * @param input leader 标题与当前已登记的 worker 名单
 * @returns 投给 leader 会话的中文说明
 */
export function buildLeaderBriefing({ leaderTitle, workers }: LeaderBriefingInput): string {
  const roster = workers.length
    ? workers
        .map((w) => {
          // 带上仓库：跨项目团队里 leader 得知道「改订单服务」该发给哪个执行者。
          const where = w.projectPath ? `（${w.projectPath}）` : "";
          return `  - ${w.title}${where}：${w.sessionId}`;
        })
        .join("\n")
    : "  （还没有已登记的执行者）";

  return [
    `[CC-Panes] 你已被登记为派发者（plan leader），角色：${leaderTitle}。`,
    "",
    "当前执行者名单：",
    roster,
    "",
    "派发规则：",
    "1. 收到任务后**不要自己动手实现**，先拆解，再用 MCP 工具 send_to_worker 派给执行者。",
    "   - 点对点：send_to_worker({ workerSessionId: \"<上面的 sessionId>\", message: \"<任务>\" })",
    "   - 广播全部：send_to_worker({ planId: \"<你的 plan id>\", message: \"<任务>\" })",
    "2. 执行者忙时无需等待——send_to_worker 会自动排队，等它回到空闲再补投。",
    "3. 用 get_plan_collaboration 查看协作关系，用 get_session_output 看执行者进展。",
    "",
    "只有拆解、派发、汇总、验收由你做；具体编码由执行者完成。",
  ].join("\n");
}

/**
 * 组装 worker 注册成功后要投给它的说明文本。
 *
 * @param input worker 与其 leader 的标题
 * @returns 投给 worker 会话的中文说明
 */
export function buildWorkerBriefing({ workerTitle, leaderTitle }: WorkerBriefingInput): string {
  return [
    `[CC-Panes] 你已被登记为执行者（plan worker），角色：${workerTitle}。`,
    `派发者是「${leaderTitle}」，任务会由它通过 send_to_worker 发给你。`,
    "",
    "完成或受阻时用 MCP 工具 report_to_leader 回报：",
    "  report_to_leader({ workerId: \"<你的 binding id>\", status: \"completed\", summary: \"<一句话结论>\" })",
    "派发者忙时回报会自动排队，不会丢。",
  ].join("\n");
}
