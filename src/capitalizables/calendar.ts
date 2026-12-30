export const dayMilliseconds = 86_400_000;

const marketDate = new Intl.DateTimeFormat("en-CA", {
  timeZone: "America/Argentina/Buenos_Aires", year: "numeric", month: "2-digit", day: "2-digit",
});
export const calendarStart = "2026-01-01";
// The New Year closure includes January 1 and the following weekend.
export const calendarEnd = "2027-01-03";
export const averageDays = 14;
export type ComparisonMode = "session" | "average";
export interface HistoricalSession { day: number; settlement?: string }
// BYMA calendario bursátil 2026. Las jornadas de la segunda lista sí tienen rueda.
const closed = new Set([
  "2026-01-01", "2026-02-16", "2026-02-17", "2026-03-24", "2026-04-02", "2026-04-03",
  "2026-05-01", "2026-05-25", "2026-06-15", "2026-07-09", "2026-08-17", "2026-10-12",
  "2026-11-09", "2026-11-10", "2026-11-23", "2026-12-08", "2026-12-25", "2026-12-31",
  "2027-01-01",
]);
const withoutSettlement = new Set(["2026-03-23", "2026-07-10", "2026-11-06", "2026-12-07", "2026-12-24"]);
// Ley 27.399 art. 1 and known closures for the affected CER services.
const fixedPaymentHolidays = new Set(["01-01", "03-24", "04-02", "05-01", "05-25", "06-20", "07-09", "12-08", "12-25"]);
const cerPaymentClosures = new Set(["2026-11-09", "2026-11-10", "2026-12-31"]);

export function marketDay(at: number) {
  return marketDate.format(at);
}

export function validDate(date: unknown): date is string {
  if (typeof date !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(date)) return false;
  const time = Date.parse(date);
  return Number.isFinite(time) && new Date(time).toISOString().slice(0, 10) === date;
}

function covered(date: string) {
  return validDate(date) && date >= calendarStart && date <= calendarEnd;
}

function shift(date: string, days: number) {
  return new Date(Date.parse(date) + days * dayMilliseconds).toISOString().slice(0, 10);
}

export function projectCerPaymentDate(scheduled: string) {
  let date = scheduled;
  while (new Date(date).getUTCDay() % 6 === 0 || fixedPaymentHolidays.has(date.slice(5)) || cerPaymentClosures.has(date)) {
    date = shift(date, 1);
  }
  return date;
}

export function tradingDay(date: string) {
  if (!covered(date) || closed.has(date)) return false;
  const weekday = new Date(date).getUTCDay();
  return weekday > 0 && weekday < 6;
}

export function possibleSettlementDay(date: string) {
  if (covered(date)) return tradingDay(date) && !withoutSettlement.has(date);
  // Outside calendar coverage the effective date must be confirmed manually.
  const weekday = new Date(date).getUTCDay();
  return validDate(date) && weekday > 0 && weekday < 6 && !closed.has(date);
}

export function previousSession(date: string): string | undefined {
  if (!covered(date)) return;
  for (let day = shift(date, -1); covered(day); day = shift(day, -1)) {
    if (tradingDay(day)) return day;
  }
}

export function currentSession(today: string) {
  return tradingDay(today) ? today : previousSession(today);
}

export function curveSession(today: string) {
  const session = currentSession(today);
  if (session) return session;
  const weekday = new Date(today).getUTCDay();
  return weekday % 6 === 0 ? shift(today, weekday === 0 ? -2 : -1) : today;
}

function previousSettledSession(cutoff: string) {
  if (!validDate(cutoff) || cutoff <= calendarStart) return;
  const last = cutoff > calendarEnd ? calendarEnd : shift(cutoff, -1);
  for (let day = last; covered(day); day = shift(day, -1)) {
    if (settlementDate(day)) return day;
  }
}

export function comparisonDates(today: string, mode: ComparisonMode, requestedDay?: string,
  { requireSettlement = false, limitDefaultAverage = false } = {}) {
  const session = currentSession(today);
  const cutoff = mode === "average" ? today : session ?? today;
  const lastSession = requireSettlement ? previousSettledSession(cutoff) : previousSession(cutoff);
  const rolling = limitDefaultAverage && today > calendarEnd;
  const firstDay = lastSession && (rolling ? shift(today, -averageDays) : shift(lastSession, 1 - averageDays));
  const defaultStart = firstDay && lastSession && firstDay <= lastSession ? firstDay : undefined;
  const comparison = requestedDay ?? (mode === "average"
    ? defaultStart && (defaultStart < calendarStart ? calendarStart : defaultStart)
    : lastSession);
  const end = mode === "average" ? lastSession : comparison;
  const period = comparison && end && end < cutoff && (!requireSettlement || lastSession && end <= lastSession)
    ? comparisonWindow(comparison, end) : undefined;
  const latest = shift(cutoff, -1);
  const comparisonLimit = requireSettlement || mode === "average" ? lastSession : latest < calendarEnd ? latest : calendarEnd;
  return { session, comparison, period, comparisonLimit };
}

export function comparisonWindow(from: string, end: string) {
  if (!covered(from) || !covered(end) || end < from) return;
  const sessions: HistoricalSession[] = [];
  for (let date = from; date <= end; date = shift(date, 1)) {
    if (tradingDay(date)) sessions.push({ day: Date.parse(date), settlement: settlementDate(date) });
  }
  if (sessions.some(session => session.settlement)) return { from, end, sessions, days: (Date.parse(end) - Date.parse(from)) / dayMilliseconds + 1 };
}

export function settlementDate(date: string): string | undefined {
  if (!tradingDay(date)) return;
  for (let day = shift(date, 1); covered(day); day = shift(day, 1)) {
    if (possibleSettlementDay(day)) return day;
  }
  // BYMA's year-end schedule and T+1 put the last 2026 session on the first settlement day of 2027.
  if (date === "2026-12-30") return "2027-01-04";
}
