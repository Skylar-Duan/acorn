// 98 12-10 要的写入口：项目改名 / 归档 / 属性走提议，section / planRank 直接写，新建任务同批 ref 串链
import { describe, expect, it } from "vitest";
import { runTool9 } from "../../src/core/v9/aiTools9";
import { defaultData9, newTask9, type AppData9 } from "../../src/core/v9/model9";
import { decideProposal } from "../../src/core/v9/ops";
import { proposalText } from "../../src/v2/proposalText";
import { TOOLS_9 } from "../../src/v2/app/aiBridge9";

const ctx = { now: "2026-12-10T08:00:00.000Z", by: "ai:claude" };
const me = { now: "2026-12-10T09:00:00.000Z", by: "me" };
function book(): AppData9 {
  const data = defaultData9(ctx.now);
  return {
    ...data,
    projects: [
      { id: "11", name: "工作室", code: "11", color: "clay", order: 0, updatedAt: ctx.now },
      { id: "03", name: "投顾", color: "moss", order: 1, updatedAt: ctx.now, workspace: { folder: "S:/old", ai: ["ai:codex"] } },
    ],
    tasks: [
      newTask9({ id: "law", title: "刑法学", projectId: "11", sequential: true, createdAt: ctx.now }),
      newTask9({ id: "l1", title: "第一讲一节", parentId: "law", createdAt: ctx.now }),
      newTask9({ id: "h1", title: "Harness", projectId: "11", createdAt: ctx.now }),
      newTask9({ id: "h2", title: "harness skill", projectId: "11", createdAt: ctx.now }),
    ],
  };
}
const run = (tool: string, args: unknown, data = book()) => runTool9(data, "acorn_" + tool, args, ctx);
const approveAll = (data: AppData9, id: string) => {
  const proposal = data.proposals!.find(p => p.id === id)!;
  return decideProposal(data, id, proposal.changes.map((_, i) => i), me);
};

describe("AI 改项目：都走提议", () => {
  it("改名、归档、改属性生成提议，不直接动项目；批准后生效", () => {
    const base = book();
    const out = run("propose_changes", { summary: "整理项目", changes: [
      { op: "rename_project", id: "11", value: "保富" },
      { op: "archive_project", id: "工作室" },
      { op: "update_project", id: "投顾", project: { code: "03", order: 5, workspace: { folder: "S:/AI/03-FinWriting", ai: ["Claude", "Codex"] } } },
    ] }, base);
    expect(out.result).not.toHaveProperty("error");
    expect(out.data!.projects).toBe(base.projects);
    expect(out.proposal!.changes.map(c => c.op)).toEqual(["rename_project", "archive_project", "update_project"]);
    expect(out.proposal!.changes[2].project?.workspace?.ai).toEqual(["ai:claude", "ai:codex"]);

    const { data, failures } = approveAll(out.data!, out.proposal!.id);
    expect(failures).toEqual([]);
    const [p11, p03] = data.projects;
    expect(p11).toMatchObject({ name: "保富", archived: true, updatedAt: me.now });
    expect(p03).toMatchObject({ name: "投顾", code: "03", order: 5, workspace: { folder: "S:/AI/03-FinWriting", ai: ["ai:claude", "ai:codex"] } });
  });

  it("null 清掉编号、文件夹；ai 设成 all", () => {
    const out = run("propose_changes", { changes: [
      { op: "update_project", id: "11", project: { code: null } },
      { op: "update_project", id: "03", project: { workspace: { folder: null, ai: "all" } } },
    ] });
    const { data } = approveAll(out.data!, out.proposal!.id);
    expect(data.projects[0]).not.toHaveProperty("code");
    expect(data.projects[1].workspace).toEqual({ ai: "all" });
  });

  it("新建项目时直接带属性", () => {
    const out = run("propose_changes", { changes: [
      { op: "create_project", value: "UNSW 学业与家人", ids: ["h1"], project: { code: "98", color: "#AA8844", workspace: { folder: "S:/98", ai: ["Claude"] } } },
    ] });
    const { data, failures } = approveAll(out.data!, out.proposal!.id);
    expect(failures).toEqual([]);
    const created = data.projects.find(p => p.name === "UNSW 学业与家人")!;
    expect(created).toMatchObject({ code: "98", color: "#AA8844", workspace: { folder: "S:/98", ai: ["ai:claude"] } });
    expect(data.tasks.find(t => t.id === "h1")!.projectId).toBe(created.id);
  });

  it("拒绝：重名、找不到项目、已归档、空属性、属性写错", () => {
    const bad = (change: Record<string, unknown>) => run("propose_changes", { changes: [change] }).result.error;
    expect(bad({ op: "rename_project", id: "11", value: "投顾" })).toContain("同名");
    expect(bad({ op: "rename_project", id: "不存在", value: "x" })).toContain("找不到");
    expect(bad({ op: "update_project", id: "11" })).toContain("project");
    expect(bad({ op: "update_project", id: "11", project: {} })).toContain("没有可改");
    expect(bad({ op: "update_project", id: "11", project: { order: "第一" } })).toContain("order");
    expect(bad({ op: "update_project", id: "11", project: { workspace: { ai: ["不存在的人"] } } })).toContain("人员");
    const archived = { ...book(), projects: book().projects.map(p => p.id === "11" ? { ...p, archived: true } : p) };
    expect(run("propose_changes", { changes: [{ op: "archive_project", id: "11" }] }, archived).result.error).toContain("已经归档");
  });

  it("提议期间被人抢先改了同名，批准时那一条失败、其余照做", () => {
    const out = run("propose_changes", { changes: [
      { op: "rename_project", id: "11", value: "保富" },
      { op: "update_project", id: "03", project: { code: "03" } },
    ] });
    const clash = { ...out.data!, projects: out.data!.projects.map(p => p.id === "03" ? { ...p, name: "保富" } : p) };
    const { data, failures } = approveAll(clash, out.proposal!.id);
    expect(failures.map(f => f.index)).toEqual([0]);
    expect(data.projects[1].code).toBe("03");
  });

  it("确认界面的文字", () => {
    const out = run("propose_changes", { changes: [
      { op: "rename_project", id: "11", value: "保富" },
      { op: "archive_project", id: "11" },
      { op: "update_project", id: "03", project: { code: "03", workspace: { folder: "S:/x", ai: ["Claude"] } } },
    ] });
    const texts = out.proposal!.changes.map(c => proposalText(c, out.data!));
    expect(texts).toEqual([
      "项目改名「工作室」→「保富」",
      "归档项目「工作室」",
      "项目「投顾」：编号 03 · 绑定文件夹 S:/x · 只开放给 Claude",
    ]);
  });
});

