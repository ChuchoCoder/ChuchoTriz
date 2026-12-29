export const usageMessage = "chuchotriz:usage";
export const usageConsentKey = "ChuchoTrizUsageConsentV1";
export const maxUsageBatch = 25;

const usageEvents = [
  "ratios_open", "ratios_history_open", "ratios_intraday_open",
  "simulator_open", "simulator_chain_used", "simulator_operations_open",
  "pnl_open", "pnl_report_error", "pnl_report_under_1s", "pnl_report_1_to_3s", "pnl_report_over_3s",
] as const;

export type UsageEvent = typeof usageEvents[number];
export type RecordUsage = (event: UsageEvent) => void;

export function isUsageEvent(event: unknown): event is UsageEvent {
  return typeof event === "string" && (usageEvents as readonly string[]).includes(event);
}
