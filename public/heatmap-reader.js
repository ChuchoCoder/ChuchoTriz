// One channel per open map. Matriz's native panel owns the feed and its lifecycle.
(() => {
  const channel = document.currentScript?.dataset.channel;
  if (!channel) return;
  const bymaCodes = { bonos: "DBXXXX", letras: "DYXTXR", ons: "DBXXFR", cauciones: "RPXXXX" };
  const bymaOptions = new Set(["OMAOCS", "OPAMPS", "OCAMPS", "OPAFXS", "OCAFXS", "OPASPS", "OCASPS"]);
  const validRoutes = new Set(["/byma/lider", "/byma/general", "/byma/bonos", "/byma/letras", "/byma/ons",
    "/byma/opciones", "/byma/etf", "/byma/cedears", "/byma/cauciones", "/fci",
    "/a3_fyo/futuros_financieros", "/a3_fyo/futuros_agropecuarios", "/a3_fyo/opciones_financieras", "/a3_fyo/opciones_agropecuarias"]);
  const dateFormat = new Intl.DateTimeFormat("en-CA", { timeZone: "America/Argentina/Buenos_Aires", year: "numeric", month: "2-digit", day: "2-digit" });
  const yieldTask = () => new Promise(resolve => setTimeout(() => resolve(), 0));
  let pending, index, stream, detached = false;

  // Matriz assigns the local GFORCE ETF an equity CFI and no I.ETF membership.
  function isLocalMervalEtf(s) {
    return s.cfiCode === "ESXXXX" && /^bm_MERV_MERV[CD]?_(?:CI|24hs)$/.test(s.id) &&
      typeof s.description === "string" && s.description.startsWith("ETF GFORCE MSCI MERVAL ");
  }
  function belongs(s, path) {
    if (s.isProduct || s.isPortfolio || s.isIndex === true) return false;
    if (path === "/fci") return s.marketSegmentId === "mf_MFCI";
    const [, market, panel] = path.split("/");
    const cfi = s.cfiCode;
    if (market === "a3_fyo") {
      const segment = panel.endsWith("agropecuarios") || panel.endsWith("agropecuarias")
        ? s.marketSegmentId === "rx_DDA" : ["rx_DDF", "rx_DUAL"].includes(s.marketSegmentId);
      return s.marketId === "rx" && segment && (panel.startsWith("futuros") ? ["FXXXSX", "FXXXXX"].includes(cfi) : /^O[CP]/.test(cfi));
    }
    if (s.marketId !== "bm" || s.marketSegmentId !== "bm_MERV") return false;
    if (isLocalMervalEtf(s)) return panel === "etf";
    if (panel === "opciones") return bymaOptions.has(cfi);
    if (panel === "lider" || panel === "general") return cfi === "ESXXXX" && Array.isArray(s.indexes) && s.indexes.includes("I.MERVAL") === (panel === "lider");
    if (panel === "etf" || panel === "cedears") return cfi === "EMXXXX" && Array.isArray(s.indexes) && s.indexes.includes("I.ETF") === (panel === "etf");
    return cfi === bymaCodes[panel];
  }
  function current(store, catalog, op) {
    return !detached && !document.hidden && pending === op && location.pathname === op.path &&
      window.mainStore === store && store.webSocketConnectionStatus && store.dmaWebSocket?.socket === op.socket && store.securityStore.securities === catalog;
  }
  async function catalogIndex(store, catalog, op) {
    const socket = store.dmaWebSocket?.socket;
    const entries = catalog.slice();
    if (index && index.catalog === catalog && index.entries.length === entries.length && index.socket === socket &&
        index.path === op.path && !op.refresh && Date.now() - index.at < 60000) {
      // Matriz can replace catalog slots while keeping the same array.
      let i = 0;
      while (i < entries.length && entries[i] === index.entries[i]) i++;
      if (i === entries.length && index.candidates.every(({ security, currency, mepId, cableId }) =>
        currency === security.currency && mepId === security.securityMepId && cableId === security.securityCableId)) return index;
    }
    const candidates = [], pesoIds = new Set(), mep = new Set(), cable = new Set();
    for (let i = 0; i < entries.length; i++) {
      if (i && i % 450 === 0) { await yieldTask(); if (!current(store, catalog, op)) throw Error("Lectura interrumpida."); }
      const s = entries[i];
      if (!s || !belongs(s, op.path) || typeof s.id !== "string" || typeof s.symbolStr !== "string" ||
          !s.id.length || s.id.length > 180 || !s.symbolStr.trim() || s.symbolStr.length > 120) continue;
      const { currency, securityMepId: mepId, securityCableId: cableId } = s;
      if (currency === "ARS" && s.marketId === "bm") {
        pesoIds.add(s.id);
        if (typeof mepId === "string") mep.add(mepId);
        if (typeof cableId === "string") cable.add(cableId);
      }
      candidates.push({ security: s, currency, mepId, cableId });
    }
    const byVenue = new Map();
    for (const { security: s, currency, mepId, cableId } of candidates) {
      let venue = currency;
      if (s.marketId === "bm" && s.cfiCode !== "RPXXXX" && ["USD","EXT"].includes(venue)) {
        const local = mep.has(s.id) || pesoIds.has(mepId);
        const abroad = cable.has(s.id) || pesoIds.has(cableId);
        if (local && !abroad && venue === "USD") venue = "MEP";
        else if (!local && (abroad || venue === "EXT")) venue = "EXT";
        else venue = "UNKNOWN";
      }
      if (typeof venue !== "string" || !/^[A-Z]{2,7}$/.test(venue)) venue = "UNKNOWN";
      if (!byVenue.has(venue)) byVenue.set(venue, []);
      byVenue.get(venue).push(s);
    }
    if (!current(store, catalog, op) || entries.length !== catalog.length) throw Error("El catálogo cambió. Volvé a actualizar.");
    return index = { catalog, entries, candidates, path: op.path, socket, at: Date.now(), byVenue };
  }
  const emptyQuote = {};

  function quote({ amount, volume, nominal, last, timestamp, stamp, closeDay, closePrice, basis, change, market }, day) {
    if (!Number.isFinite(amount) || amount < 0 ||
        (amount === 0 && (volume > 0 || nominal > 0 || (market === "rx" && volume !== 0)))) return emptyQuote;
    // Closing MD can have no last trade timestamp or price. Require a dated close
    // from the selected session in that case. Matriz applies MD and securityState
    // from the same splitMDTick in one action for non-portfolio securities.
    if (!timestamp && !(last == null && closePrice > 0)) return emptyQuote;
    // Matriz expresses cauciones as TNA. Only a price variation belongs on the scale.
    const datedBasis = basis === "cls" || basis === "set" ? closeDay === day : Number.isFinite(stamp);
    return { amount, change: datedBasis && Number.isFinite(change) ? change : undefined };
  }

  function readSeries(security, previous, day, now, sequences, comparable, etf) {
    const { id, symbolStr, cfiCode, marketId, marketSegmentId, settlementType, md } = security;
    const seq = md?.seq;
    const state = security.securityState;
    const closeDay = marketId === "bm" ? state?.closingDateTimeStr : state?.settlementDateTimeStr;
    const closePrice = marketId === "bm" ? state?.closingPrice : state?.settlementPrice;
    const amount = md?.voe, volume = md?.vol, nominal = md?.von, last = md?.lst, timestamp = md?.lstdStr;
    let stamp = previous?.stamp, tradeDay = previous?.tradeDay;
    if (timestamp !== previous?.timestamp) {
      stamp = typeof timestamp === "string" && /T.*(?:Z|[+-]\d\d:\d\d)$/.test(timestamp) ? Date.parse(timestamp) : NaN;
      tradeDay = Number.isFinite(stamp) ? dateFormat.format(stamp) : undefined;
    }
    // A tick from a previous wheel must not raise today's sequence watermark.
    const dated = timestamp ? tradeDay === day && stamp <= now : closeDay === day;
    const valid = comparable && dated && Number.isSafeInteger(seq) && seq > 0 && seq >= (sequences.get(id) ?? 0);
    if (valid) sequences.set(id, seq);
    const basis = security.varChgLastPriceProp;
    const change = valid && cfiCode !== "RPXXXX" && amount > 0 ? security.change : undefined;
    const limitedFeed = etf && isLocalMervalEtf(security);
    const old = previous?.listing;
    const listing = old && old.id === id && old.symbol === symbolStr && old.cfi === cfiCode && old.market === marketId &&
      old.segment === marketSegmentId && old.settlement === settlementType && old.md === md && old.limitedFeed === limitedFeed
      ? old : { id, symbol: symbolStr, cfi: cfiCode, market: marketId, segment: marketSegmentId, settlement: settlementType, md, limitedFeed };
    const inputs = [seq, valid, amount, volume, nominal, last, timestamp, closeDay, closePrice, basis, change];
    if (old === listing && inputs.every((value, i) => Object.is(value, previous.inputs[i]))) return previous;
    return { listing, inputs, security, seq, timestamp, stamp, tradeDay, quote: valid
      ? quote({ amount, volume, nominal, last, timestamp, stamp, closeDay, closePrice, basis, change, market: marketId }, day)
      : emptyQuote };
  }

  function instrumentGroups() {
    const groups = new Map(), seen = new Map(), books = new WeakMap();
    return {
      values: () => groups.values(),
      add({ listing, security }, position) {
        const { id, symbol, cfi, market, segment, settlement: settlementType, limitedFeed, md } = listing;
        // Canonical BYMA identities include the settlement. An option underlying
        // identifies its underlying share, never the contract itself.
        const settlement = String(settlementType);
        const suffix = settlement === "1" ? "_CI" : settlement === "2" ? "_24hs" : "";
        const explicitTerm = id.endsWith("_CI") ? "_CI" : id.endsWith("_24hs") ? "_24hs" : "";
        const spotTerm = market === "bm" && (suffix || explicitTerm);
        const mismatched = spotTerm && explicitTerm && explicitTerm !== suffix;
        const paired = market === "bm" && suffix && id.endsWith(suffix) && id.startsWith("bm_MERV_");
        const slot = spotTerm && suffix ? suffix === "_CI" ? "CI" : "24 h" : id;
        const name = spotTerm ? symbol.replace(/ \((?:CI|24hs)\)$/i, "") : symbol;
        const key = spotTerm ? cfi + "/" + name : id;
        const identity = paired ? "pair:" + id.slice(0, -suffix.length) : "id:" + id;
        const group = groups.get(key) || { key, name, identity, legs: new Map(), ambiguous: false, limitedFeed };
        groups.set(key, group);
        const previous = seen.get(id);
        if (previous && previous.security === security) return;
        const owner = md && books.get(md);
        if (mismatched || previous || owner || group.identity !== identity || group.legs.has(slot)) {
          group.ambiguous = true;
          if (previous) previous.group.ambiguous = true;
          if (owner) owner.ambiguous = true;
        }
        seen.set(id, { security, group });
        if (md) books.set(md, group);
        const term = spotTerm && suffix ? slot : market === "rx" ? "Contrato" : cfi === "RPXXXX" ? "Caución" :
          segment === "mf_MFCI" ? "Cuotaparte" : "Serie individual";
        group.legs.set(slot, { term, position });
      },
    };
  }

  function checkSnapshot(store, catalog, op, day) {
    const at = Date.now();
    if (!current(store, catalog, op) || day !== dateFormat.format(at)) throw Error("Cambió la rueda o la conexión de Matriz.");
    return at;
  }
  async function snapshot(op) {
    const store = window.mainStore, catalog = store?.securityStore?.securities;
    if (!store?.webSocketConnectionStatus) throw Error("Matriz está desconectada o iniciando.");
    if (!Array.isArray(catalog) || !catalog.length || catalog.length > 50000) throw Error("El catálogo de Matriz no está disponible.");
    op.socket = store.dmaWebSocket?.socket;
    const { byVenue } = await catalogIndex(store, catalog, op);
    const venues = [...byVenue.keys()].sort();
    const venue = venues.includes(op.venue) ? op.venue : venues.includes("ARS") ? "ARS" : venues[0];
    const selected = byVenue.get(venue) || [], now = Date.now(), day = dateFormat.format(now);
    if (!stream || stream.store !== store || stream.socket !== op.socket || stream.day !== day) {
      stream = { store, socket: op.socket, day, sequences: new Map() };
    }
    const previous = stream.snapshot?.selected === selected ? stream.snapshot : undefined;
    const initialGroups = previous ? undefined : instrumentGroups();
    const series = [];
    let changed = !previous;
    let sameGroups = !!previous;
    const changedRows = new Set();
    let feedSeen = false;
    let observedAt = now;
    for (let i = 0; i < selected.length; i++) {
      if (i && i % 250 === 0) {
        await yieldTask();
        if (!current(store, catalog, op)) throw Error("Lectura interrumpida.");
        observedAt = Date.now();
      }
      const earlier = previous?.series[i];
      const next = readSeries(selected[i], earlier, day, observedAt, stream.sequences, venue !== "UNKNOWN", op.path === "/byma/etf");
      initialGroups?.add(next, i);
      if (next.seq > 0) feedSeen = true;
      if (next !== earlier) {
        changed = true;
        if (sameGroups && next.listing !== earlier.listing) sameGroups = false;
        if (sameGroups && (next.quote.amount !== earlier.quote.amount || next.quote.change !== earlier.quote.change)) {
          const row = previous.rowForSeries[i];
          if (row !== undefined) changedRows.add(row);
        }
      }
      series.push(next);
    }
    if (!changed) {
      return { venues, venue, day, at: checkSnapshot(store, catalog, op, day), feedSeen, rows: op.hasRows ? undefined : previous.rows };
    }
    if (sameGroups) {
      const rows = changedRows.size ? previous.rows.slice() : previous.rows;
      let count = 0;
      for (const i of changedRows) {
        if (count && count % 250 === 0) { await yieldTask(); if (!current(store, catalog, op)) throw Error("Lectura interrumpida."); }
        rows[i] = { ...rows[i], legs: previous.plan[i].map(({ term, position }) => ({ term, ...series[position].quote })) };
        count++;
      }
      const at = checkSnapshot(store, catalog, op, day);
      stream.snapshot = { ...previous, series, rows };
      return { venues, venue, day, at, feedSeen, rows: op.hasRows && !changedRows.size ? undefined : rows };
    }
    const groups = initialGroups ?? instrumentGroups();
    if (!initialGroups) {
      for (let i = 0; i < series.length; i++) {
        if (i && i % 250 === 0) { await yieldTask(); if (!current(store, catalog, op)) throw Error("Lectura interrumpida."); }
        groups.add(series[i], i);
      }
    }
    const plan = [], rows = [], rowForSeries = [];
    for (const g of groups.values()) {
      const legs = g.ambiguous ? [] : [...g.legs.values()];
      for (const { position } of legs) rowForSeries[position] = rows.length;
      plan.push(legs);
      rows.push({ key: g.key, name: g.name, ambiguous: g.ambiguous, limitedFeed: g.limitedFeed,
        legs: legs.map(({ term, position }) => ({ term, ...series[position].quote })) });
    }
    const at = checkSnapshot(store, catalog, op, day);
    const unchanged = previous?.rows.length === rows.length && rows.every((row, i) => {
      const last = previous.rows[i];
      return row.key === last.key && row.name === last.name && row.ambiguous === last.ambiguous && row.limitedFeed === last.limitedFeed &&
        row.legs.length === last.legs.length && row.legs.every((leg, j) => {
          const old = last.legs[j];
          return leg.term === old.term && leg.amount === old.amount && leg.change === old.change;
        });
    });
    stream.snapshot = { selected, series, rows, plan, rowForSeries };
    return { venues, venue, day, at, feedSeen, rows: op.hasRows && unchanged ? undefined : rows };
  }
  async function receive(event) {
    const m = event.data;
    if (event.source !== window || event.origin !== location.origin || m?.channel !== channel) return;
    if (m.kind === "detach") { detached = true; pending = index = stream = undefined; window.removeEventListener("message", receive); return; }
    if (m.kind === "retire") { if (pending?.id === m.id) pending = undefined; return; }
    if (m.kind !== "request" || m.method !== "heatmap" || typeof m.id !== "string" || m.id.length > 80) return;
    const op = { id: m.id, path: m.params?.path, venue: m.params?.venue, refresh: m.params?.refresh === true, hasRows: m.params?.hasRows === true };
    const respond = data => window.postMessage({ kind: "response", channel, id: op.id, ...data }, location.origin);
    if (!validRoutes.has(op.path) || location.pathname !== op.path || document.hidden || pending) {
      respond({ error: "El panel de mercado todavía no está listo." }); return;
    }
    pending = op;
    try { const result = await snapshot(op); if (pending === op) respond({ result }); }
    catch (e) { if (pending === op) respond({ error: e instanceof Error && [
      "Matriz está desconectada o iniciando.", "El catálogo de Matriz no está disponible.", "El catálogo cambió. Volvé a actualizar.",
      "Cambió la rueda o la conexión de Matriz.", "Lectura interrumpida."].includes(e.message) ? e.message : "No se pudo leer el panel de Matriz." }); }
    finally { if (pending === op) pending = undefined; }
  }
  window.addEventListener("message", receive);
})();
