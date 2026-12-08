export type Position = { x: number; y: number };
export type GraphNode = { id: string; order: number };
export type GraphEdge = { from: string; to: string };

export const GRAPH_WIDTH = 176;
export const GRAPH_HEIGHT = 52;
const COLUMN = 236;
const ROW = 68;
const PAD = 24;

export function graphLayout(nodes: readonly GraphNode[], edges: readonly GraphEdge[]): Record<string, Position> {
  const sorted = [...nodes].sort((a, b) => a.order - b.order || a.id.localeCompare(b.id));
  const adjacent = new Map(sorted.map(node => [node.id, { before: [] as string[], after: [] as string[] }]));
  for (const { from, to } of edges) {
    const source = adjacent.get(from);
    const target = adjacent.get(to);
    if (!source || !target) continue;
    source.after.push(to);
    target.before.push(from);
  }
  const connected = sorted.filter(node => {
    const item = adjacent.get(node.id)!;
    return item.before.length || item.after.length;
  });
  const depth = new Map(connected.map(node => [node.id, 0]));
  const pending = new Map(connected.map(node => [node.id, adjacent.get(node.id)!.before.length]));
  const queue = connected.filter(node => pending.get(node.id) === 0);
  for (let i = 0; i < queue.length; i++) {
    const id = queue[i].id;
    for (const next of adjacent.get(id)!.after) {
      depth.set(next, Math.max(depth.get(next)!, depth.get(id)! + 1));
      const count = pending.get(next)! - 1;
      pending.set(next, count);
      if (!count) queue.push({ id: next, order: 0 });
    }
  }

  const lanes: GraphNode[][] = [];
  for (const node of connected) (lanes[depth.get(node.id)!] ??= []).push(node);
  const height = Math.max(0, ...lanes.map(lane => lane.length));
  const slots = new Map<string, number>();
  const initial = (lane: GraphNode[], i: number) => i + (height - lane.length) / 2;
  lanes.forEach(lane => lane.forEach((node, i) => slots.set(node.id, initial(lane, i))));
  const result: Record<string, Position> = Object.create(null);
  lanes.forEach((lane, col) => {
    const score = (node: GraphNode) => {
      const item = adjacent.get(node.id)!;
      const neighbors = item.before.filter(id => depth.get(id)! < col);
      if (!neighbors.length) return slots.get(node.id)!;
      return neighbors.reduce((sum, id) => sum + slots.get(id)!, 0) / neighbors.length;
    };
    const scores = new Map(lane.map(node => [node.id, score(node)]));
    lane.sort((a, b) => scores.get(a.id)! - scores.get(b.id)! ||
      a.order - b.order || a.id.localeCompare(b.id));
    lane.forEach((node, i) => {
      const y = initial(lane, i);
      slots.set(node.id, y);
      result[node.id] = { x: PAD + col * COLUMN, y: PAD * 2 + y * ROW };
    });
  });
  const isolated = sorted.filter(node => result[node.id] === undefined);
  const perRow = Math.max(3, Math.min(5, lanes.length));
  isolated.forEach((node, i) => {
    result[node.id] = { x: PAD + (i % perRow) * COLUMN, y: PAD * 2 + height * ROW + (height ? 40 : 0) + Math.floor(i / perRow) * ROW };
  });
  return result;
}
