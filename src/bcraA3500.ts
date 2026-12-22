export const bcraOrigin = "https://api.bcra.gob.ar/*";
export const officialDollarApi = "https://api.bcra.gob.ar/estadisticas/v4.0/monetarias/5";
export const cerApi = "https://api.bcra.gob.ar/estadisticas/v4.0/monetarias/30";
export const cerCache = "BondCurve:CER:Cache";
export const officialDollarCache = "Ratios:A3500:Cache";
export const officialDollarEnabled = "Ratios:A3500:Enabled";
export const officialDollarImport = "Ratios:OfficialDollar:";
export const dayMs = 86_400_000;
export const maxBcraDays = 367;
export type OfficialDollar = Readonly<Partial<Record<string, number>>>;
export type A3500Cache = { rates?: OfficialDollar; checked?: Partial<Record<string, number>> };
export type A3500Request = { type: "a3500:sync"; dates: string[]; retry?: boolean } | { type: "a3500:options" };
export type A3500Status = "ready" | "permission" | "unavailable";
export type CerRequest = { type: "cer:sync"; date: string; retry?: boolean };
export type CerReading = number | "permission" | "missing" | "unavailable";
export type CerHistoryRequest = { type: "cer:history"; dates: string[]; retry?: boolean };
export type CerHistoryReading = { rates: OfficialDollar; issue?: Exclude<CerReading, number> };

export const isoDay = (day: number) => new Date(day).toISOString().slice(0, 10);
export const validDay = (date: unknown): date is string => {
  if (typeof date !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(date)) return false;
  const day = Date.parse(date);
  return Number.isFinite(day) && isoDay(day) === date;
};
export const validRate = (date: unknown, value: unknown): value is number =>
  validDay(date) && typeof value === "number" && Number.isFinite(value) && value > 0;

export function decodeOfficialDollar(payload: unknown, limit: number): Record<string, number> {
  return decodeBcraRates(payload, limit, 5, "A 3500");
}

export function decodeBcraRates(payload: unknown, limit: number, id: number, label: string): Record<string, number> {
  const response = payload as { status?: unknown; results?: unknown; metadata?: { resultset?: { count?: unknown } } } | null;
  const series = Array.isArray(response?.results) && response.results.length === 1 ? response.results[0] : undefined;
  const rows = series?.detalle;
  if (response?.status !== 200 || series?.idVariable !== id || !Array.isArray(rows) || rows.length > limit ||
    !rows.every(row => validRate(row?.fecha, row?.valor)) || new Set(rows.map(row => row.fecha)).size !== rows.length) {
    throw Error(`Respuesta inválida de ${label}.`);
  }
  const count = response.metadata?.resultset?.count;
  if (count !== undefined && count !== rows.length) throw Error(`Respuesta incompleta de ${label}.`);
  return Object.fromEntries(rows.map(row => [row.fecha, row.valor]));
}
