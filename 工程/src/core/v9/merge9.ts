import { mergeProfiles } from "../merge.ts";
import { imageCloudEnabled, mergeImageSync } from "../imageLibrary.ts";
import { pruneGraveyard } from "../model.ts";
import type { FocusSession, TaskImage } from "../model.ts";
import { DATA_VERSION_9 } from "./model9.ts";
import type { AppData9, Entry, Proposal9, Task9 } from "./model9.ts";

type Stamped = { id: string; updatedAt: string };
type Graves = ReadonlySet<string>;
function mergeRecords<T extends { id: string }>(
  local: T[], remote: T[], stamp: (record: T) => string, graves: Graves, prefix = "",
): T[] {
  const byId = new Map<string, T>();
  for (const record of [...local, ...remote]) {
    const old = byId.get(record.id);
    if (!graves.has(prefix + record.id) && (!old || stamp(record) > stamp(old))) byId.set(record.id, record);
  }
  return [...byId.values()];
}
const updated = (record: Stamped) => record.updatedAt;
const editTime = (entry: Entry) => entry.editedAt ?? entry.at;
const byAt = (a: Entry, b: Entry) => a.at.localeCompare(b.at) || a.id.localeCompare(b.id);

function mergeSessions(local: FocusSession[], remote: FocusSession[]): FocusSession[] {
  const byKey = new Map<string, FocusSession>();
  for (const session of [...local, ...remote]) {
    const key = JSON.stringify([session.taskId, session.startedAt]);
    const old = byKey.get(key);
    if (!old || session.minutes > old.minutes) byKey.set(key, session);
  }
  return [...byKey.values()].sort((a, b) => a.startedAt.localeCompare(b.startedAt));
}

type Controls = AppData9["imageSync"];
function stateOf(controls: Controls, id: string) {
  const state = controls?.[id];
  return state && typeof state.sync === "boolean" && typeof state.updatedAt === "string" ? state : undefined;
}

function restoreImages(winner: Task9, left: Task9 | undefined, right: Task9 | undefined, local: Controls, remote: Controls, merged: Controls): Task9 {
  const original = winner.images ?? [];
  if (!left?.images?.length && !right?.images?.length && !original.length) return winner;
  const images = original.filter(image => !stateOf(merged, image?.id)?.deletedAt);
  const restore = (source: TaskImage[], own: Controls, other: Controls) => {
    for (const image of source) {
      const state = stateOf(merged, image?.id);
      if (state?.deletedAt) continue;
      const control = stateOf(own, image?.id);
      const incoming = stateOf(other, image?.id);
      const pending = control?.sync && !control.deletedAt && (!incoming || control.updatedAt > incoming.updatedAt);
      if (imageCloudEnabled({ imageSync: own }, image) && imageCloudEnabled({ imageSync: merged }, image) && !pending) continue;
      const match = images.findIndex(other => other?.id === image?.id && other?.dataUrl === image?.dataUrl);
      if (match < 0) images.push(image);
      else if (!state && image?.sync === false && images[match]?.sync !== false) images[match] = { ...images[match], sync: false };
    }
  };
  // 与 v8 的默认实参一致：对端没有控制表时使用当前合并结果。
  restore(left?.images ?? [], local, remote ?? merged);
  restore(right?.images ?? [], remote, local ?? merged);
  const projected = images.map(image => {
    const state = stateOf(merged, image?.id);
    return state && state.sync !== (image?.sync !== false) ? { ...image, sync: state.sync } : image;
  });
  if (projected.length === original.length && projected.every((image, i) => image === original[i])) return winner;
  const { images: _, ...rest } = winner;
  return projected.length ? { ...rest, images: projected } : rest;
}

function mergeProposals(local: Proposal9[], remote: Proposal9[]) {
  const proposals = new Map<string, Proposal9>();
  for (const item of [...local, ...remote]) {
    const previous = proposals.get(item.id);
    if (!previous || (item.status === "已处理" && (previous.status !== "已处理" ||
      (item.decidedAt ?? item.at) < (previous.decidedAt ?? previous.at)))) proposals.set(item.id, item);
  }
  return [...proposals.values()];
}

export function mergeData9(local: AppData9, remote: AppData9, now: number | string = Date.now()) {
  const graveyard = pruneGraveyard([...local.graveyard, ...remote.graveyard], typeof now === "string" ? Date.parse(now) : now);
  const graves = new Set(graveyard.map(g => g.id));
  const profiles = mergeProfiles(local.profiles, remote.profiles);
  const imageSync = mergeImageSync(local.imageSync, remote.imageSync);
  const localById = new Map(local.tasks.map(t => [t.id, t]));
  const remoteById = new Map(remote.tasks.map(t => [t.id, t]));
  const tasks = mergeRecords(local.tasks, remote.tasks, updated, graves).map(winner => {
    const left = localById.get(winner.id);
    const right = remoteById.get(winner.id);
    const timeline = mergeRecords(left?.timeline ?? [], right?.timeline ?? [], editTime, graves, "entry:").sort(byAt);
    let next = winner;
    if (timeline.length !== (winner.timeline?.length ?? 0) || timeline.some((e, i) => e !== winner.timeline?.[i])) {
      const { timeline: _, ...rest } = winner;
      next = timeline.length ? { ...rest, timeline } : rest;
    }
    if (winner.repeat?.kind === "weeklyTimes") {
      const checkIns = [...new Set([...(left?.checkIns ?? []), ...(right?.checkIns ?? [])])].sort();
      if (checkIns.length && JSON.stringify(checkIns) !== JSON.stringify(winner.checkIns)) next = { ...next, checkIns };
    }
    return restoreImages(next, left, right, local.imageSync, remote.imageSync, imageSync);
  });
  const final = new Set(tasks.map(t => t.id));
  const summary = {
    added: tasks.filter(t => !localById.has(t.id)).length,
    updated: tasks.filter(t => localById.has(t.id) && localById.get(t.id) !== t).length,
    removed: local.tasks.filter(t => !final.has(t.id)).length,
  };
  const data: AppData9 = {
    ...remote, ...local,
    version: Math.max(local.version, remote.version, DATA_VERSION_9),
    tasks,
    ...(local.proposals || remote.proposals ? { proposals: mergeProposals(local.proposals ?? [], remote.proposals ?? []) } : {}),
    projects: mergeRecords(local.projects, remote.projects, updated, graves),
    people: mergeRecords(local.people, remote.people, updated, graves),
    sessions: mergeSessions(local.sessions, remote.sessions),
    settings: local.settings, graveyard,
    ...(profiles !== undefined ? { profiles } : {}),
    ...(imageSync !== undefined ? { imageSync } : {}),
  };
  return { data, summary };
}
