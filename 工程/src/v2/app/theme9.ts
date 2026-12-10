// 2.0 主题（spec §13，C5 §2.6）：一套主题 = 页面底色、卡片底色、强调色、强调浅色、日程色板 6 色、深色版本。
// 加新主题只往 THEMES 里加一条，不改别的代码。默认「橡果」（C1–C4 一直用的深绿，用户已看惯）。
// 主题与深色模式只跟这台设备走（存 localStorage，acorn- 开头）。
export type Mode9 = "system" | "light" | "dark";
interface Palette { bg: string; side: string; surface: string; acc: string; accSoft: string; schedule: [string, string, string, string, string, string] }
export interface Theme9 { id: string; name: string; light?: Palette; dark: Palette }

const DARK_BASE = { bg: "#17181a", side: "#1c1d20", surface: "#212226" };
const soft = (hex: string, alpha: number) => hex + Math.round(alpha * 255).toString(16).padStart(2, "0");

export const THEMES: Theme9[] = [
  { id: "acorn", name: "橡果",
    light: { bg: "#ffffff", side: "#f5f6f1", surface: "#ffffff", acc: "#2f6b4f", accSoft: "#e6f0ea", schedule: ["#3f8f68", "#3e6fb8", "#c7833a", "#8c6cc4", "#c95f7a", "#4f8f9a"] },
    dark: { ...DARK_BASE, acc: "#5fae86", accSoft: soft("#5fae86", .16), schedule: ["#5fae86", "#6f9be0", "#e0a35e", "#a98be0", "#e07f99", "#6fb6c0"] } },
  { id: "plain", name: "素白",
    light: { bg: "#ffffff", side: "#f7f7f5", surface: "#ffffff", acc: "#3a3a3c", accSoft: "#ececea", schedule: ["#5b6b7a", "#3e6fb8", "#c7833a", "#8c6cc4", "#c95f7a", "#3f8f68"] },
    dark: { ...DARK_BASE, acc: "#d6d6d8", accSoft: soft("#d6d6d8", .14), schedule: ["#9aa8b5", "#6f9be0", "#e0a35e", "#a98be0", "#e07f99", "#5fae86"] } },
  { id: "navy", name: "墨蓝",
    light: { bg: "#ffffff", side: "#f4f6f9", surface: "#ffffff", acc: "#2b4c7e", accSoft: "#e3e9f3", schedule: ["#2b4c7e", "#3f8f68", "#c7833a", "#8c6cc4", "#c95f7a", "#4f8f9a"] },
    dark: { ...DARK_BASE, acc: "#7fa3db", accSoft: soft("#7fa3db", .16), schedule: ["#7fa3db", "#5fae86", "#e0a35e", "#a98be0", "#e07f99", "#6fb6c0"] } },
  { id: "dusk", name: "晚霞",
    light: { bg: "#ffffff", side: "#fbf6f2", surface: "#ffffff", acc: "#d9603b", accSoft: "#fbe7df", schedule: ["#d9603b", "#3e6fb8", "#c7a03a", "#8c6cc4", "#3f8f68", "#c95f7a"] },
    dark: { ...DARK_BASE, acc: "#ec8a69", accSoft: soft("#ec8a69", .16), schedule: ["#ec8a69", "#6f9be0", "#e0c05e", "#a98be0", "#5fae86", "#e07f99"] } },
  { id: "lavender", name: "薰衣",
    light: { bg: "#ffffff", side: "#f6f5fa", surface: "#ffffff", acc: "#6e5bb8", accSoft: "#ebe7f6", schedule: ["#6e5bb8", "#3e6fb8", "#c7833a", "#3f8f68", "#c95f7a", "#4f8f9a"] },
    dark: { ...DARK_BASE, acc: "#a594e6", accSoft: soft("#a594e6", .16), schedule: ["#a594e6", "#6f9be0", "#e0a35e", "#5fae86", "#e07f99", "#6fb6c0"] } },
  { id: "night", name: "夜",
    dark: { ...DARK_BASE, acc: "#e0a84e", accSoft: soft("#e0a84e", .16), schedule: ["#e0a84e", "#6f9be0", "#5fae86", "#a98be0", "#e07f99", "#6fb6c0"] } },
];
export const DEFAULT_THEME = "acorn";
const THEME_KEY = "acorn-v2-theme";
const MODE_KEY = "acorn-v2-mode";

