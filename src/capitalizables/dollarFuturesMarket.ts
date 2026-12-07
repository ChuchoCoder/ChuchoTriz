import { MarketReader } from "../optionsSimulator/market";
import { dayMilliseconds, validDate } from "./calendar";
import type { DollarFuturesHistory } from "./dollarFutures";
import { positive } from "./model";

interface FuturesHistoryRequest {
  from: number;
  to: number;
  refresh: boolean;
}

const isRecord = (value: unknown): value is Record<string, unknown> =>
  value !== null && typeof value === "object" && !Array.isArray(value);
const isDay = (value: unknown): value is number =>
  typeof value === "number" && Number.isSafeInteger(value) && value % dayMilliseconds === 0;

function isCloseSeries(series: unknown, { from, to }: FuturesHistoryRequest) {
  if (!Array.isArray(series)) return false;
  for (const point of series as unknown[]) {
    if (!isRecord(point) || !isDay(point.day) || point.day < from || point.day > to || !positive(point.value)) return false;
  }
  return true;
}

function isHistory(value: unknown, request: FuturesHistoryRequest): value is DollarFuturesHistory {
  if (!isRecord(value) || !Array.isArray(value.contracts) || !isCloseSeries(value.spot, request)) return false;
  for (const contract of value.contracts as unknown[]) {
    if (!isRecord(contract) || typeof contract.ticker !== "string" || !/^DLR\/[A-Z]{3}\d{2}$/.test(contract.ticker) ||
      !validDate(contract.maturity) || (contract.issue !== undefined && typeof contract.issue !== "string") ||
      !isCloseSeries(contract.points, request)) return false;
  }
  return true;
}

export function openDollarFuturesHistoryReader() {
  const reader = new MarketReader("ratio-operations-reader.js");
  return {
    async read({ from, to, refresh }: FuturesHistoryRequest, signal: AbortSignal): Promise<DollarFuturesHistory> {
      if (!isDay(from) || !isDay(to) || from > to) throw Error("Período de futuros inválido.");
      const request = { from, to, refresh };
      const result = await reader.call<unknown>("dollarFuturesHistory", request, { signal, canDispatch: () => !document.hidden });
      if (!isHistory(result, request)) throw Error("Matriz devolvió un histórico de futuros inválido.");
      return result;
    },
    dispose: () => reader.dispose(),
  };
}
