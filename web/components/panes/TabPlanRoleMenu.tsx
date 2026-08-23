// tab 右键菜单的「团队角色」子菜单：设为派发者 / 设为执行者。
//
// 为什么需要这个入口：注册 leader/worker 此前只有 MCP 工具路径（AI 自己调），
// UI 层零调用——用户把标签命名为「项目经理」并不会让 orchestrator 知道它是
// leader，`send_to_worker` 会因「调用方未登记 TaskBinding」拒绝派发。
//
// 注册成功后会自动把派发规则投给该会话（见 planRoleActions）：只给权限不给
// 说明的话，AI 仍然会自己动手——实测 send_to_worker 调用次数为 0。
import { useCallback, useEffect, useState } from "react";
import { Crown, HardHat } from "lucide-react";
import { toast } from "sonner";
import type { TFunction } from "i18next";

import {
  ContextMenuItem,
  ContextMenuSub,
  ContextMenuSubContent,
  ContextMenuSubTrigger,
} from "@/components/ui/context-menu";
import { assignPlanLeader, assignPlanWorker, listAssignableLeaders } from "@/lib/planRoleActions";
import type { Tab, TaskBinding } from "@/types";

interface TabPlanRoleMenuProps {
  tab: Tab;
  paneId: string;
  t: TFunction<"panes">;
}

/**
 * 指派结果 → toast 反馈。
 *
 * 注册成功但说明未送达要单独提示：权限确实生效了，静默的话用户会以为
 * 「设了角色但不管用」，而实际上只是那条说明没投进去。
 *
 * @param result 指派结果
 * @param roleLabel 角色名（已本地化）
 * @param t panes 命名空间的翻译函数
 */
function reportResult(
  result: Awaited<ReturnType<typeof assignPlanLeader>>,
  roleLabel: string,
  t: TFunction<"panes">,
): void {
  if (!result.ok) {
    const reasonKey =
      result.reason === "no-session"
        ? "planRoleReasonNoSession"
        : result.reason === "no-project"
          ? "planRoleReasonNoProject"
          : "planRoleReasonRegisterFailed";
    toast.error(t("planRoleAssignFailed", { role: roleLabel, reason: t(reasonKey) }));
    return;
  }
  if (result.briefingDelivered) {
    toast.success(t("planRoleAssignOk", { role: roleLabel }));
    return;
  }
  toast.warning(t("planRoleAssignNoBriefing", { role: roleLabel }));
}

/**
 * 取路径末段作为仓库短名（菜单里放全路径太长）。
 *
 * @param projectPath 项目路径
 * @returns 末级目录名
 */
function repoLabel(projectPath: string): string {
  const parts = projectPath.replace(/\\/g, "/").replace(/\/+$/, "").split("/");
  return parts[parts.length - 1] || projectPath;
}

export default function TabPlanRoleMenu({ tab, paneId, t }: TabPlanRoleMenuProps) {
  const [leaders, setLeaders] = useState<TaskBinding[]>([]);

  // 可指派的派发者按**工作空间**查（微服务产品跨多个仓库），见 listAssignableLeaders。
  useEffect(() => {
    let cancelled = false;
    listAssignableLeaders({
      workspaceName: tab.workspaceName,
      projectPath: tab.projectPath,
    }).then((items) => {
      if (!cancelled) setLeaders(items);
    });
    return () => {
      cancelled = true;
    };
  }, [tab.projectPath, tab.workspaceName]);

  const tabInfo = useCallback(
    () => ({
      id: tab.id,
      sessionId: tab.sessionId ?? undefined,
      projectPath: tab.projectPath,
      title: tab.title,
      paneId,
      workspaceName: tab.workspaceName,
      cliTool: tab.cliTool,
    }),
    [paneId, tab.cliTool, tab.id, tab.projectPath, tab.sessionId, tab.title, tab.workspaceName],
  );

  const handleLeader = useCallback(async () => {
    reportResult(await assignPlanLeader(tabInfo()), t("planRoleLeaderLabel"), t);
  }, [t, tabInfo]);

  const handleWorker = useCallback(
    async (leader: TaskBinding) => {
      const result = await assignPlanWorker(tabInfo(), {
        leaderId: leader.id,
        leaderTitle: leader.title,
        // 不传 planPath：后端 resolve_leader 优先用 leaderId，缺 planPath 时从
        // leader 继承（task_binding_service.rs:347）。拿 worker 自己的 tabId 去
        // 推路径会指向一个不存在的团队，反而把 worker 挂错。
        planPath: leader.planPath,
      });
      reportResult(result, t("planRoleWorkerLabel"), t);
    },
    [t, tabInfo],
  );

  // 只有活终端能承载角色：没有 PTY 会话就没有可派发/可回报的对象。
  if (tab.contentType !== "terminal" || !tab.sessionId) return null;

  return (
    <ContextMenuSub>
      <ContextMenuSubTrigger inset data-testid="plan-role-trigger">
        {t("planRoleMenu")}
      </ContextMenuSubTrigger>
      <ContextMenuSubContent className="w-56">
        <ContextMenuItem onSelect={() => void handleLeader()}>
          <Crown /> {t("planRoleSetLeader")}
        </ContextMenuItem>
        {leaders.length > 0 ? (
          <ContextMenuSub>
            <ContextMenuSubTrigger>
              <HardHat /> {t("planRoleSetWorker")}
            </ContextMenuSubTrigger>
            <ContextMenuSubContent className="w-56">
              {leaders.map((leader) => (
                <ContextMenuItem key={leader.id} onSelect={() => void handleWorker(leader)}>
                  {/* 跨项目团队里同名派发者很常见（多个微服务各有「项目经理」），
                      不是本项目的必须标出仓库名，否则只能靠猜。 */}
                  {leader.projectPath === tab.projectPath
                    ? t("planRoleWorkerUnder", { title: leader.title })
                    : t("planRoleWorkerUnderCrossRepo", {
                        title: leader.title,
                        repo: repoLabel(leader.projectPath),
                      })}
                </ContextMenuItem>
              ))}
            </ContextMenuSubContent>
          </ContextMenuSub>
        ) : (
          <ContextMenuItem disabled>
            <HardHat /> {t("planRoleSetWorkerDisabled")}
          </ContextMenuItem>
        )}
      </ContextMenuSubContent>
    </ContextMenuSub>
  );
}
