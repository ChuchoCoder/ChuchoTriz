import { validPriceFactor, type RatioInstrument } from "./model";

export const maxRatioQuantity = 1e12;
export const validRatioQuantity = (n: unknown): n is number =>
  typeof n === "number" && Number.isSafeInteger(n) && n > 0 && n <= maxRatioQuantity;
export const sameCurrency = (a: RatioInstrument, b: RatioInstrument) => !!a.currency && a.currency === b.currency;

export function counterpart(qa: number, pa: number, pb: number, fa: number, fb: number, step: number, a: RatioInstrument, b: RatioInstrument): number {
  if (!sameCurrency(a, b)) return validRatioQuantity(qa) ? qa : NaN;
  if (![qa, pa, pb, fa, fb, step].every(validPriceFactor)) return NaN;
  const result = Math.round(qa * pa * fa / (pb * fb * step)) * step;
  return validRatioQuantity(result) ? result : NaN;
}
