export type Leg = { term: string; amount?: number; change?: number };
export type Instrument = { key: string; name: string; ambiguous: boolean; limitedFeed?: boolean; legs: Leg[] };
export type Snapshot = { rows: Instrument[]; venue?: string; venues: string[]; feedSeen: boolean; day: string; at: number };
export function summarize(row: Instrument) {
  const known = row.legs.filter(leg => typeof leg.amount === "number" && Number.isFinite(leg.amount) && leg.amount >= 0);
  const amount = !row.ambiguous && known.length ? known.reduce((sum, leg) => sum + leg.amount!, 0) : undefined;
  const colors = known.filter(leg => leg.amount! > 0 && Number.isFinite(leg.change));
  const color = colors.find(leg => leg.term === "24 h") ?? colors.find(leg => leg.term === "CI") ?? colors[0];
  const partial = known.length > 0 && known.length < row.legs.length;
  const status = row.ambiguous ? "Identidad ambigua" : amount === undefined ? "Monto sin dato" : partial ? "Monto parcial" :
    amount === 0 ? "Sin operaciones" : "Monto informado";
  return { ...row, amount, partial, status, change: color?.change, colorTerm: color?.term };
}
export type Entry = ReturnType<typeof summarize>;
export const heatScale = [
  { value: -5.5, color: "#f23645", ink: "#101717" },
  { value: -3.5, color: "#b22833", ink: "#fff" },
  { value: -1.5, color: "#801922", ink: "#fff" },
  { value: 0, color: "#263b31", ink: "#fff" },
  { value: 1.5, color: "#214b36", ink: "#fff" },
  { value: 3.5, color: "#056636", ink: "#fff" },
  { value: 5.5, color: "#089950", ink: "#101717" },
] as const;
export const missingHeat = { color: "#465364", ink: "#fff" };
// The zero band starts at zero. Other boundaries use the midpoints between legend marks.
const [nearZero, moderate, strong] = heatScale.slice(3, 6).map((band, i) => (band.value + heatScale[i + 4].value) / 2);
export function heat(change?: number) {
  if (change === undefined || !Number.isFinite(change)) return missingHeat;
  const magnitude = Math.abs(change);
  if (change >= 0 && magnitude < nearZero) return heatScale[3];
  const step = magnitude < moderate ? 1 : magnitude < strong ? 2 : 3;
  return heatScale[3 + Math.sign(change) * step];
}
export type Tile = { x: number; y: number; w: number; h: number; entry: Entry };
// Prefix sums keep layout O(n log n). Each cut assigns the exact amount fraction.
export function tiles(entries: Entry[], width: number, height: number) {
  const prefix = [0], result: Tile[] = [];
  for (const entry of entries) prefix.push(prefix[prefix.length - 1] + (entry.amount ?? 0));
  function divide(start: number, end: number, x: number, y: number, w: number, h: number) {
    if (end - start === 1) { result.push({ x, y, w, h, entry: entries[start] }); return; }
    const total = prefix[end] - prefix[start], mid = prefix[start] + total / 2;
    let lo = start + 1, hi = end - 1;
    while (lo < hi) { const k = (lo + hi) >>> 1; if (prefix[k] < mid) lo = k + 1; else hi = k; }
    if (!(total > 0)) return; // Below floating-point resolution in the displayed total.
    const cut = lo > start + 1 && Math.abs(prefix[lo - 1] - mid) < Math.abs(prefix[lo] - mid) ? lo - 1 : lo;
    const fraction = (prefix[cut] - prefix[start]) / total;
    if (w >= h) { divide(start, cut, x, y, w * fraction, h); divide(cut, end, x + w * fraction, y, w * (1 - fraction), h); }
    else { divide(start, cut, x, y, w, h * fraction); divide(cut, end, x, y + h * fraction, w, h * (1 - fraction)); }
  }
  if (entries.length && width > 0 && height > 0) divide(0, entries.length, 0, 0, width, height);
  return result;
}
