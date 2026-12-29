import type { IntradayInstrument } from "./intradayTradePnl";

export type Right = { basis: "amount" | "usdPerContract"; rate: number; vat?: number; factor?: number; pesified?: boolean };
export type MarketCharges = { rights: number; vat?: number; commission: number; rightsArs?: number };

const a3Future = /^([A-Z0-9.]+)\/(?:ENE|FEB|MAR|ABR|MAY|JUN|JUL|AGO|SEP|OCT|NOV|DIC)\d{2}$/;
const agroUsd = new Set(["SOJ.ROS", "MAI.ROS", "TRI.ROS", "TRI.BA", "GIR.ROS", "CEB.ROS", "SOR.ROS"]);
const agroArs = new Set(["SOJ.ROS.P", "MAI.ROS.P", "TRI.ROS.P"]);
const mini = new Set(["SOJ.MIN", "MAI.MIN", "TRI.MIN"]);
const chicago = new Set(["SOY.CME", "CRN.CME"]);
const livestock = new Set(["NOV.P", "NOV.D", "TER.P", "TER.D"]);
const financial = new Set(["ORO", "WTI", "RFX20", "BTC", "CER", "GGAL", "PAMP", "TXAR", "YPFD"]);
const equityCfi = /^(ES|EM)[A-Z]{4}$/;

// BYMA, cuadro del 01/12/2026. Tarifas base por lado, antes de bonificaciones.
export const equityOptionRight = { basis: "amount", rate: .002, vat: .21 } as const;
export const bondOptionRight = { basis: "amount", rate: .0006, vat: 0 } as const;
export function optionRight(underlyingCfi?: string) {
  if (equityCfi.test(underlyingCfi ?? "")) return equityOptionRight;
  if (underlyingCfi === "DBXXXX" || underlyingCfi === "DYXTXR") return bondOptionRight;
}

export function rightsPercent(right: Right) {
  return Number((right.rate * (1 + (right.vat ?? 0)) * 100).toFixed(10));
}
export function optionPercent(commission: number, right: Right = equityOptionRight) {
  return Number((rightsPercent(right) + commission).toFixed(12));
}

/** Standard electronic trading rates per side, before discounts. */
export function marketRight(instrument: IntradayInstrument): Right | undefined {
  const { market, cfi, currency, label, underlyingCfi } = instrument;
  if (market === "bm") {
    if (/^O[CP][A-Z]{4}$/.test(cfi ?? "")) return optionRight(underlyingCfi);
    if (equityCfi.test(cfi ?? "")) return { basis: "amount", rate: .0005, vat: .21 };
    if (cfi === "DBXXXX" || cfi === "DBXXFR") return { basis: "amount", rate: .0001, vat: 0 };
    if (cfi === "DYXTXR") return { basis: "amount", rate: .00001, vat: 0 };
  }
  if (market !== "rx" || !/^F[A-Z]{5}$/.test(cfi ?? "")) return;
  const product = a3Future.exec(label)?.[1];
  if (!product) return;
  if (product === "DLR" && currency === "ARS") return { basis: "usdPerContract", rate: .20, factor: 1000 };
  if (product === "CNH" && currency === "ARS") return { basis: "usdPerContract", rate: .20, factor: 5000 };
  if (["USD", "ARS"].includes(currency ?? "")) {
    if (currency === "ARS" && agroArs.has(product)) return { basis: "amount", rate: .0005, factor: 30 };
    if (currency === "USD" && agroUsd.has(product)) return { basis: "amount", rate: .0005, factor: 100, pesified: true };
    if (currency === "USD" && mini.has(product)) return { basis: "amount", rate: .00024, factor: 10, pesified: true };
    if (currency === "USD" && chicago.has(product)) return { basis: "amount", rate: .00024, factor: 5, pesified: true };
    if (livestock.has(product)) return { basis: "amount", rate: .00024, pesified: currency === "USD" };
    if (financial.has(product)) return { basis: "amount", rate: .00024 };
    if (underlyingCfi === "DBXXXX") return { basis: "amount", rate: .00024 };
    if (underlyingCfi === "DYXTXR") return { basis: "amount", rate: .00001 };
  }
}

export function intradayAmountFactor(instrument: IntradayInstrument) {
  return marketRight(instrument)?.factor ?? instrument.factor;
}

export function usesA3500(instrument: IntradayInstrument) {
  const right = marketRight(instrument);
  return right?.basis === "usdPerContract" || !!right?.pesified;
}

export function calculateMarketCharges(right: Right, quantity: number, amount: number, commissionRate: number, a3500?: number): MarketCharges {
  const rights = right.rate * (right.basis === "usdPerContract" ? quantity * a3500! : amount);
  return { rights, vat: right.vat === undefined ? undefined : rights * right.vat, commission: amount * commissionRate,
    rightsArs: right.pesified && a3500 !== undefined ? rights * a3500 : undefined };
}

export function totalMarketCharges(charges: MarketCharges) {
  return charges.rights + (charges.vat ?? 0) + charges.commission;
}
