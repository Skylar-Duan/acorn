import { expect, it } from "vitest";
import { extendDemoC4 } from "../../src/v2/demoC4";
import { demoData } from "../../src/v2/devData";
import { direction, rowSwipe, slideAccepted } from "../../src/v2/mobile/gesture";
import { needId, needsAction } from "../../src/v2/needs";
import { createStore9, devStorage } from "../../src/v2/store9";

const now = new Date(2026, 11, 9, 11, 20);
const data = extendDemoC4(demoData(now), now);
const today = "2026-12-09";

it("六种提醒排序、去重、单项稍后", () => {
  const list = needsAction(data, today, now);
  expect([...new Set(list.map(item => item.kind))]).toEqual(["approval", "review", "due", "late", "unlocked", "stale"]);
  expect(new Set(list.map(needId)).size).toBe(list.length);
  expect(needsAction(data, today, now, { "approval:demo-proposal-1": "2026-12-08" }).map(needId)).not.toContain("demo-proposal-1");
  expect(needsAction(data, today, now, { "approval:demo-proposal-1": "2026-12-07" }).map(needId)).toContain("demo-proposal-1");
});

it("方向锁、距离阈值、快速甩动与滑条", () => {
  expect(direction(8, 7)).toBeUndefined();
  expect(direction(11, 9)).toBe("horizontal");
  expect(direction(20, 29)).toBe("vertical");
  expect(rowSwipe(140, 400, 400)).toBe("right");
  expect(rowSwipe(130, 400, 400)).toBeUndefined();
  expect(rowSwipe(43, 45, 400)).toBe("right");
  expect(rowSwipe(-48, 400, 400)).toBe("left");
  expect(slideAccepted(80, 100)).toBe(true);
  expect(slideAccepted(79, 100)).toBe(false);
});

it("手机稍后一步撤销且能重做，账本里没有稍后字段", () => {
  const storage = devStorage(localStorage, "demo", true);
  const state = createStore9(data, storage, () => now).getState;
  state().dismiss("approval", "demo-proposal-1", today, true);
  expect(state().past).toHaveLength(1);
  expect(storage.load()).toEqual(data);
  expect(storage.loadPrefs().dismissed).toEqual({ "approval:demo-proposal-1": today });
  state().undo();
  expect(storage.loadPrefs().dismissed).toEqual({});
  state().redo();
  expect(storage.loadPrefs().dismissed).toEqual({ "approval:demo-proposal-1": today });
});
