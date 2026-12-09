export type Point = { x: number; y: number };
export type Direction = "horizontal" | "vertical";
export function direction(x: number, y: number): Direction | undefined {
  if (Math.max(Math.abs(x), Math.abs(y)) <= 10) return;
  return Math.abs(x) > Math.abs(y) ? "horizontal" : "vertical";
}
export function rowSwipe(distance: number, elapsed: number, width: number) {
  if (distance < -32) return "left";
  if (distance >= width * 0.35 || (distance > 24 && distance / Math.max(elapsed, 1) >= 0.65)) return "right";
}
export function slideAccepted(distance: number, travel: number) {
  return travel > 0 && distance / travel >= 0.8;
}
