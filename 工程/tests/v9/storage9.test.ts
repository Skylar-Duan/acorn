import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createSaver9 } from "../../src/v2/app/storage9";
import { defaultData9, type AppData9 } from "../../src/core/v9/model9";

const book = (n: number): AppData9 => ({ ...defaultData9("2026-12-16T00:00:00Z"), marker: n });

describe("2.0 落盘器", () => {
  beforeEach(() => { vi.useFakeTimers(); });
  afterEach(() => { vi.useRealTimers(); });

  it("防抖：连改三次只写最后一份，写成后做一次每日备份", async () => {
    const writes: unknown[] = [];
    const backup = vi.fn(async () => true);
    const s = createSaver9({ save: async d => { writes.push(d.marker); }, dailyBackup: backup, onError: () => {} });
    s.save(book(1)); s.save(book(2)); s.save(book(3));
    expect(writes).toEqual([]);
    await vi.advanceTimersByTimeAsync(400);
    expect(writes).toEqual([3]);
    expect(backup).toHaveBeenCalledTimes(1);
    s.save(book(4));
    await vi.advanceTimersByTimeAsync(400);
    expect(writes).toEqual([3, 4]);
    expect(backup).toHaveBeenCalledTimes(1);
  });

  it("写失败：报错、那份不丢，重试时写进去", async () => {
    let fail = true;
    const writes: unknown[] = [];
    const errors: unknown[] = [];
    const s = createSaver9({
      save: async d => { if (fail) throw new Error("盘掉了"); writes.push(d.marker); },
      dailyBackup: async () => true, onError: e => errors.push(e),
    });
    s.save(book(7));
    await vi.advanceTimersByTimeAsync(400);
    expect(errors).toHaveLength(1);
    expect(s.failed).toBe(true);
    expect(s.dirty).toBe(true);
    fail = false;
    await s.retry();
    expect(writes).toEqual([7]);
    expect(s.failed).toBe(false);
    expect(s.dirty).toBe(false);
  });

  it("写到一半又改了：排队写最新那份，顺序不乱", async () => {
    const writes: unknown[] = [];
    let release!: () => void;
    const s = createSaver9({
      save: d => new Promise(r => { writes.push(d.marker); if (d.marker === 1) release = r; else r(); }),
      dailyBackup: async () => true, onError: () => {},
    });
    s.save(book(1));
    await vi.advanceTimersByTimeAsync(400);
    s.save(book(2));
    s.save(book(3));
    const flushed = s.flush();
    release();
    await flushed;
    expect(writes).toEqual([1, 3]);
  });

  it("flush：不等防抖，立即写掉", async () => {
    const writes: unknown[] = [];
    const s = createSaver9({ save: async d => { writes.push(d.marker); }, dailyBackup: async () => true, onError: () => {} });
    s.save(book(5));
    await s.flush();
    expect(writes).toEqual([5]);
  });

  it("偏好存这台设备，读坏了用默认值", () => {
    const mem = new Map<string, string>();
    const prefs = { getItem: (k: string) => mem.get(k) ?? null, setItem: (k: string, v: string) => void mem.set(k, v) };
    const s = createSaver9({ save: async () => {}, dailyBackup: async () => true, onError: () => {}, prefs });
    expect(s.loadPrefs({ dismissed: {} })).toEqual({ dismissed: {} });
    s.savePrefs({ dismissed: { a: "2026-12-16" } });
    expect(s.loadPrefs({ dismissed: {} })).toEqual({ dismissed: { a: "2026-12-16" } });
    mem.set("acorn-v2-prefs", "{坏");
    expect(s.loadPrefs({ dismissed: {} })).toEqual({ dismissed: {} });
  });
});