describe("AI 写任务：分组、手动排序、同批 ref", () => {
  it("section 与 planRank 可以直接写、也能清掉", () => {
    const { data } = run("update_tasks", { updates: [
      { id: "l1", section: "第1讲" }, { id: "h2", planRank: 1 }, { id: "h1", planRank: 2 },
    ] });
    expect(data!.tasks.find(t => t.id === "l1")!.section).toBe("第1讲");
    expect(data!.tasks.find(t => t.id === "h2")!.planRank).toBe(1);
    const cleared = run("update_tasks", { updates: [{ id: "l1", section: null }] }, data!).data!;
    expect(cleared.tasks.find(t => t.id === "l1")!.section).toBeUndefined();
  });

  it("新建任务回传 id；ref 能在同一批里当前置任务和母任务", () => {
    const out = run("create_tasks", { tasks: [
      { title: "落地后", project: "11", ref: "land", sequential: true },
      { title: "开银行卡", parentId: "land", ref: "bank" },
      { title: "办 TFN", parentId: "land", afterId: "bank", ref: "tfn" },
      { title: "身份纸", parentId: "land", afterId: "tfn" },
    ] });
    expect(out.result).not.toHaveProperty("error");
    const refs = out.result.refs as Record<string, string>;
    expect(Object.keys(refs)).toEqual(["land", "bank", "tfn"]);
    const tasks = out.result.tasks as { id: string; title: string; parentId?: string }[];
    expect(tasks).toHaveLength(4);
    const byTitle = new Map(out.data!.tasks.map(t => [t.title, t]));
    expect(byTitle.get("开银行卡")!.parentId).toBe(refs.land);
    expect(byTitle.get("办 TFN")!.after).toEqual([refs.bank]);
    expect(byTitle.get("身份纸")!.after).toEqual([refs.tfn]);
    expect(run("create_tasks", { tasks: [{ title: "a", ref: "x" }, { title: "b", ref: "x" }] }).result.error).toContain("重复");
  });

  it("工具说明里看得到新入口", () => {
    const schema = JSON.stringify(TOOLS_9);
    for (const word of ["section", "planRank", "ref", "rename_project", "archive_project", "update_project", "workspace"]) {
      expect(schema).toContain(word);
    }
  });
});
