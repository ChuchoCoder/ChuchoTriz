// Paths are native Matriz panels. Their own mounted views manage market subscriptions.
export const panels = [
  ["BYMA", "/byma/lider", "Acciones · Líder"], ["BYMA", "/byma/general", "Acciones · General"],
  ["BYMA", "/byma/bonos", "Bonos"], ["BYMA", "/byma/letras", "Letras"],
  ["BYMA", "/byma/ons", "Obligaciones negociables"], ["BYMA", "/byma/opciones", "Opciones sobre títulos"],
  ["BYMA", "/byma/etf", "ETF"], ["BYMA", "/byma/cedears", "CEDEAR"], ["BYMA", "/byma/cauciones", "Cauciones"],
  ["A3", "/a3_fyo/futuros_financieros", "Futuros financieros"], ["A3", "/a3_fyo/opciones_financieras", "Opciones financieras"],
  ["A3", "/a3_fyo/futuros_agropecuarios", "Futuros agro"], ["A3", "/a3_fyo/opciones_agropecuarias", "Opciones agro"],
  ["FCI", "/fci", "Fondos comunes de inversión"],
] as const;
export function marketPanel(path: string) {
  return panels.find(([, route]) => route === path);
}
