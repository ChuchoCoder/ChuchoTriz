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
    if (s.isProduct || s.isPortfolio) return false;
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
    if (index && index.catalog === catalog && index.length === catalog.length && index.socket === socket &&
        index.path === op.path && !op.refresh && Date.now() - index.at < 60000) return index;
    const candidates = [], pesoIds = new Set(), mep = new Set(), cable = new Set();
    const length = catalog.length;
    for (let i = 0; i < length; i++) {
      if (i && i % 450 === 0) { await yieldTask(); if (!current(store, catalog, op)) throw Error("Lectura interrumpida."); }
      const s = catalog[i];
      if (!s || !belongs(s, op.path) || typeof s.id !== "string" || typeof s.symbolStr !== "string" ||
          !s.id.length || s.id.length > 180 || !s.symbolStr.trim() || s.symbolStr.length > 120) continue;
      if (s.currency === "ARS" && s.marketId === "bm") {
        pesoIds.add(s.id);
        if (typeof s.securityMepId === "string") mep.add(s.securityMepId);
        if (typeof s.securityCableId === "string") cable.add(s.securityCableId);
      }
      candidates.push(s);
    }
    const byVenue = new Map();
    for (const s of candidates) {
      let venue = s.currency;
      if (s.marketId === "bm" && s.cfiCode !== "RPXXXX" && ["USD","EXT"].includes(venue)) {
        const local = mep.has(s.id) || pesoIds.has(s.securityMepId);
        const abroad = cable.has(s.id) || pesoIds.has(s.securityCableId);
        if (local && !abroad && venue === "USD") venue = "MEP";
        else if (!local && (abroad || venue === "EXT")) venue = "EXT";
        else venue = "UNKNOWN";
      }
      if (typeof venue !== "string" || !/^[A-Z]{2,7}$/.test(venue)) venue = "UNKNOWN";
      if (!byVenue.has(venue)) byVenue.set(venue, []);
      byVenue.get(venue).push(s);
    }
    if (!current(store, catalog, op) || length !== catalog.length) throw Error("El catálogo cambió. Volvé a actualizar.");
    return index = { catalog, length, path: op.path, socket, at: Date.now(), byVenue };
  }
  function quote(s, day, now, sequences) {
    const md = s.md;
    if (!md || !Number.isSafeInteger(md.seq) || md.seq <= 0 || md.seq < (sequences.get(s.id) || 0)) return {};
    sequences.set(s.id, md.seq);
    if (!Number.isFinite(md.voe) || md.voe < 0 ||
        (md.voe === 0 && (md.vol > 0 || md.von > 0 || (s.marketId === "rx" && md.vol !== 0)))) return {};
    // Closing MD can have no last trade timestamp or price. Require a dated close
    // from the selected session in that case. Matriz applies MD and securityState
    // from the same splitMDTick in one action for non-portfolio securities.
    const state = s.securityState;
    const closeDay = s.marketId === "bm" ? state?.closingDateTimeStr : state?.settlementDateTimeStr;
    const stamp = typeof md.lstdStr === "string" && /T.*(?:Z|[+-]\d\d:\d\d)$/.test(md.lstdStr) ? Date.parse(md.lstdStr) : NaN;
    if (md.lstdStr ? !(Number.isFinite(stamp) && stamp <= now && dateFormat.format(stamp) === day) :
      !(closeDay === day && md.lst == null && (s.marketId === "bm" ? state?.closingPrice : state?.settlementPrice) > 0)) return {};
    // Matriz expresses cauciones as TNA. Only a price variation belongs on the scale.
    const basis = s.varChgLastPriceProp;
    const datedBasis = basis === "cls" || basis === "set" ? closeDay === day : Number.isFinite(stamp);
    const change = s.cfiCode !== "RPXXXX" && md.voe > 0 && datedBasis ? s.change : undefined;
    return { amount: md.voe, change: Number.isFinite(change) ? change : undefined };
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
    if (!stream || stream.catalog !== catalog || stream.socket !== op.socket || stream.day !== day || stream.path !== op.path) {
      stream = { catalog, socket: op.socket, day, path: op.path, sequences: new Map() };
    }
    const groups = new Map(), seen = new Map(), books = new WeakMap();
    let feedSeen = false;
    for (let i = 0; i < selected.length; i++) {
      if (i && i % 250 === 0) { await yieldTask(); if (!current(store, catalog, op)) throw Error("Lectura interrumpida."); }
      const s = selected[i], id = s.id;
      if (s.md?.seq > 0) feedSeen = true;
      // Canonical BYMA identities include the settlement. An option underlying
      // identifies its underlying share, never the contract itself.
      const settlement = String(s.settlementType);
      const suffix = settlement === "1" ? "_CI" : settlement === "2" ? "_24hs" : "";
      const explicitTerm = id.endsWith("_CI") ? "_CI" : id.endsWith("_24hs") ? "_24hs" : "";
      const spotTerm = s.marketId === "bm" && (suffix || explicitTerm);
      const mismatched = spotTerm && explicitTerm && explicitTerm !== suffix;
      const paired = s.marketId === "bm" && suffix && id.endsWith(suffix) && id.startsWith("bm_MERV_");
      const slot = spotTerm && suffix ? suffix === "_CI" ? "CI" : "24 h" : id;
      const name = spotTerm ? s.symbolStr.replace(/ \((?:CI|24hs)\)$/i, "") : s.symbolStr;
      const key = spotTerm ? s.cfiCode + "/" + name : id;
      const identity = paired ? "pair:" + id.slice(0, -suffix.length) : "id:" + id;
      const group = groups.get(key) || { key, name, identity, legs: new Map(), ambiguous: false,
        limitedFeed: op.path === "/byma/etf" && isLocalMervalEtf(s) };
      groups.set(key, group);
      const previous = seen.get(id);
      if (previous && previous.security === s) continue;
      const owner = s.md && books.get(s.md);
      if (mismatched || previous || owner || group.identity !== identity || group.legs.has(slot)) {
        group.ambiguous = true;
        if (previous) previous.group.ambiguous = true;
        if (owner) owner.ambiguous = true;
      }
      seen.set(id, { security: s, group });
      if (s.md) books.set(s.md, group);
      const term = spotTerm && suffix ? slot : s.marketId === "rx" ? "Contrato" : s.cfiCode === "RPXXXX" ? "Caución" :
        s.marketSegmentId === "mf_MFCI" ? "Cuotaparte" : "Serie individual";
      group.legs.set(slot, { term, ...(venue === "UNKNOWN" ? {} : quote(s, day, now, stream.sequences)) });
    }
    if (!current(store, catalog, op) || day !== dateFormat.format(Date.now())) throw Error("Cambió la rueda o la conexión de Matriz.");
    const rows = Array.from(groups.values(), g => ({ key: g.key, name: g.name, ambiguous: g.ambiguous, limitedFeed: g.limitedFeed,
      legs: g.ambiguous ? [] : [...g.legs.values()] }));
    const previous = stream.venue === venue ? stream.rows : undefined;
    const unchanged = previous?.length === rows.length && rows.every((row, i) => {
      const last = previous[i];
      return row.key === last.key && row.name === last.name && row.ambiguous === last.ambiguous && row.limitedFeed === last.limitedFeed &&
        row.legs.length === last.legs.length && row.legs.every((leg, j) => {
          const old = last.legs[j];
          return leg.term === old.term && leg.amount === old.amount && leg.change === old.change;
        });
    });
    stream.venue = venue;
    stream.rows = rows;
    return { venues, venue, day, at: now, feedSeen, rows: op.hasRows && unchanged ? undefined : rows };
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
