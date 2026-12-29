import { themes } from './themes.mjs';

const smoke = ['opening', 'presets', 'autocomplete', 'mini-layout', 'quotes', 'columns', 'tooltip',
  'preload', 'position', 'operations', 'analysis'];
const regression = ['oracle', 'editing', 'accounting', 'scope', 'roll', 'limits', 'reader-errors', 'layout', 'option-bases'];
const extra = [
  { group: 'theme-controls', file: 'qa/browser-theme-cases.js', fixture: 'preview' },
  { group: 'panel-layout', file: 'qa/browser-theme-cases.js', fixture: 'preview' },
  { group: 'a3500-options', file: 'qa/browser-theme-cases.js', fixture: 'preview' },
  { group: 'ticket-position', file: 'qa/browser-theme-cases.js', fixture: 'preview' },
  { group: 'theme-widgets', file: 'qa/browser-theme-cases.js', fixture: 'ratios' },
];
const dedicated = [
  { group: 'heatmap', file: 'validate-heatmap.playwright.js', fixture: 'preview' },
  { group: 'capitalizables', file: 'validate-capitalizables.playwright.js', fixture: 'preview' },
  { group: 'options-grid', file: 'validate-options-grid.playwright.js', fixture: 'preview' },
  { group: 'intraday-pnl', file: 'validate-intraday-pnl.playwright.js', fixture: 'preview' },
  { group: 'ratio-operations', file: 'validate-ratio-operations.playwright.js', fixture: 'preview' },
  { group: 'ratio-groups', file: 'validate-ratio-groups.playwright.js', fixture: 'ratios', peer: true },
  { group: 'ratio-loan', file: 'validate-ratio-loan.playwright.js', fixture: 'ratios' },
  { group: 'ratio-register', file: 'validate-ratio-register.playwright.js', fixture: 'preview', peer: true },
  { group: 'ratios-widget', file: 'validate-ratios-widget.playwright.js', fixture: 'ratios', mcpTimeoutMs: 300000 },
  { group: 'ratio-quantity', file: 'validate-ratio-quantity.playwright.js', fixture: 'ratios', peer: true },
  { group: 'ratio-history', file: 'validate-ratio-history.playwright.js', fixture: 'ratios' },
  { group: 'ratio-a3500', file: 'validate-ratio-a3500.playwright.js', fixture: 'ratios' },
  { group: 'ratio-chart', file: 'validate-ratio-chart.playwright.js', fixture: 'ratios' },
  { group: 'ratio-futures', file: 'validate-ratio-futures.playwright.js', fixture: 'ratios' },
  { group: 'intraday', file: 'validate-intraday.playwright.js', fixture: 'ratios' },
  { group: 'monitor-startup', file: 'validate-monitor-startup.playwright.js', fixture: 'ratios' },
  { group: 'monitor-visibility', file: 'validate-monitor-visibility.playwright.js', fixture: 'ratios', focusEmulation: false },
];
const baseline = { group: 'baseline', file: 'validate-options-simulator.playwright.js', fixture: 'preview', expectedChecks: 34 };

export function testPlan(mode, selected, selectedTheme) {
  if (mode !== 'smoke' && mode !== 'regression') throw Error(`Unknown browser QA mode ${mode}`);
  if (selectedTheme !== undefined && !themes.includes(selectedTheme)) throw Error(`Unknown theme: ${selectedTheme}`);
  const builtIn = [...smoke, ...(mode === 'regression' ? regression : [])]
    .map(group => ({ group, file: 'qa/browser-cases.js', fixture: 'preview' }));
  // Only the grouped suites take a group name. Standalone validators own their optional arguments.
  const common = [
    ...[...builtIn, ...extra].map(suite => ({ ...suite, groupArgument: suite.group })),
    { group: 'login-deep-links', file: 'qa/login-deep-links.playwright.js', fixture: 'preview' },
    { group: 'tool-loading', file: 'qa/tool-loading.playwright.js', fixture: 'preview' },
    { group: 'bonos-cer', file: 'validate-cer-curve.playwright.js', fixture: 'preview', peer: true },
    { group: 'inflacion-implicita', file: 'validate-inflation.playwright.js', fixture: 'preview' },
    { group: 'widget-startup', file: 'qa/widget-startup.playwright.js', fixture: 'ratios' },
    { group: 'intraday-quotes', file: 'qa/intraday-quotes.playwright.js', fixture: 'ratios' },
    { group: 'ratio-deviation', file: 'validate-ratio-deviation.playwright.js', fixture: 'ratios' },
  ];
  const suites = selected === 'usage-consent' ? [{ group: 'usage-consent', file: 'qa/usage-consent.playwright.js', fixture: 'preview' }]
    : mode === 'smoke' ? common : [baseline, ...common, ...dedicated];
  if (selected && !suites.some(suite => suite.group === selected)) throw Error(`Unknown group: ${selected}`);
  return (selectedTheme ? [selectedTheme] : themes).flatMap(theme => suites.filter(suite => !selected || suite.group === selected)
    .map(suite => ({ ...suite, theme, id: `${theme}/${suite.group}` })));
}
