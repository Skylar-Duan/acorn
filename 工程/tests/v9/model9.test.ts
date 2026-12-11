import { describe, expect, it } from "vitest";
import { defaultData9, newEntry, newPerson, newProject, newTask9 } from "../../src/core/v9/model9";

const at = "2026-12-08T08:00:00.000Z";

describe("v9 工厂", () => {
  it("核心对象只写必填项，内置人齐全", () => {
    expect(Object.keys(newTask9({ title: "写周报", createdAt: at })).sort()).toEqual(
      ["id", "title", "kind", "status", "order", "createdAt", "updatedAt"].sort());
    expect(Object.keys(newEntry("me", "comment", "正文", { at })).sort()).toEqual(["id", "at", "by", "kind", "text"].sort());
    expect(Object.keys(newProject("工作", "clay", at)).sort()).toEqual(["id", "name", "color", "order", "createdAt", "updatedAt"].sort());
    expect(Object.keys(newPerson("同事", "person", at)).sort()).toEqual(["id", "name", "kind", "order", "updatedAt"].sort());
    expect(defaultData9(at, "Skylar").people.map(({ id, name, order }) => [id, name, order])).toEqual([
      ["me", "Skylar", 0], ["ai:claude", "Claude", 1], ["ai:codex", "Codex", 2],
    ]);
  });
  it("未知字段保留，undefined 不写键", () => {
    expect(newTask9({ title: "保留", future: { n: 3 }, parentId: undefined })).toMatchObject({ future: { n: 3 } });
    expect(newTask9({ title: "省略", parentId: undefined })).not.toHaveProperty("parentId");
    expect(newEntry("me", "comment", "正文", { future: false })).toHaveProperty("future", false);
  });
});
