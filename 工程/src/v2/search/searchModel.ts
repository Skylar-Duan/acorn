import { buildIndex } from "../../core/v9/derive";
import type { AppData9, Entry, Task9 } from "../../core/v9/model9";

const normalize = (text: string) => text.normalize("NFKC").toLowerCase();
export const searchTerms = (query: string) => normalize(query).trim().split(/\s+/).filter(Boolean);

export function highlighted(text: string, terms: string[]) {
  const offsets: { start: number; end: number }[] = [];
  let offset = 0;
  for (const ch of text.match(/\P{M}\p{M}*|\p{M}+/gu) ?? []) {
    const end = offset + ch.length;
    for (let i = 0; i < normalize(ch).length; i++) offsets.push({ start: offset, end });
    offset = end;
  }
  const folded = normalize(text);
  const ranges: { start: number; end: number }[] = [];
  for (const term of terms) {
    for (let pos = folded.indexOf(term); pos >= 0; pos = folded.indexOf(term, pos + 1)) {
      const start = offsets[pos]?.start;
      const end = offsets[pos + term.length - 1]?.end;
      if (start !== undefined && end !== undefined) ranges.push({ start, end });
    }
  }
  ranges.sort((a, b) => a.start - b.start);
  const parts: { text: string; match: boolean }[] = [];
  let cursor = 0;
  for (const range of ranges) {
    if (range.start > cursor) parts.push({ text: text.slice(cursor, range.start), match: false });
    if (range.end > cursor) {
      const previous = parts[parts.length - 1];
      if (range.start <= cursor && previous?.match) previous.text += text.slice(cursor, range.end);
      else parts.push({ text: text.slice(range.start, range.end), match: true });
    }
    cursor = Math.max(cursor, range.end);
  }
  if (cursor < text.length) parts.push({ text: text.slice(cursor), match: false });
  return parts;
}

export function excerpt(text: string, terms: string[]) {
  const parts = highlighted(text, terms);
  const first = parts.findIndex(part => part.match);
  if (first < 0) return text;
  const before = Array.from(parts.slice(0, first).map(part => part.text).join(""));
  const match = parts[first].text;
  const after = Array.from(parts.slice(first + 1).map(part => part.text).join(""));
  return (before.length > 20 ? "…" : "") + before.slice(-20).join("") + match +
    after.slice(0, 20).join("") + (after.length > 20 ? "…" : "");
}

export type SearchResult = { task: Task9; entry?: Entry };
export function searchTasks(data: AppData9, terms: string[], index = buildIndex(data)) {
  const titles: SearchResult[] = [];
  const comments: SearchResult[] = [];
  if (!terms.length) return { titles, comments };
  const priority = new Map<string, number>();
  for (const task of data.tasks) {
    if (!index.isAlive(task)) continue;
    const title = normalize(task.title);
    // 「#法律」只按标签筛；不带 # 的词，标签里有也算命中
    const tags = (task.tags ?? []).map(normalize);
    const tagTerms = terms.filter(term => term.startsWith("#") && term.length > 1);
    if (!tagTerms.every(term => tags.includes(term.slice(1)))) continue;
    const words = terms.filter(term => !tagTerms.includes(term));
    if (!words.length || words.every(term => title.includes(term) || tags.some(tag => tag.includes(term)))) {
      priority.set(task.id, (task.status === "done" || task.status === "dropped" ? 2 : 0) +
        Number(!words.some(term => title.startsWith(term))));
      titles.push({ task });
      continue;
    }
    const entries = (task.timeline ?? []).filter(entry => entry.kind === "comment" ||
      (entry.kind === "progress" && entry.by.startsWith("ai:")))
      .map(entry => ({ entry, body: normalize(entry.text) }));
    if (words.every(term => title.includes(term) || entries.some(({ body }) => body.includes(term)))) {
      for (const { entry, body } of entries) {
        if (words.some(term => !title.includes(term) && body.includes(term))) comments.push({ task, entry });
      }
    }
  }
  titles.sort((a, b) => priority.get(a.task.id)! - priority.get(b.task.id)! ||
    b.task.updatedAt.localeCompare(a.task.updatedAt));
  comments.sort((a, b) => b.entry!.at.localeCompare(a.entry!.at));
  return { titles: titles.slice(0, 50), comments: comments.slice(0, Math.max(0, 50 - titles.length)) };
}
