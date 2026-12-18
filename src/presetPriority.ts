/** Compare fallback precedence for books that have the same ticker keys. */
export function samePresetPriority(a: Readonly<Record<string, unknown>>, b: Readonly<Record<string, unknown>>) {
  const original = Object.keys(a), next = Object.keys(b);
  if (original.every((ticker, index) => next[index] === ticker)) return true;
  const firstMatches = (tickers: string[]) => {
    const matches = new Map<string, string>();
    for (const ticker of tickers) {
      for (let length = 1; length < ticker.length; length++) {
        const prefix = ticker.slice(0, length);
        if (Object.hasOwn(a, prefix)) break;
        if (!matches.has(prefix)) matches.set(prefix, ticker);
      }
    }
    return matches;
  };
  const nextMatches = firstMatches(next);
  return [...firstMatches(original)].every(([prefix, ticker]) => nextMatches.get(prefix) === ticker);
}
