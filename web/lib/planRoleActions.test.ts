import { beforeEach, describe, expect, it, vi } from "vitest";

const registerPlanLeader = vi.fn();
const registerPlanWorker = vi.fn();
const query = vi.fn();
const submitToSession = vi.fn();

vi.mock("@/services/taskBindingService", () => ({
  taskBindingService: {
    registerPlanLeader: (...args: unknown[]) => registerPlanLeader(...args),
    registerPlanWorker: (...args: unknown[]) => registerPlanWorker(...args),
    query: (...args: unknown[]) => query(...args),
  },
}));
vi.mock("@/services/terminalService", () => ({
  terminalService: {
    submitToSession: (...args: unknown[]) => submitToSession(...args),
  },
}));

import { assignPlanLeader, assignPlanWorker, listAssignableLeaders } from "./planRoleActions";

const TAB = {
  sessionId: "sess-pm",
  projectPath: "D:\\workspace\\check-in",
  title: "项目经理",
  id: "tab-pm",
};

describe("plan role actions", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    registerPlanLeader.mockResolvedValue({ id: "bind-leader", title: "项目经理" });
    registerPlanWorker.mockResolvedValue({ id: "bind-worker", title: "前端-A" });
    query.mockResolvedValue({ items: [], total: 0, hasMore: false });
  });

  it("registers the leader with the tab's own session id", async () => {
    await assignPlanLeader(TAB);

    expect(registerPlanLeader).toHaveBeenCalledWith(
      expect.objectContaining({
        sessionId: "sess-pm",
        projectPath: "D:\\workspace\\check-in",
        title: "项目经理",
        tabId: "tab-pm",
      }),
    );
    // planPath 必填，且必须由项目路径稳定推导（配对键，见 planRoleAssignment）。
    expect(registerPlanLeader.mock.calls[0][0].planPath).toContain(".ccpanes");
  });

  // 这是整个特性的关键一步：注册只给权限，不给「知道要派发」。
  it("briefs the leader right after registering so it actually dispatches", async () => {
    await assignPlanLeader(TAB);

    expect(submitToSession).toHaveBeenCalledWith("sess-pm", expect.stringContaining("send_to_worker"));
  });

  it("includes already-registered workers in the leader briefing", async () => {
    query.mockResolvedValue({
      items: [{ id: "w1", sessionId: "sess-front", title: "前端-A", role: "worker" }],
      total: 1,
      hasMore: false,
    });

    await assignPlanLeader(TAB);

    const text = submitToSession.mock.calls[0][1] as string;
    expect(text).toContain("sess-front");
    expect(text).toContain("前端-A");
  });

  // 隔离的实际保障：worker 名单按 parentId 查，而 parentId 是本 leader 的
  // binding id。团队B 的 worker 挂在 B 的 leader 下，不可能进 A 的名单。
  it("scopes the worker roster to this leader only", async () => {
    await assignPlanLeader(TAB);

    expect(query).toHaveBeenCalledWith(
      expect.objectContaining({ parentId: "bind-leader", role: "worker" }),
    );
  });

  // 会话没有 sessionId 就无法注册——PTY 还没建起来时点菜单会走到这里。
  it("refuses to register a tab without a live session", async () => {
    const result = await assignPlanLeader({ ...TAB, sessionId: undefined });

    expect(result.ok).toBe(false);
    expect(registerPlanLeader).not.toHaveBeenCalled();
    expect(submitToSession).not.toHaveBeenCalled();
  });

  it("registers a worker under the chosen leader and briefs it", async () => {
    await assignPlanWorker(
      { ...TAB, sessionId: "sess-front", title: "前端-A", id: "tab-front" },
      { leaderId: "bind-leader", leaderTitle: "项目经理", planPath: "D:/x/.ccpanes/team-plan.md" },
    );

    expect(registerPlanWorker).toHaveBeenCalledWith(
      expect.objectContaining({
        sessionId: "sess-front",
        leaderId: "bind-leader",
        title: "前端-A",
      }),
    );
    expect(submitToSession).toHaveBeenCalledWith(
      "sess-front",
      expect.stringContaining("report_to_leader"),
    );
  });

  // 告知失败不该让注册回滚：binding 已经写进去了，权限是真的生效了。
  // 静默吞掉会让用户以为「设了角色但不管用」，所以要在结果里带出来。
  it("reports a briefing failure without claiming the registration failed", async () => {
    submitToSession.mockRejectedValue(new Error("pty busy"));

    const result = await assignPlanLeader(TAB);

    expect(result.ok).toBe(true);
    expect(result.briefingDelivered).toBe(false);
  });
});

// 微服务产品 = 一个产品拆成多个仓库，团队必须能跨项目。后端本就不限制：
// register_plan_worker 解析 leader 只用 leaderId/planPath（task_binding_service.rs:338），
// send_to_worker 只校验 parent_id（orchestrator_service.rs:11069），两处都不比对项目。
// 所以可指派的 leader 范围应当是**工作空间**（三层模型里的多项目集合），不是单项目。
describe("assignable leader scope", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    query.mockResolvedValue({ items: [], total: 0, hasMore: false });
  });

  it("scopes leaders to the whole workspace so microservice repos can share a team", async () => {
    await listAssignableLeaders({ workspaceName: "payments", projectPath: "D:\\svc\\order" });

    expect(query).toHaveBeenCalledWith(
      expect.objectContaining({ workspaceName: "payments", role: "leader" }),
    );
    // 必须**不带** projectPath，否则别的微服务里的派发者查不出来。
    expect(query.mock.calls[0][0]).not.toHaveProperty("projectPath");
  });

  // 没有工作空间归属的标签（散装项目）只能退回本项目，否则会把全库 leader 都列出来。
  it("falls back to the project when the tab has no workspace", async () => {
    await listAssignableLeaders({ workspaceName: undefined, projectPath: "D:\\svc\\order" });

    expect(query).toHaveBeenCalledWith(
      expect.objectContaining({ projectPath: "D:\\svc\\order", role: "leader" }),
    );
  });

  it("drops leaders whose session is gone", async () => {
    query.mockResolvedValue({
      items: [
        { id: "l1", sessionId: "s1", title: "A" },
        { id: "l2", sessionId: null, title: "B" },
      ],
      total: 2,
      hasMore: false,
    });

    const leaders = await listAssignableLeaders({
      workspaceName: "payments",
      projectPath: "D:\\svc\\order",
    });

    expect(leaders.map((l) => l.id)).toEqual(["l1"]);
  });
});