export function themeById(id: string | null | undefined) {
  return THEMES.find(t => t.id === id) ?? THEMES.find(t => t.id === DEFAULT_THEME)!;
}

/** 这套主题在这个模式下实际用哪一版（「夜」只有深色） */
export function paletteFor(theme: Theme9, mode: Mode9, systemDark: boolean): { palette: Palette; dark: boolean } {
  const dark = !theme.light || mode === "dark" || (mode === "system" && systemDark);
  return { palette: dark ? theme.dark : theme.light!, dark };
}

export function themeVars(theme: Theme9, mode: Mode9, systemDark: boolean): Record<string, string> {
  const { palette, dark } = paletteFor(theme, mode, systemDark);
  const ink = dark ? { ink: "#ececee", sub: "#a1a1a6", mute: "#6e6e73", line: "#2e2f33", hover: "#26272b", sel: "#2c2d31", shadow: "rgba(0,0,0,.5)", shadowLight: "rgba(0,0,0,.3)", shade: "rgba(0,0,0,.5)", need: "#1d1e21", onAcc: "#111" }
    : { ink: "#1c1c1e", sub: "#6e6e73", mute: "#a1a1a6", line: "#ececea", hover: "#f3f3f1", sel: "#ededea", shadow: "rgba(0,0,0,.16)", shadowLight: "rgba(0,0,0,.08)", shade: "rgba(0,0,0,.18)", need: "#fafbf9", onAcc: "#fff" };
  return {
    "--bg": palette.bg, "--side": palette.side, "--surface": palette.surface,
    "--acc": palette.acc, "--acc-soft": palette.accSoft, "--on-acc": ink.onAcc,
    "--ink": ink.ink, "--sub": ink.sub, "--mute": ink.mute, "--line": ink.line, "--hover": ink.hover, "--sel": ink.sel,
    "--shadow": ink.shadow, "--shadow-light": ink.shadowLight, "--shade": ink.shade, "--need": ink.need,
    ...Object.fromEntries(palette.schedule.map((c, i) => [`--p${i}`, c])),
  };
}

export function readTheme(storage: Pick<Storage, "getItem"> | undefined = globalThis.localStorage) {
  return { theme: themeById(storage?.getItem(THEME_KEY)).id, mode: (["system", "light", "dark"].includes(storage?.getItem(MODE_KEY) ?? "") ? storage!.getItem(MODE_KEY) : "system") as Mode9 };
}

export function saveTheme(theme: string, mode: Mode9, storage: Pick<Storage, "setItem"> | undefined = globalThis.localStorage) {
  try { storage?.setItem(THEME_KEY, theme); storage?.setItem(MODE_KEY, mode); } catch { /* 存不下就只管这一次 */ }
}

/** 把主题写到页面上；跟随系统时系统切深浅色也跟着变 */
export function applyTheme9(root: HTMLElement = document.documentElement) {
  const media = typeof matchMedia === "function" ? matchMedia("(prefers-color-scheme: dark)") : undefined;
  const paint = () => {
    const { theme, mode } = readTheme();
    const vars = themeVars(themeById(theme), mode, !!media?.matches);
    for (const [k, v] of Object.entries(vars)) root.style.setProperty(k, v);
    root.dataset.dark = String(paletteFor(themeById(theme), mode, !!media?.matches).dark);
  };
  paint();
  media?.addEventListener?.("change", paint);
  return paint;
}
