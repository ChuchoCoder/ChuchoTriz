// Dedicated market-data reader. Only the option chain and ARS repo references are exposed.
// It has no account, balance, position, order or execution API.
(() => {
  const channel = document.currentScript?.dataset.channel;
  if (!channel) return;
  if (window.__chuchotrizOptionsMarketReader) { window.__chuchotrizOptionsMarketReader.attach(channel); return; }
  const channels = new Set([channel]), subscribed = new Set(), topSubscribed = new Set(), caucionSubscribed = new Set();
  const latestCaucionTrade = new Map();
  let previousContext, revision = 0, signature, catalogRevision = 0, active;
  const depthQuotes = { observed: new Map(), retained: new Map() };
  const topQuotes = { observed: new Map(), retained: new Map() };
  const finite = value => typeof value === "number" && Number.isFinite(value) ? value : undefined;
  function computedNumber(source, field) {
    try { return finite(source?.[field]); } catch { /* Native computed value unavailable. */ }
  }
  const positive = value => finite(value) !== undefined && value > 0;
  const marketVersion = () => document.body?.innerText.match(/Versi[oó]n:\s*(\S+)/)?.[1] || "";
  function context(requireConnection = true) {
    const ms = window.mainStore;
    if (!ms?.securityStore || typeof ms.securityStore.getSecurity !== "function" ||
      requireConnection && typeof ms.dmaWebSocket?.addSubscription !== "function")
      throw Error("El catálogo de Matriz todavía no está disponible.");
    const next = [ms, ms.securityStore, ms.profileStore?.activeAccount, ms.dmaWebSocket, ms.dmaWebSocket?.socket, ms.webSocketConnectionStatus];
    if (!previousContext || next.some((value, i) => value !== previousContext[i])) {
      const newAccount = !previousContext || next.slice(0, 3).some((value, i) => value !== previousContext[i]);
      for (const quotes of [depthQuotes, topQuotes]) {
        if (newAccount) {
          quotes.observed.clear();
          quotes.retained.clear();
        } else {
          // Refresh the baseline for observed instruments and keep the ones that were skipped.
          for (const [id, baseline] of quotes.observed) quotes.retained.set(id, baseline);
          quotes.observed.clear();
        }
      }
      previousContext = next; revision++; subscribed.clear(); topSubscribed.clear(); caucionSubscribed.clear(); latestCaucionTrade.clear();
    }
    if (requireConnection && !ms.webSocketConnectionStatus) throw Error("Market data desconectado. Esperando reconexión de Matriz.");
    return { ms, revision };
  }
  function sources(ms) {
    const ss = ms.securityStore;
    const options = ss.options, underlyings = ss.underlyingsForMatrix;
    if (!Array.isArray(options) || !Array.isArray(underlyings) || options.length > 10000 || underlyings.length > 2000)
      throw Error("Catálogo de opciones de Matriz no disponible o fuera del límite de lectura.");
    return { options, underlyings };
  }
  function catalogOf(source) {
    const underlyings = source.underlyings.filter(s => s && typeof s.id === "string" && typeof s.symbolStr === "string")
      .map(s => ({ id: s.id, symbol: s.symbolStr, currency: s.currency,
        ...(s.marketId === "bm" && typeof s.cfiCode === "string" && { cfi: s.cfiCode }),
        ...(s.currency === "ARS" && s.marketId === "bm" && /^ES/.test(s.cfiCode) && s.settlementType === "2" && { basisHistoryEligible: true }) }));
    const byId = new Map(source.underlyings.map(s => [s?.id, s])), seen = new Set(), contracts = [];
    for (const sec of source.options) {
      if (!sec) continue;
      const { id, symbolStr: symbol, underlying: underlyingId, cfiCode, currency, settlementType: settlement } = sec;
      const ref = sec.refData || {}, underlying = byId.get(underlyingId);
      const kind = typeof cfiCode === "string" ? cfiCode.startsWith("OC") ? "call" : cfiCode.startsWith("OP") ? "put" : undefined : undefined;
      if (typeof id !== "string" || seen.has(id) || typeof symbol !== "string" || !underlying || !kind || !positive(ref.strikePrice) ||
        !/^\d{8}$/.test(ref.maturityDateStr) || !["ARS", "USD"].includes(currency) || typeof settlement !== "string") continue;
      const localEquity = sec.marketId === "bm" && /^O[CP]ASPS$/.test(cfiCode) && currency === "ARS" && underlying.currency === "ARS" && /^ES/.test(underlying.cfiCode);
      const strikeCurrency = typeof ref.strikeCurrency === "string" ? ref.strikeCurrency : ref.strikeCurrency == null && localEquity ? "ARS" : undefined;
      const factor = [ref.totalAmountFactor, ref.contractMultiplier, ref.roundLot].every(positive)
        ? ref.totalAmountFactor * ref.contractMultiplier * ref.roundLot : undefined;
      const nominalsPerContract = localEquity && positive(ref.contractMultiplier) && positive(ref.roundLot)
        ? ref.contractMultiplier * ref.roundLot : undefined;
      contracts.push({ id, symbol, underlyingId, kind, strike: ref.strikePrice, expiration: ref.maturityDateStr, currency, strikeCurrency, settlement, factor, nominalsPerContract });
      seen.add(id);
    }
    const next = JSON.stringify([underlyings, contracts]);
    if (next !== signature) { signature = next; catalogRevision++; }
    return { underlyings, contracts, catalogRevision, excluded: source.options.length - contracts.length };
  }
  function nativeTopOf(md) {
    // Matriz exposes the best punta and its quantity in md. Book1 is depth.
    const best = (side, size) => positive(md[side]) && positive(md[size])
      ? { price: md[side], size: md[size] } : undefined;
    return { bestBid: best("bid", "bsz"), bestAsk: best("ask", "asz"), last: finite(md.lst),
      seq: finite(md.seq), lastTradeAt: tradeTimestamp(md.lstdStr) };
  }
  function snapshotOf(sec, md, top, includeNativeGreeks) {
    const book = sec.book || {};
    const level = (side, size, native) => {
      const price = finite(book[side + "Book1"]), quantity = finite(book[size + "Book1"]);
      if (positive(price) && positive(quantity)) return { price, size: quantity };
      if (!native) return undefined;
      // Keep the quote visible, but an incomplete book cannot confirm executable size.
      return { ...native,
        ...(price !== undefined || quantity !== undefined ? { depthUnverified: true } : {}) };
    };
    const impliedVolatility = computedNumber(sec, "impliedVolatility");
    let greeks, nativeGreeks;
    try { greeks = sec.greeks; } catch { /* Native computed values unavailable. */ }
    if (includeNativeGreeks && greeks) {
      const gamma = computedNumber(greeks, "ggg");
      const theta = computedNumber(greeks, "ggt");
      const vega = computedNumber(greeks, "ggv");
      if (gamma !== undefined || theta !== undefined || vega !== undefined) {
        nativeGreeks = { gamma, theta, vega };
      }
    }
    return { ...top, bid: level("bid", "bsz", top.bestBid), ask: level("ask", "asz", top.bestAsk),
      referencePrice: finite(md.refp), impliedVolatility, delta: computedNumber(greeks, "ggd"),
      ...(nativeGreeks && { nativeGreeks }),
      nominalVolume: finite(md.von), changePercent: finite(sec.change) };
  }
  function quoteAfterReconnect(id, quote, quotes) {
    const baseline = quotes.retained.get(id);
    if (!baseline) return quote;
    const observed = quotes.observed.get(id);
    const sequenceChanged = quote.seq !== undefined && quote.seq !== baseline.lastSeq;
    // The native cache may have advanced since our last poll. Only a reset
    // or a subsequent sequence change can establish the new watermark.
    if (sequenceChanged && (quote.seq < baseline.lastSeq || observed && quote.seq !== observed.lastSeq)) {
      quotes.retained.delete(id);
      return quote;
    }
    if (quotes === topQuotes) return {};
    const retained = baseline.quote;
    const sameLevel = side => quote[side]?.price === retained[side]?.price &&
      quote[side]?.size === retained[side]?.size && quote[side]?.depthUnverified === retained[side]?.depthUnverified;
    if (!sequenceChanged && sameLevel("bid") && sameLevel("ask") && quote.last === retained.last &&
        quote.referencePrice === retained.referencePrice && quote.lastTradeAt === retained.lastTradeAt) return {};
    // Legacy depth can update ahead of md after reconnect. Entre bases needs
    // the native top from the new sequence domain before estimating the spread.
    return { ...quote, bestBid: undefined, bestAsk: undefined, seq: undefined };
  }
  function observeQuote(id, quote, quotes) {
    // Depth can update without an md sequence. Keep the last numeric value for reset detection.
    const lastSeq = quote.seq ?? quotes.observed.get(id)?.lastSeq ?? quotes.retained.get(id)?.lastSeq;
    quotes.observed.set(id, { quote, lastSeq });
  }
  function tradeTimestamp(raw) {
    const timestamp = typeof raw === "string" && /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,3})?Z$/.test(raw) ? Date.parse(raw) : NaN;
    const canonical = typeof raw === "string" ? raw.replace(/(?:\.(\d{1,3}))?Z$/, (_, ms) => "." + (ms || "").padEnd(3, "0") + "Z") : "";
    return Number.isFinite(timestamp) && new Date(timestamp).toISOString() === canonical ? timestamp : undefined;
  }
  function referenceDay(raw) {
    if (typeof raw !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(raw)) return;
    const day = Date.parse(raw);
    if (Number.isFinite(day) && new Date(day).toISOString().slice(0, 10) === raw) return day;
  }
  function caucionTrades(ms) {
    const store = ms.securityStore;
    if (typeof store.findSecurityFromId !== "function") return [];
    const topics = [], trades = [];
    for (const days of [7, 6, 5, 4, 3]) {
      const id = `bm_MERV_PESOS_${days}D`;
      const sec = store.findSecurityFromId(id);
      if (sec?.id !== id || sec.marketId !== "bm" || sec.cfiCode !== "RPXXXX" || sec.currency !== "ARS" ||
        sec.symbolStr !== `PESOS - ${days}D`) continue;
      if (!caucionSubscribed.has(id)) topics.push(id);
      const tna = sec.md?.lst, tradedAt = tradeTimestamp(sec.md?.lstdStr);
      if (positive(tna) && tradedAt !== undefined && tradedAt <= Date.now() && tradedAt >= (latestCaucionTrade.get(id) ?? 0)) {
        latestCaucionTrade.set(id, tradedAt);
        trades.push({ currency: "ARS", days, tna, tradedAt });
      }
    }
    if (topics.length) {
      ms.dmaWebSocket.addSubscription("md", topics.map(id => "md." + id));
      topics.forEach(id => caucionSubscribed.add(id));
    }
    return trades;
  }
  function assertCurrent(operation) {
    if (document.hidden) throw Error("Lectura de mercado pausada mientras la pestaña esté oculta.");
    if (!channels.has(operation.channel) || active !== operation || Date.now() > operation.deadline) throw Error("Lectura retirada o fuera de tiempo.");
    if (context().revision !== operation.revision) throw Error("Cambió el contexto de mercado durante la lectura.");
  }
  async function snapshot(params, operation, ms) {
    const bestOnly = params.bestOnly === true, limit = bestOnly ? 13 : 160;
    const invalidSelection = "Selección de opciones inválida (hasta " + limit + " instrumentos por lectura).";
    if (!Array.isArray(params.ids) || !params.ids.length || params.ids.length > limit) throw Error(invalidSelection);
    const requested = new Set(params.ids);
    const source = sources(ms), catalog = catalogOf(source);
    const underlying = source.underlyings.find(u => u.id === params.underlyingId);
    const allowedIds = new Set(catalog.contracts.filter(c => c.underlyingId === params.underlyingId && requested.has(c.id)).map(c => c.id));
    const allowed = new Map();
    for (const sec of source.options) {
      const id = sec?.id;
      if (allowedIds.has(id)) allowed.set(id, sec);
    }
    if (underlying) allowed.set(underlying.id, underlying);
    if (!underlying || requested.size !== params.ids.length || params.ids.some(id => !allowed.has(id)))
      throw Error(invalidSelection);
    const marketIds = params.ids.filter(id => !subscribed.has(id) && !topSubscribed.has(id));
    const depthIds = bestOnly ? [] : params.ids.filter(id => !subscribed.has(id));
    if (bestOnly ? topSubscribed.size + marketIds.length > 256 : subscribed.size + depthIds.length > 256)
      throw Error("Límite de suscripciones de lectura alcanzado. Recargá Matriz para cambiar de mercado.");
    // Never unsubscribe shared Matriz topics. Native top uses a separate budget and no book topics.
    if (marketIds.length) {
      ms.dmaWebSocket.addSubscription("md", marketIds.map(id => "md." + id));
      if (bestOnly) marketIds.forEach(id => topSubscribed.add(id));
    }
    if (depthIds.length) {
      ms.dmaWebSocket.addSubscription("book", depthIds.map(id => "book." + id));
      depthIds.forEach(id => { subscribed.add(id); topSubscribed.delete(id); });
    }
    const instruments = {}, native = new Map();
    for (const id of params.ids) {
      assertCurrent(operation);
      const sec = await ms.securityStore.getSecurity(id);
      assertCurrent(operation);
      if (!sec || sec.id !== id) throw Error("Instrumento no disponible en Matriz.");
      const md = sec.md || {}, top = nativeTopOf(md);
      if (bestOnly && params.dailyStats === true) {
        top.nominalVolume = finite(md.von);
        top.low = finite(md.low);
        top.high = finite(md.hgh);
      }
      if (bestOnly && id === underlying.id) {
        top.referencePrice = finite(md.refp);
        top.referenceDay = referenceDay(md.refdStr);
      }
      native.set(id, top);
      if (!bestOnly) instruments[id] = snapshotOf(sec, md, top, id !== underlying.id && params.includeNativeGreeks === true);
    }
    const final = sources(ms), finalOptions = new Map();
    for (const sec of final.options) {
      const id = sec?.id;
      if (allowedIds.has(id) && !finalOptions.has(id)) finalOptions.set(id, sec);
    }
    const finalUnderlying = final.underlyings.find(u => u.id === underlying.id);
    if (catalogOf(final).catalogRevision !== catalog.catalogRevision || params.ids.some(id => allowed.get(id) !== (id === underlying.id ? finalUnderlying : finalOptions.get(id))))
      throw Error("Cambió el catálogo durante la lectura.");
    for (const id of params.ids) {
      const top = native.get(id);
      const confirmed = quoteAfterReconnect(id, top, topQuotes);
      observeQuote(id, top, topQuotes);
      if (bestOnly) instruments[id] = confirmed;
      else {
        const depth = instruments[id];
        instruments[id] = quoteAfterReconnect(id, depth, depthQuotes);
        observeQuote(id, depth, depthQuotes);
      }
    }
    return { instruments, underlyingId: underlying.id, capturedAt: Date.now(), contextRevision: operation.revision, catalogRevision: catalog.catalogRevision,
      ...(bestOnly && params.dailyStats === true && marketIds.length && { warming: true }) };
  }
  function retire(channel, id) {
    if (!active || active.channel !== channel || (id !== undefined && active.id !== id)) return;
    active.cancel(Error("Lectura retirada o fuera de tiempo."));
    active = undefined;
  }
  window.addEventListener("message", async event => {
    const msg = event.data;
    if (event.source !== window || !msg || !channels.has(msg.channel)) return;
    if (msg.kind === "detach") { channels.delete(msg.channel); retire(msg.channel); return; }
    if (msg.kind === "retire") { if (msg.id !== undefined) retire(msg.channel, msg.id); return; }
    if (msg.kind !== "request") return;
    const reply = payload => { if (channels.has(msg.channel)) window.postMessage({ channel: msg.channel, kind: "response", id: msg.id, ...payload }, location.origin); };
    let operation;
    try {
      // A request posted before hiding can arrive before its retirement message.
      if (document.hidden) throw Error("Lectura de mercado pausada mientras la pestaña esté oculta.");
      if (msg.method === "catalog") {
        const current = context(msg.params?.allowOffline !== true);
        const version = marketVersion();
        reply({ result: { ...catalogOf(sources(current.ms)), contextRevision: current.revision, version } });
      } else if (msg.method === "caucion") {
        const ms = window.mainStore;
        const supported = typeof ms?.securityStore?.findSecurityFromId === "function" && typeof ms?.dmaWebSocket?.addSubscription === "function";
        let trades = [];
        try {
          if (supported) trades = caucionTrades(context().ms);
        } catch { /* Capability availability is independent of market connectivity. */ }
        reply({ result: { supported, trades } });
      } else if (msg.method === "snapshot") {
        if (active) throw Error("Hay una lectura de mercado pendiente. Esperando a que termine.");
        const current = context();
        let cancel;
        const cancelled = new Promise((_, reject) => { cancel = reject; });
        operation = { id: msg.id, channel: msg.channel, revision: current.revision, deadline: Date.now() + 4500, cancel };
        active = operation;
        const result = await Promise.race([snapshot(msg.params || {}, operation, current.ms), cancelled]);
        assertCurrent(operation); reply({ result });
      } else throw Error("Método no permitido por el lector de mercado.");
    } catch (error) {
      reply({ error: msg.method === "caucion" ? "Referencia de caución no disponible."
        : error instanceof Error ? error.message : "Lectura no disponible." });
    }
    finally { if (operation && active === operation) active = undefined; }
  });
  window.__chuchotrizOptionsMarketReader = { attach(value) { if (typeof value === "string" && channels.size < 8) channels.add(value); } };
})();
