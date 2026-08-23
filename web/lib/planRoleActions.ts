// 派发者/执行者角色指派的编排动作：写 binding + 给会话投说明。
//
// 为什么从 UI 写 binding 是安全的：`register_plan_leader` 的 Tauri 命令路径
// **不做调用方身份校验**（`task_binding_commands.rs:81` 直接转发，service 只校验
// 字段非空）。而 `send_to_worker` 的身份校验发生在**派发时**——它从 caller 的
// launchId 反查 sessionId 再查 binding。所以只要 binding 里存的 sessionId 是对的，
// 谁写进去的并不重要。
//
// 直接从模块 import service（不走 @/services 桶文件）：桶文件会把终端、编排等
// 一大票模块拉进来，且既有测试对桶文件的 mock 覆盖不到这里（docs/78 记过这个坑）。
import { taskBindingService } from "@/services/taskBindingService";
import { terminalService } from "@/services/terminalService";
import type { TaskBinding, TaskBindingQuery } from "@/types";
import {
  buildLeaderBriefing,
  buildWorkerBriefing,
  planPathForTeam,
  type PlanRoleWorkerRef,
} from "./planRoleAssignment";

/** 指派角色所需的标签信息（只取用得到的字段，便于测试构造）。 */
export interface PlanRoleTabInfo {
  id: string;
  sessionId?: string;
  projectPath?: string;
  title?: string;
  paneId?: string;
  workspaceName?: string;
  cliTool?: string;
}

/** 指派 worker 时选定的归属 leader。 */
export interface PlanRoleLeaderRef {
  leaderId: string;
  leaderTitle: string;
  /** 可缺失：后端 resolve_leader 优先用 leaderId，缺失时从 leader 继承 planPath。 */
  planPath?: string;
}

export interface PlanRoleAssignResult {
  ok: boolean;
  /** 失败原因（ok=false 时给出，用于 toast）。 */
  reason?: "no-session" | "no-project" | "register-failed";
  binding?: TaskBinding;
  /** 说明是否成功投给该会话；注册成功但投递失败时为 false。 */
  briefingDelivered?: boolean;
  error?: unknown;
}

/**
 * 校验标签是否具备注册条件。
 *
 * @param tab 目标标签信息
 * @returns 缺失项对应的失败原因，具备条件时返回 null
 */
function missingPrerequisite(tab: PlanRoleTabInfo): PlanRoleAssignResult["reason"] | null {
  if (!tab.sessionId) return "no-session";
  if (!tab.projectPath) return "no-project";
  return null;
}

/**
 * 投递说明文本；失败不抛出，只报告是否送达。
 *
 * 注册已经落库、权限已经生效，投递失败不该回滚——但也不能静默，
 * 否则用户会以为「设了角色但不管用」。
 *
 * @param sessionId 目标会话
 * @param text 说明文本
 * @returns 是否送达
 */
async function deliverBriefing(sessionId: string, text: string): Promise<boolean> {
  try {
    await terminalService.submitToSession(sessionId, text);
    return true;
  } catch {
    return false;
  }
}

/**
 * 列出可指派归属的派发者。
 *
 * 范围是**工作空间**而不是单项目：微服务产品把一个产品拆成多个仓库，团队必须
 * 能跨项目。后端本就不限制——`register_plan_worker` 解析 leader 只用
 * leaderId/planPath（`task_binding_service.rs:338`），`send_to_worker` 只校验
 * `parent_id`（`orchestrator_service.rs:11069`），两处都不比对项目。
 *
 * 没有工作空间归属的散装项目退回本项目范围，否则会把整个库的 leader 全列出来。
 *
 * @param scope 当前标签的工作空间与项目路径
 * @returns 会话仍在的 leader binding 列表（会话已消失的不可指派）
 */
export async function listAssignableLeaders(scope: {
  workspaceName?: string;
  projectPath?: string;
}): Promise<TaskBinding[]> {
  const query: TaskBindingQuery = { role: "leader" };
  if (scope.workspaceName) {
    query.workspaceName = scope.workspaceName;
  } else if (scope.projectPath) {
    query.projectPath = scope.projectPath;
  } else {
    return [];
  }

  try {
    const result = await taskBindingService.query(query);
    return result.items.filter((item) => Boolean(item.sessionId));
  } catch {
    return [];
  }
}

/**
 * 把标签所在会话登记为派发者（plan leader），并把派发规则投给它。
 *
 * @param tab 目标标签信息
 * @returns 指派结果（含 binding 与说明送达状态）
 */
export async function assignPlanLeader(tab: PlanRoleTabInfo): Promise<PlanRoleAssignResult> {
  const missing = missingPrerequisite(tab);
  if (missing) return { ok: false, reason: missing };

  // 团队身份锚定到本标签：同一项目开多个团队时不会互相顶掉（见 planPathForTeam）。
  const planPath = planPathForTeam(tab.projectPath!, tab.id);
  let binding: TaskBinding;
  try {
    binding = await taskBindingService.registerPlanLeader({
      planPath,
      projectPath: tab.projectPath!,
      sessionId: tab.sessionId!,
      title: tab.title,
      paneId: tab.paneId,
      tabId: tab.id,
      workspaceName: tab.workspaceName,
      cliTool: tab.cliTool,
    });
  } catch (error) {
    return { ok: false, reason: "register-failed", error };
  }

  // 已挂在该 leader 下的 worker 要写进名单：leader 才知道能派给谁。
  // 查询失败不阻断——名单为空的说明仍然有用（它至少知道该用哪个工具）。
  let workers: PlanRoleWorkerRef[] = [];
  try {
    const result = await taskBindingService.query({ parentId: binding.id, role: "worker" });
    workers = result.items
      .filter((item) => Boolean(item.sessionId))
      .map((item) => ({
        sessionId: item.sessionId!,
        title: item.title,
        projectPath: item.projectPath,
      }));
  } catch {
    workers = [];
  }

  const briefingDelivered = await deliverBriefing(
    tab.sessionId!,
    buildLeaderBriefing({ leaderTitle: binding.title || tab.title || "派发者", workers }),
  );

  return { ok: true, binding, briefingDelivered };
}

/**
 * 把标签所在会话登记为指定 leader 的执行者（plan worker），并投递回报方式。
 *
 * @param tab 目标标签信息
 * @param leader 归属的 leader（由调用方在 UI 上选定）
 * @returns 指派结果（含 binding 与说明送达状态）
 */
export async function assignPlanWorker(
  tab: PlanRoleTabInfo,
  leader: PlanRoleLeaderRef,
): Promise<PlanRoleAssignResult> {
  const missing = missingPrerequisite(tab);
  if (missing) return { ok: false, reason: missing };

  let binding: TaskBinding;
  try {
    binding = await taskBindingService.registerPlanWorker({
      leaderId: leader.leaderId,
      planPath: leader.planPath,
      projectPath: tab.projectPath!,
      sessionId: tab.sessionId!,
      title: tab.title,
      paneId: tab.paneId,
      tabId: tab.id,
      workspaceName: tab.workspaceName,
      cliTool: tab.cliTool,
    });
  } catch (error) {
    return { ok: false, reason: "register-failed", error };
  }

  const briefingDelivered = await deliverBriefing(
    tab.sessionId!,
    buildWorkerBriefing({
      workerTitle: binding.title || tab.title || "执行者",
      leaderTitle: leader.leaderTitle,
    }),
  );

  return { ok: true, binding, briefingDelivered };
}
