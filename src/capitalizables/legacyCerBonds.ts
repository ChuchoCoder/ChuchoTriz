import type { CerBond } from "./cerBonds";

const source2005 = "https://www.sec.gov/Archives/edgar/data/914021/000095012305000302/y04567e424b5.htm";
const source2010 = "https://www.argentina.gob.ar/sites/default/files/procedimiento_de_canje_para_argentina_30042010.pdf#page=83";
const baseDate = "2003-12-16";
const baseCer = 1.45506393984;

function semiannualDates(from: number, through: number, months: readonly [string, string]) {
  return Array.from({ length: through - from + 1 }, (_, index) => from + index)
    .flatMap(year => months.map(month => `${year}-${month}`));
}

function effectiveDate(scheduledDate: string) {
  // Caja de Valores no opera el 31/12/2026. El servicio se publica para el 04/01.
  if (scheduledDate === "2026-12-31") return "2027-01-04";
  const payment = new Date(scheduledDate);
  while (payment.getUTCDay() % 6 === 0 || (payment.getUTCMonth() === 0 && payment.getUTCDate() === 1)) {
    payment.setUTCDate(payment.getUTCDate() + 1);
  }
  return payment.toISOString().slice(0, 10);
}

function exchangeBond(ticker: string, source: string, dates: string[], firstAmortization: string, capital: number,
  annualRate: (date: string) => number): CerBond {
  // The first date starts the first accrual period. Only subsequent dates are payments.
  const payments = dates.slice(1);
  const firstAmortizing = payments.indexOf(firstAmortization);
  const installment = capital / 20;
  const flows = payments.map((scheduledDate, index) => {
    const previousAmortizations = Math.max(0, index - firstAmortizing);
    const residual = capital - installment * previousAmortizations;
    const accrualStart = dates[index];
    // The final Par coupon is a quarter, from September 30 to December 31.
    const fraction = scheduledDate === "2038-12-31" && accrualStart === "2038-09-30" ? 1 / 4 : 1 / 2;
    return {
      date: effectiveDate(scheduledDate), scheduledDate, accrualStart,
      interest: residual * annualRate(scheduledDate) * fraction,
      principal: index >= firstAmortizing ? installment : 0,
    };
  });
  return { ticker, group: "exchange", maturity: dates[dates.length - 1], baseDate, baseCer, source, flows };
}

const discountDates = ["2023-12-31", ...semiannualDates(2024, 2033, ["06-30", "12-31"])];
const parDates = [...semiannualDates(2025, 2038, ["03-31", "09-30"]), "2038-12-31"];
const quasiParDates = semiannualDates(2025, 2045, ["06-30", "12-31"]);
const discountCapital = 100 * (1 + 0.0304 / 2) ** 10 * (1 + 0.0177 / 2) ** 10;
const quasiParCapital = 100 * (1 + 0.0331 / 2) ** 20;
const parRate = (date: string) => date <= "2029-03-31" ? 0.0177 : 0.0248;

export const legacyCerBonds: readonly CerBond[] = [
  exchangeBond("DICP", source2005, discountDates, "2024-06-30", discountCapital, () => 0.0583),
  exchangeBond("DIP0", source2010, discountDates, "2024-06-30", discountCapital, () => 0.0583),
  exchangeBond("PARP", source2005, parDates, "2029-09-30", 100, parRate),
  exchangeBond("PAP0", source2010, parDates, "2029-09-30", 100, parRate),
  exchangeBond("CUAP", source2005, quasiParDates, "2036-06-30", quasiParCapital, () => 0.0331),
];
