import { MarketReader } from "../optionsSimulator/market";
import { dayMilliseconds, validDate } from "./calendar";
import { futuresLookback, type DollarFuturesHistory } from "./dollarFutures";
import { positive } from "./model";

interface FuturesHistoryRequest {
  from: number;
  to: number;
  refresh: boolean;
}

const monthCodes = ["ENE", "FEB", "MAR", "ABR", "MAY", "JUN", "JUL", "AGO", "SEP", "OCT", "NOV", "DIC"];
const isRecord = (value: unknown): value is Record<string, unknown> =>
  value !== null && typeof value === "object" && !Array.isArray(value);
const isDay = (value: unknown): value is number =>
  typeof value === "number" && Number.isSafeInteger(value) && value % dayMilliseconds === 0;

function isCloseSeries(series: unknown, { from, to }: FuturesHistoryRequest) {
  if (!Array.isArray(series)) return false;
  const days = new Set<number>();
  for (const point of series as unknown[]) {
    if (!isRecord(point) || !isDay(point.day) || days.has(point.day) ||
      point.day < from || point.day > to || !positive(point.value)) return false;
    days.add(point.day);
  }
  return true;
}

function matchesMaturity(ticker: string, maturity: unknown, to: number) {
  if (!validDate(maturity) || Date.parse(maturity) <= to) return false;
  const month = monthCodes[Number(maturity.slice(5, 7)) - 1];
  return ticker === `DLR/${month}${maturity.slice(2, 4)}`;
}

function isHistory(value: unknown, request: FuturesHistoryRequest): value is DollarFuturesHistory {
  if (!isRecord(value) || !Array.isArray(value.contracts) || value.contracts.length > 24 || !isCloseSeries(value.spot, request)) return false;
  const tickers = new Set<string>();
  for (const contract of value.contracts as unknown[]) {
    if (!isRecord(contract) || typeof contract.ticker !== "string" || tickers.has(contract.ticker) ||
      !matchesMaturity(contract.ticker, contract.maturity, request.to) ||
      (contract.issue !== undefined && typeof contract.issue !== "string") ||
      !isCloseSeries(contract.points, request)) return false;
    tickers.add(contract.ticker);
  }
  return true;
}

export function openDollarFuturesHistoryReader() {
  const reader = new MarketReader("ratio-operations-reader.js");
  return {
    async read({ from, to, refresh }: FuturesHistoryRequest, signal: AbortSignal): Promise<DollarFuturesHistory> {
      if (!isDay(from) || !isDay(to) || from > to || to - from >= futuresLookback * dayMilliseconds) {
        throw Error("Período de futuros inválido.");
      }
      const request = { from, to, refresh };
      const result = await reader.call<unknown>("dollarFuturesHistory", request, { signal, canDispatch: () => !document.hidden });
      if (!isHistory(result, request)) throw Error("Matriz devolvió un histórico de futuros inválido.");
      return result;
    },
    dispose: () => reader.dispose(),
  };
}
