// 2026-12-04 起图片等原 Plus 功能对所有账号开放（用户：「所有的都能够用 Plus」）。
import { describe, expect, it } from "vitest";
import { createPlusController } from "../src/core/plus";

const user = { email: "person@example.test", token: "synthetic-only" };
const other = { email: "other@example.test", token: "synthetic-other" };
const fixture = (supported = true) => createPlusController({ supported: () => supported });

describe("图片功能对所有账号开放", () => {
  it("支持图片的端：没登录、任何账号都可用，没有开关", () => {
    const plus = fixture();
    expect(plus.store.getState()).toMatchObject({ enabled: true, canToggle: false });
    plus.setSession(user);
    expect(plus.store.getState()).toMatchObject({ enabled: true, canToggle: false });
    expect(plus.setEnabled(false)).toBe(false);
    expect(plus.store.getState().enabled).toBe(true);
  });
  it("服务器回执不再决定资格：plus:false 或旧 ultra 字段都不改变可用状态", () => {
    const plus = fixture(); plus.setSession(user);
    expect(plus.applyMetadata(user.token, { email: " PERSON@EXAMPLE.TEST ", plus: false })).toBe(true);
    expect(plus.store.getState().enabled).toBe(true);
    expect(plus.applyMetadata("old-token", { email: user.email, plus: true })).toBe(false);
    expect(plus.applyMetadata(user.token, { email: other.email, plus: true })).toBe(false);
  });
  it("没做图片的端（网页版）始终不显示", () => {
    const plus = fixture(false); plus.setSession(user);
    expect(plus.store.getState().enabled).toBe(false);
    plus.setWindowContext(true);
    expect(plus.store.getState().enabled).toBe(false);
  });
  it("换账号、退出登录都会改 revision，进行中的图片操作随之作废", () => {
    const plus = fixture(); plus.setSession(user);
    const r1 = plus.store.getState().revision;
    plus.setSession(other); const r2 = plus.store.getState().revision;
    plus.setSession(null); const r3 = plus.store.getState().revision;
    expect(r2).toBeGreaterThan(r1); expect(r3).toBeGreaterThan(r2);
    expect(plus.store.getState().enabled).toBe(true);
    const before = plus.store.getState().revision; plus.setSession(null);
    expect(plus.store.getState().revision).toBe(before);
  });
});
