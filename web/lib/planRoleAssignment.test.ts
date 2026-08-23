import { describe, expect, it } from "vitest";
import {
  buildLeaderBriefing,
  buildWorkerBriefing,
  planPathForTeam,
} from "./planRoleAssignment";

describe("plan role assignment", () => {
  // planPath 是 register_plan_leader 的必填字段，也是 leader 的**唯一性键**
  // ——后端 find_leader_by_plan 按 (normalized_plan_path, project_path) 查，
  // 命中就 update 而不是新建。所以同一项目内的两个团队必须落在不同 planPath 上，
  // 否则团队B 设派发者会顶掉团队A 的 leader binding（sessionId 被覆盖），
  // 而 A 的 worker 仍挂在那条 binding 下 → B 能派给 A 的 worker。
  it("isolates teams inside one project by leader tab", () => {
    const teamA = planPathForTeam("D:\\workspace\\check-in", "tab-pm-a");
    const teamB = planPathForTeam("D:\\workspace\\check-in", "tab-pm-b");
    expect(teamA).not.toBe(teamB);
  });

  // 同一个 leader 标签重复设角色必须落回同一个 plan：不稳定的话每次点都新建
  // 一个团队，已登记的 worker 全部失联（parent_id 指向旧 leader）。
  it("keeps one leader tab on a stable plan path", () => {
    const first = planPathForTeam("D:\\workspace\\check-in", "tab-pm-a");
    const second = planPathForTeam("D:\\workspace\\check-in", "tab-pm-a");
    expect(first).toBe(second);
    expect(first).toContain(".ccpanes");
  });

  it("keeps plan paths distinct across projects", () => {
    expect(planPathForTeam("D:\\workspace\\a", "tab-x")).not.toBe(
      planPathForTeam("D:\\workspace\\b", "tab-x"),
    );
  });

  // tabId 会进文件路径，形如 tab-<uuid>；路径分隔符与可疑字符必须清掉，
  // 否则拼出来的 planPath 会跑到别的目录去（normalize_plan_path 只做规范化，
  // 不做安全过滤）。
  it("sanitizes the tab id before putting it in a path", () => {
    const path = planPathForTeam("D:\\workspace\\check-in", "../../evil/tab");
    expect(path).not.toContain("..");
    expect(path.endsWith(".md")).toBe(true);
  });

  // 注册只解决权限，不解决「AI 不知道要派发」——实测项目经理未登记时
  // send_to_worker 调用次数为 0（连拒绝日志都没有），它把任务自己做了。
  // 所以注册成功后必须投一条说明，把工具名与 worker 名单交给它。
  it("tells the leader which tool to use and who the workers are", () => {
    const text = buildLeaderBriefing({
      leaderTitle: "项目经理",
      workers: [
        { sessionId: "sess-front", title: "前端-A" },
        { sessionId: "sess-java", title: "Java-B" },
      ],
    });

    expect(text).toContain("send_to_worker");
    expect(text).toContain("sess-front");
    expect(text).toContain("前端-A");
    expect(text).toContain("sess-java");
    // 必须明说「不要自己动手」，否则它对「项目经理」的默认理解就是自己分析。
    expect(text).toMatch(/不要自己|不自己/);
  });

  // 跨项目团队（微服务）里，leader 必须知道每个执行者在哪个仓库——否则它派
  // 「改订单服务」时不知道该发给谁，只能凭标题猜。
  it("tells the leader which repo each worker sits in", () => {
    const text = buildLeaderBriefing({
      leaderTitle: "产品经理",
      workers: [
        { sessionId: "s-order", title: "订单服务", projectPath: "D:\\svc\\order" },
        { sessionId: "s-pay", title: "支付服务", projectPath: "D:\\svc\\pay" },
      ],
    });

    expect(text).toContain("D:\\svc\\order");
    expect(text).toContain("D:\\svc\\pay");
  });

  it("still briefs a leader that has no workers yet", () => {
    const text = buildLeaderBriefing({ leaderTitle: "项目经理", workers: [] });
    expect(text).toContain("send_to_worker");
    expect(text).toMatch(/还没有|尚无/);
  });

  it("tells the worker how to report back", () => {
    const text = buildWorkerBriefing({
      workerTitle: "前端-A",
      leaderTitle: "项目经理",
    });
    expect(text).toContain("report_to_leader");
    expect(text).toContain("前端-A");
    expect(text).toContain("项目经理");
  });
});
