import { describe, expect, it } from "vitest";
import { mergeData } from "../../src/core/merge";
import { defaultData, newTask } from "../../src/core/model";
import { mergeData9 } from "../../src/core/v9/merge9";
import { defaultData9, newEntry, newPerson, newProject, newTask9 } from "../../src/core/v9/model9";

const at = "2026-12-07T08:00:00.000Z";
const later = "2026-12-08T08:00:00.000Z";
const end = "2026-12-08T09:00:00.000Z";
const task = (id: string) => newTask9({ id, title: id, createdAt: at });

describe("v9 合并", () => {
  it("同母不同子各改各的，返回本机看到的增改删", () => {
    const a = { ...task("a"), parentId: "p" };
    const b = { ...task("b"), parentId: "p" };
    const parent = task("p");
    const local = { ...defaultData9(at), tasks: [parent, { ...a, title: "本机 A", updatedAt: later }, b] };
    const remote = { ...defaultData9(at), tasks: [parent, a, { ...b, title: "云端 B", updatedAt: later }, task("added")] };
    const result = mergeData9(local, remote, end);
    expect(result.data.tasks.map(t => t.title)).toEqual(["p", "本机 A", "云端 B", "added"]);
    expect(result.summary).toEqual({ added: 1, updated: 1, removed: 0 });
  });
  it("整条赢家保留未知字段，动态独立并集并取较晚正文", () => {
    const msg = newEntry("me", "comment", "原文", { id: "msg", at });
    const l = newEntry("me", "system", "本机", { id: "l", at: later });
    const r = newEntry("me", "comment", "云端", { id: "r", at: end });
    const local = { ...defaultData9(at), tasks: [{ ...task("a"), timeline: [msg, l], future: true, updatedAt: end }], localExtra: 1 };
    const remote = {
      ...defaultData9(at), version: 11, tasks: [{ ...task("a"), timeline: [{ ...msg, text: "已改", editedAt: later }, r] }],
      remoteExtra: 2,
    };
    const merged = mergeData9(local, remote, end).data;
    expect(merged).toMatchObject({ version: 11, localExtra: 1, remoteExtra: 2, tasks: [{ future: true }] });
    expect(merged.settings).toBe(local.settings);
    expect(merged.tasks[0].timeline?.map(e => e.text)).toEqual(["已改", "本机", "云端"]);
    expect(mergeData9(merged, remote, end).summary.updated).toBe(0);
  });
  it("四类墓碑过滤且保留墓碑上的未来字段", () => {
    const entry = newEntry("me", "comment", "已删", { id: "x", at });
    const person = newPerson("同事", "person", at);
    const project = newProject("项目", "moss", at);
    const remote = {
      ...defaultData9(at), projects: [project], people: [person],
      tasks: [{ ...task("a"), updatedAt: end, timeline: [entry] }, task("b")],
    };
    const graveyard = [project.id, person.id, "entry:x", "b"].map(id => ({ id, at: later, future: true }));
    const { data } = mergeData9({ ...defaultData9(at), graveyard }, remote, end);
    expect(data.projects.map(p => p.id)).toEqual(["project:personal"]);
    expect(data.people.map(p => p.id)).toEqual(["me", "ai:claude", "ai:codex"]);
    expect(data.graveyard).toEqual(graveyard);
    expect(data.tasks.map(t => t.id)).toEqual(["a"]);
    expect(data.tasks[0]).not.toHaveProperty("timeline");
  });
  it.each(["仅本机", "重新同步", "已删除"])("图片行为与 v8 对照：%s", state => {
    const image = { id: "pic", name: "图", bytes: 1, dataUrl: "data:image/png;base64,AA==", height: 1, width: 1, sync: false };
    const local = { ...defaultData9(at), tasks: [{ ...task("a"), images: [image] }],
      imageSync: state === "仅本机" ? undefined : { pic: { sync: true, updatedAt: later } } };
    const remote = {
      ...defaultData9(at), tasks: [{ ...task("a"), title: "云端正文", updatedAt: end }],
      imageSync: state === "已删除" ? { pic: { sync: false, updatedAt: end, deletedAt: end } } : undefined,
    };
    const legacy = (d: typeof local | typeof remote) => ({
      ...defaultData(), imageSync: d.imageSync,
      tasks: d.tasks.map(t => newTask({ id: t.id, title: t.title, updatedAt: t.updatedAt, images: "images" in t ? t.images : undefined })),
    });
    const before = mergeData(legacy(local), legacy(remote), Date.parse(end)).data;
    const after = mergeData9(local, remote, end).data;
    expect(after.tasks[0].title).toBe(before.tasks[0].title);
    expect(after.tasks[0].images ?? []).toEqual(before.tasks[0].images ?? []);
    expect(after.imageSync).toEqual(before.imageSync);
  });
});
