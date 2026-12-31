// Read-only catalog, quotes and an opaque local storage scope. No reports or execution APIs.
(() => {
  const channel = document.currentScript?.dataset.channel;
  if (!channel) return;
  if (window.__chuchotrizRatioOperations) { window.__chuchotrizRatioOperations.attach(channel); return; }
  const channels = new Set([channel]), retired = new Set(), subscribed = new Set(), sequences = new Map();
  const lastTrades = new Map(), curveLastTrades = new Map();
  const alertWatches = new Map();
  let identity, contextId, reading;
  const SPOT = "rx_DDF_DLR_SPOT";
  const DAY = 86400000, DAILY_LOOKBACK = 90 * DAY, DAILY_MAX_LOOKBACK = 365 * DAY, DAILY_MAX_RANGE = 366 * DAY;
  const marketDate = new Intl.DateTimeFormat("en-CA", { timeZone: "America/Argentina/Buenos_Aires", year: "numeric", month: "2-digit", day: "2-digit" });
  const dailyHistory = new Map(), curveSubscribed = new Set(), datedSequences = new Map();
  // Two active expiries can exceed 120 series. Keep their short (<= 60 day)
  // histories separate so switching chains cannot evict the ratios' coverage.
  const optionHistory = new Map();
  let dailyScope, quoteDayStart, dailyReadRevision = 0;
  const finite = n => typeof n === "number" && Number.isFinite(n);
  const positive = n => finite(n) && n > 0;
  const text = (s, max = 240) => typeof s === "string" && s.length > 0 && s.length <= max && !/[\u0000-\u001f\u007f]/.test(s);
  const key = s => s.replace(/\(\s*CI\s*\)/gi, " CI ").trim().replace(/\s+/g, " ").toUpperCase();
  class ReadError extends Error {}
  function check(ok, message) { if (!ok) throw new ReadError(message); }
  function resetQuoteState() {
    subscribed.clear();
    curveSubscribed.clear();
    sequences.clear();
    datedSequences.clear();
    lastTrades.clear();
    curveLastTrades.clear();
  }
  function context() {
    const ms = window.mainStore, ss = ms?.securityStore;
    check(ss && Array.isArray(ss.securities) && ss.securities.length <= 30000 && typeof ss.getSecurity === "function" && text(ms.profileStore?.activeAccount), "Esperando el catálogo y la cuenta activa de Matriz.");
    const next = [ms, ss, ms.profileStore.activeAccount, ms.dmaWebSocket, ms.webSocketConnectionStatus, ms.dmaWebSocket?.socket];
    if (!identity || next.some((x, i) => x !== identity[i])) {
      identity = next;
      contextId = crypto.randomUUID();
      resetQuoteState();
    }
    return { ms, ss, contextId, connected: !!ms.webSocketConnectionStatus };
  }
  function descriptor(s) {
    const ref = s?.refData || {};
    const factor = positive(ref.factor) ? ref.factor : [ref.priceConvertionFactor, ref.PriceConvertionFactor].find(positive);
    const price = positive(factor) ? { priceFactor: factor } : {};
    // The Dólar USA header reads this spot security, not the product or a future.
    if (s?.id === SPOT && s.marketId === "rx" && !s.isProduct && !s.isPortfolio && s.currency === "ARS") {
      return { id: s.id, symbol: "DLR/SPOT", market: "rx", currency: "ARS", settlement: "Referencia",
        cfi: "MRIXXX", quantityUnit: "unidades", monitorOnly: true, ...price };
    }
    if (!s || s.isProduct || s.isPortfolio || !text(s.id) || !text(s.symbolStr || s.symbol, 100) || !text(s.marketId) || !text(s.currency)) return;
    if (s.marketId === "rx" && ["FXXXSX", "FXXXXX"].includes(s.cfiCode)) {
      return { id: s.id, symbol: s.symbolStr || s.symbol, market: "rx", currency: s.currency, settlement: "Futuro",
        cfi: s.cfiCode, quantityUnit: "contratos", monitorOnly: true, ...price };
    }
    const rate = s.cfiCode === "RPXXXX";
    if (rate ? s.marketId !== "bm" || s.currency !== "ARS" || !/^bm_MERV_PESOS_[1-9]\d{0,2}D$/.test(s.id) ||
      s.symbolStr !== `PESOS - ${s.id.slice("bm_MERV_PESOS_".length)}` : !text(s.settlementType)) return;
    const cfi = typeof s.cfiCode === "string" && s.cfiCode.length <= 12 ? s.cfiCode : "";
    const derivative = /^(?:O[CP]|FXXXSX)/.test(cfi), spot = ["ESXXXX", "EMXXXX", "DBXXXX", "DBXXFR", "DYXTXR"].includes(cfi);
    const amountFactor = positive(ref.totalAmountFactor) && positive(ref.contractMultiplier) && (spot || derivative && positive(ref.roundLot))
      ? ref.totalAmountFactor * ref.contractMultiplier * (derivative ? ref.roundLot : 1) : undefined;
    const quantityStep = derivative ? 1 : spot && Number.isSafeInteger(ref.roundLot) && ref.roundLot > 0 ? ref.roundLot : undefined;
    return { id: s.id, symbol: s.symbolStr || s.symbol, market: s.marketId, currency: s.currency, settlement: rate ? "TNA" : s.settlementType,
      cfi, ...price, amountFactor: positive(amountFactor) ? amountFactor : undefined, quantityStep, quantityUnit: derivative ? "contratos" : spot ? "nominales" : "unidades" };
  }
  function searchableInstrument(s) {
    const instrument = descriptor(s);
    // Catalogue units seed new positions. Raw quotes keep the saved monetary factor usable for historical positions.
    if (instrument?.market !== "rx" || instrument.settlement !== "Futuro") return instrument;
    const ref = s.refData || {};
    const contractMultiplier = [ref.contractMultiplier, ref.ContractMultiplier].find(positive);
    const unitAmount = [ref.totalAmountFactor, ref.priceConvertionFactor, ref.PriceConvertionFactor, ref.factor].find(positive);
    const amountFactor = contractMultiplier * unitAmount;
    const quantityStep = [ref.roundLot, ref.minLotSize].find(lot => Number.isSafeInteger(lot) && lot > 0);
    return { ...instrument, contractMultiplier, quantityStep, amountFactor: positive(amountFactor) ? amountFactor : undefined };
  }
  const active = op => !op.finished && channels.has(op.channel) && !retired.has(op.id) && Date.now() <= op.deadline;
  function current(op) {
    check(active(op) && context().contextId === op.contextId, "Cambió la cuenta, conexión o lectura de ratios. Volvé a intentarlo.");
  }
  function dailyDate(raw) {
    const at = typeof raw === "number" && Number.isSafeInteger(raw) ? (raw < 100000000000 ? raw * 1000 : raw)
      : raw instanceof Date ? raw.getTime() : typeof raw === "string" ? Date.parse(raw) : NaN;
    if (!finite(at) || at < 0 || at > Date.now()) return;
    // Matriz's daily bars are labeled at UTC midnight. Other timestamps
    // identify the Argentina market day in which the trade took place.
    return at % DAY === 0 ? at : Date.parse(marketDate.format(at));
  }
  function dailyMarket(c) {
    const today = Date.parse(marketDate.format(Date.now()));
    const store = c.ms.seriesStore;
    const scope = [c.contextId, store, today];
    if (!dailyScope || scope.some((value, i) => value !== dailyScope[i])) {
      dailyScope = scope;
      dailyHistory.clear();
      optionHistory.clear();
    }
    return { store, today, scope: dailyScope };
  }
  function readDailySeries({ store, scope }, id, from, to, refresh, op, tradedOnly = false, optionExpiry) {
    const key = JSON.stringify([id, from, to, tradedOnly, optionExpiry]);
    const cache = optionExpiry ? optionHistory : dailyHistory;
    const cached = cache.get(key);
    if (cached?.readers.size) {
      cached.readers.add(op);
      return cached.result;
    }
    if (cached && !refresh && cached.until > Date.now()) {
      if (optionExpiry) {
        cache.delete(key);
        cache.set(key, cached);
      }
      return cached.result;
    }
    const entry = { readers: new Set([op]), until: 0 };
    const found = new Map();
    const missingVolume = new Set();
    const pages = [];
    let timer, expired = false, paused = false;
    const query = async () => {
      if (typeof store?.getDailySeries !== "function") return "Matriz no ofrece cierres diarios";
      let end = to;
      for (let page = 0; page < 4; page++) {
        if (document.hidden || ![...entry.readers].some(active) || dailyMarket(context()).scope !== scope) {
          paused = true;
          return "Lectura de cierres diarios pausada";
        }
        const revision = ++dailyReadRevision;
        const response = await store.getDailySeries(id, from / 1000, (end + DAY) / 1000 - 1);
        if (expired) return;
        if (!Array.isArray(response?.series)) return "Respuesta de cierres diarios inválida";
        let earliest;
        for (const point of response.series) {
          const day = dailyDate(point?.date);
          if (day === undefined || day < from || day > end) continue;
          earliest = Math.min(day, earliest ?? day);
          if (optionExpiry && ((positive(point.close) && point.volume !== 0 && !positive(point.volume)) ||
              (positive(point.volume) && !positive(point.close)))) missingVolume.add(day);
          if (found.has(day) || !finite(point.close) || (tradedOnly && !(positive(point.close) && positive(point.volume)))) continue;
          const bar = { day, value: point.close };
          // Share the native read between all bases views, even when Radar warms the cache.
          if (optionExpiry) {
            bar.volume = point.volume;
            if (positive(point.low) && positive(point.high) && point.low <= point.high) {
              bar.low = point.low;
              bar.high = point.high;
            }
          }
          found.set(day, bar);
        }
        const next = dailyDate(response.nextTime);
        const nextEnd = next !== undefined && next >= from && next <= end ? Math.min(next, (earliest ?? end) - DAY) : from - DAY;
        pages.push({ from: Math.max(from, nextEnd + DAY), to: end, revision });
        end = nextEnd;
        if (end < from) return;
      }
      return "Matriz devolvió un histórico diario incompleto";
    };
    const timeout = new Promise(resolve => {
      timer = setTimeout(() => { expired = true; resolve("Matriz no respondió a tiempo al pedir los cierres diarios"); }, 17000);
    });
    entry.result = Promise.race([query(), timeout]).catch(error => {
      const status = error?.response?.status ?? error?.status;
      return Number.isInteger(status) ? `Histórico diario no disponible (HTTP ${status})` : "No se pudo cargar el histórico diario";
    }).then(issue => {
      const points = [...found.values()].sort((a, b) => a.day - b.day);
      entry.until = paused ? 0 : Date.now() + (issue || !points.length ? 30000 : 300000);
      if (!issue) entry.coverage = { id, tradedOnly, points, pages };
      const partial = [...missingVolume].some(day => !found.has(day));
      return { points, ...(issue ? { issue } : {}), ...(partial ? { missingVolume: true } : {}) };
    }).finally(() => { clearTimeout(timer); entry.readers.clear(); });
    if (dailyScope === scope) {
      cache.delete(key);
      if (cache.size >= (optionExpiry ? 160 : 120)) cache.delete(cache.keys().next().value);
      cache.set(key, entry);
    }
    return entry.result;
  }
  async function readExactDailySeries(market, id, from, to, refresh, op) {
    if (refresh) return readDailySeries(market, id, from, to, true, op);
    const now = Date.now();
    const cached = [...dailyHistory.values()].flatMap(({ coverage, until }) => {
      if (coverage?.id !== id || coverage.tradedOnly) return [];
      return coverage.pages.filter(page => page.from <= to && page.to >= from)
        .map(page => ({ ...page, points: coverage.points, fresh: until > now }));
    });
    cached.sort((left, right) => right.revision - left.revision);
    const points = [];
    const expired = [];
    let missing = [{ from, to }];
    for (const entry of cached) {
      if (!missing.length) break;
      missing = missing.flatMap(range => {
        const start = Math.max(range.from, entry.from), end = Math.min(range.to, entry.to);
        if (start > end) return [range];
        // Expired coverage still supersedes older pages and must be read again.
        if (entry.fresh) points.push(...entry.points.filter(point => point.day >= start && point.day <= end));
        else expired.push({ from: start, to: end });
        const uncovered = [];
        if (range.from < start) uncovered.push({ from: range.from, to: start - DAY });
        if (end < range.to) uncovered.push({ from: end + DAY, to: range.to });
        return uncovered;
      });
    }
    const unread = [...missing.map(range => ({ ...range, refresh: false })), ...expired.map(range => ({ ...range, refresh: true }))];
    unread.sort((left, right) => left.from - right.from);
    const requests = [];
    for (const range of unread) {
      const previous = requests.at(-1);
      if (previous && previous.to + DAY === range.from) {
        previous.to = range.to;
        previous.refresh ||= range.refresh;
      } else requests.push(range);
    }
    const results = await Promise.all(requests.map(range => readDailySeries(market, id, range.from, range.to, range.refresh, op)));
    const issue = results.find(series => series.issue)?.issue;
    points.push(...results.flatMap(series => series.points));
    points.sort((left, right) => left.day - right.day);
    return { points, ...(issue ? { issue } : {}) };
  }
  async function ratioDailyHistory(c, params, op) {
    const { ids, from, to } = params;
    if (!Array.isArray(ids) || !ids.length || ids.length > 3 || !ids.every(id => text(id)) || new Set(ids).size !== ids.length) {
      throw new ReadError("Instrumentos de Ratios inválidos.");
    }
    const market = dailyMarket(c);
    const { today, scope } = market;
    if (!Number.isSafeInteger(from) || !Number.isSafeInteger(to) || from % DAY || to % DAY ||
      from < DAILY_LOOKBACK || to >= today || from > to || to - from > DAILY_MAX_RANGE) throw new ReadError("Rango de cierres diarios inválido.");
    const older = params.older === true;
    const exact = !older && params.exact === true;
    const start = older ? Math.max(0, from - DAILY_MAX_LOOKBACK) : exact ? from : from - DAILY_LOOKBACK;
    const end = older ? from - DAILY_LOOKBACK - DAY : to;
    if (end < start) return Object.fromEntries(ids.map(id => [id, { points: [] }]));
    const read = exact ? readExactDailySeries : readDailySeries;
    const entries = await Promise.all(ids.map(async id => {
      if (id === SPOT) return; // The spot reference is a dated quote, without daily bars.
      return c.ss.securities.some(s => s?.id === id && descriptor(s))
        ? read(market, id, start, end, params.refresh === true, op)
        : { points: [], issue: "Instrumento no disponible en el catálogo" };
    }));
    current(op);
    if (dailyMarket(context()).scope !== scope) {
      throw new ReadError("Cambió el contexto de mercado. Volvé a cargar el histórico.");
    }
    return Object.fromEntries(ids.map((id, index) => {
      if (id !== SPOT) return [id, entries[index]];
      const security = c.ss.securities.find(s => s?.id === SPOT);
      const instrument = descriptor(security), quote = security?.md;
      const day = dailyDate(quote?.refdStr || quote?.refd);
      const value = instrument?.settlement === "Referencia" && positive(quote?.refp) ? quote.refp * instrument.priceFactor : undefined;
      const points = !older && c.connected && day >= start && day <= end && positive(value) ? [{ day, value }] : [];
      return [id, { points }];
    }));
  }
  async function optionDailyHistory(c, { underlyingId, expiration, ids, refresh, omitUnderlying, bars }, op) {
    const { today, scope, store } = dailyMarket(c);
    const expiry = typeof expiration === "string" && /^\d{8}$/.test(expiration)
      ? Date.parse(expiration.replace(/^(\d{4})(\d{2})(\d{2})$/, "$1-$2-$3")) : NaN;
    check(expiry >= today && new Date(expiry).toISOString().slice(0, 10).replaceAll("-", "") === expiration &&
      text(underlyingId) && Array.isArray(ids) && ids.length > 0 && ids.length <= 6 &&
      ids.every(id => text(id) && id !== underlyingId) && new Set(ids).size === ids.length,
    "Selección inválida para el histórico de bases.");
    const underlyings = c.ss.underlyingsForMatrix;
    check(Array.isArray(underlyings) && underlyings.some(s => s?.id === underlyingId && s.currency === "ARS" &&
      s.marketId === "bm" && /^ES/.test(s.cfiCode) && s.settlementType === "2"),
    "El subyacente ya no está disponible en pesos a 24 h.");
    const validate = () => {
      const wanted = new Set(ids);
      const options = Array.isArray(c.ss.options) ? c.ss.options.filter(s => wanted.has(s?.id)) : [];
      check(options.length === ids.length && new Set(options.map(s => s.id)).size === ids.length &&
        options.every(s => s.underlying === underlyingId && s.marketId === "bm" && s.currency === "ARS" &&
          s.settlementType === "2" && /^O[CP]ASPS$/.test(s.cfiCode) && s.refData?.maturityDateStr === expiration),
      "Cambió el catálogo de las bases seleccionadas.");
    };
    validate();
    // Matriz reuses option IDs. A bounded window in the current annual cycle
    // keeps old series out even when the endpoint advertises earlier pages.
    const from = Math.max(today - 60 * DAY, expiry - 300 * DAY), to = today - DAY;
    const instruments = omitUnderlying === true ? ids : [underlyingId, ...ids];
    if (from > to) return Object.fromEntries(instruments.map(id => [id, { points: [] }]));
    const entries = await Promise.all(instruments.map(async id => {
      const result = await readDailySeries({ scope, store }, id, from, to, refresh === true, op, true, expiration);
      return [id, bars === true ? result : { ...(result.issue ? { issue: result.issue } : {}),
        points: result.points.map(({ day, value }) => ({ day, value })) }];
    }));
    current(op);
    check(dailyMarket(context()).scope === scope, "Cambió el contexto durante la lectura de bases.");
    validate();
    return Object.fromEntries(entries);
  }
  function dollarFuturesCatalog(c, cutoff) {
    const catalog = new Map();
    const months = ["ENE", "FEB", "MAR", "ABR", "MAY", "JUN", "JUL", "AGO", "SEP", "OCT", "NOV", "DIC"];
    for (const security of c.ss.securities) {
      const series = /^rx_DDF_DLR_([A-Z]{3})(\d{2})$/.exec(security?.id);
      if (!series || security.currency !== "ARS" || descriptor(security)?.settlement !== "Futuro" || catalog.has(security.id)) continue;
      const ticker = "DLR/" + series[1] + series[2];
      const raw = security.refData?.maturityDateStr;
      if ((security.symbolStr || security.symbol) !== ticker || typeof raw !== "string" || !/^\d{8}$/.test(raw) ||
        raw.slice(2, 4) !== series[2] || Number(raw.slice(4, 6)) !== months.indexOf(series[1]) + 1) continue;
      const maturity = raw.replace(/^(\d{4})(\d{2})(\d{2})$/, "$1-$2-$3");
      const stamp = Date.parse(maturity);
      if (finite(stamp) && stamp > cutoff && new Date(stamp).toISOString().slice(0, 10) === maturity) {
        catalog.set(security.id, { id: security.id, ticker, maturity, security });
      }
    }
    return [...catalog.values()].sort((a, b) => a.maturity.localeCompare(b.maturity)).slice(0, 24);
  }
  async function dollarFuturesHistory(c, { from, to, refresh }, op) {
    const market = dailyMarket(c);
    check(!document.hidden && Number.isSafeInteger(from) && Number.isSafeInteger(to) && from % DAY === 0 && to % DAY === 0 &&
      from >= market.today - DAILY_LOOKBACK && from <= to && to < market.today, "Período de futuros inválido o pausado.");
    const contracts = dollarFuturesCatalog(c, to);
    const rows = contracts.map(({ ticker, maturity }) => ({ ticker, maturity, points: [], issue: "Matriz no completó los cierres del contrato." }));
    const spotId = "rx_DDF_DLR_SPOT";
    const spot = c.ss.securities.find(security => security?.id === spotId && descriptor(security)?.settlement === "Referencia");
    const spotFactor = descriptor(spot)?.priceFactor ?? 1;
    const spotPoints = new Map();
    let spotReady, quoteTimer, spotTimer;
    if (spot && contracts.length && c.connected && !subscribed.has(spotId) && typeof c.ms.dmaWebSocket?.addSubscription === "function") {
      try {
        if (!curveSubscribed.has(spotId)) c.ms.dmaWebSocket.addSubscription("md", ["md." + spotId]);
        subscribed.add(spotId);
        // The optional spot snapshot can arrive after the contract history.
        if (!positive(spot.md?.refp) || dailyDate(spot.md?.refdStr || spot.md?.refd) !== to) {
          spotReady = new Promise(resolve => { quoteTimer = setTimeout(() => resolve(), 1500); });
        }
      } catch { /* The contract history and other reference sources remain available. */ }
    }
    let next = 0, timer;
    const read = async () => {
      while (next < contracts.length && active(op) && !document.hidden) {
        const index = next++;
        const { id, ticker, maturity } = contracts[index];
        const { points, issue } = await readDailySeries(market, id, from, to, refresh === true, op, true);
        if (active(op)) rows[index] = { ticker, maturity, points, issue };
      }
    };
    try {
      const deadline = new Promise(resolve => { timer = setTimeout(() => resolve(), 17500); });
      const spotHistory = spot && contracts.length ? Promise.race([
        readDailySeries(market, spotId, from, to, refresh === true, op).then(({ points }) => {
          if (!active(op)) return;
          for (const { day, value } of points) {
            const price = value * spotFactor;
            if (positive(price)) spotPoints.set(day, price);
          }
        }),
        new Promise(resolve => { spotTimer = setTimeout(() => resolve(), 1800); }),
      ]) : undefined;
      await Promise.race([Promise.all([spotReady, spotHistory, ...Array.from({ length: Math.min(4, contracts.length) }, read)]), deadline]);
      current(op);
      check(!document.hidden && dailyMarket(context()).scope === market.scope, "Cambió el contexto de futuros.");
      const quote = spot?.md;
      const day = dailyDate(quote?.refdStr || quote?.refd);
      const spotPrice = positive(quote?.refp) ? quote.refp * spotFactor : undefined;
      if (c.connected && day >= from && day <= to && positive(spotPrice) && !spotPoints.has(day)) spotPoints.set(day, spotPrice);
      return { contracts: rows, spot: [...spotPoints].map(([day, value]) => ({ day, value })) };
    } finally {
      clearTimeout(timer);
      clearTimeout(quoteTimer);
      clearTimeout(spotTimer);
      op.finished = true;
    }
  }
  function curveSessionPrices(c, { family, ids, contextId }, op) {
    check(!document.hidden && c.connected, "Cotizaciones de la rueda no disponibles.");
    const today = marketDate.format(Date.now());
    const day = Date.parse(today);
    const opens = Date.parse(today + "T00:00:00-03:00") + (family === "futures" ? 10 : 10.5) * 3600000;
    let securities;
    if (family === "futures") {
      securities = dollarFuturesCatalog(c, Date.parse(today)).map(({ security }) => security);
      const spot = c.ss.securities.find(security => security?.id === SPOT && descriptor(security)?.settlement === "Referencia");
      if (spot) securities.push(spot);
    } else {
      check(family === "inflation" && location.origin === "https://matriz.cocos.xoms.com.ar" && contextId === c.contextId &&
        Array.isArray(ids) && ids.length > 0 && ids.length <= 160 && ids.every(id => text(id)), "Selección de inflación inválida.");
      const wanted = new Set(ids), selected = new Map();
      for (const security of c.ss.securities) {
        if (!wanted.has(security?.id) || !(curveInstrument(security, cerTickers) ?? curveInstrument(security))) continue;
        selected.set(security.id, selected.has(security.id) ? undefined : security);
      }
      securities = [...selected.values()].filter(Boolean);
    }
    const fresh = [...new Set(securities.filter(s => !curveSubscribed.has(s.id) && !subscribed.has(s.id)).map(s => s.id))];
    if (fresh.length) {
      check(typeof c.ms.dmaWebSocket?.addSubscription === "function", "Suscripciones de mercado no disponibles.");
      for (let start = 0; start < fresh.length; start += 100) {
        c.ms.dmaWebSocket.addSubscription("md", fresh.slice(start, start + 100).map(id => "md." + id));
      }
      fresh.forEach(id => curveSubscribed.add(id));
    }
    const capturedAt = Date.now();
    check(today === marketDate.format(capturedAt), "Cambió la rueda durante la lectura.");
    resetQuoteDay(capturedAt);
    let spotReference;
    const prices = Object.fromEntries(securities.flatMap(security => {
      const md = security.md;
      if (finite(md?.seq) && md.seq < (datedSequences.get(security.id) ?? -Infinity)) return [];
      const factor = descriptor(security)?.priceFactor;
      const spot = security.id === SPOT;
      const scale = spot ? factor ?? 1 : 1;
      const reference = spot && positive(md?.refp) && dailyDate(md.refdStr || md.refd) === day && positive(md.refp * scale)
        ? md.refp * scale : undefined;
      const reportedAt = tradeTime(md?.lstdStr, capturedAt) ?? tradeTime(md?.lstd, capturedAt);
      const previous = curveLastTrades.get(security.id);
      const repeatedLast = !(md?.lstdStr || md?.lstd) && previous?.value === md?.lst;
      const at = reportedAt ?? (repeatedLast ? previous?.at : undefined);
      const inSession = at >= opens && marketDate.format(at) === today;
      const last = inSession && positive(md?.lst) && positive(md.lst * scale) ? { value: md.lst * scale, at } : undefined;
      if (last) {
        if (previous?.value !== md.lst || previous.at !== at) curveLastTrades.set(security.id, { value: md.lst, at });
      } else if (previous) curveLastTrades.delete(security.id);
      const state = security.securityState;
      const adjustment = family === "futures" && !spot;
      const closeDay = adjustment ? state?.settlementDateTimeStr : state?.closingDateTimeStr;
      const closingPrice = adjustment ? state?.settlementPrice : state?.closingPrice;
      // Closing MD can have traded volume and no timestamp for the last trade.
      const closingVolume = !(md?.lstdStr || md?.lstd) && (positive(md?.von) || positive(md?.vol));
      const close = closeDay === today && (spot || inSession || closingVolume) && positive(closingPrice) && positive(closingPrice * scale)
        ? closingPrice * scale : undefined;
      if (reference === undefined && !last && close === undefined) return [];
      if (finite(md?.seq)) datedSequences.set(security.id, md.seq);
      if (reference !== undefined) spotReference = reference;
      if (!last && close === undefined) return [];
      const result = { ...last, factor, ...(close !== undefined && { close }) };
      return [[security.id, result]];
    }));
    current(op);
    return { capturedAt, prices, spotReference };
  }
  const cerTickers = new Set([
    "X29E7", "TZXM7", "TZXA7", "TZXY7", "TZX27", "TZXS7", "TZXO7", "TZXD7", "TZXM8", "TZX28",
    "TZXS8", "TX28", "TZXD8", "TZXM9", "TX31", "DICP", "DIP0", "PARP", "PAP0", "CUAP",
  ]);
  function curveInstrument(s, cerSelection) {
    if (!s || s.marketId !== "bm" || s.currency !== "ARS" || String(s.settlementType) !== "2" ||
      s.isProduct || s.isPortfolio || !/^D[A-Z]{5}$/.test(s.cfiCode) || !text(s.id)) return;
    const ticker = (s.symbolStr || s.symbol || "").trim().toUpperCase();
    if (!/^[A-Z][A-Z0-9]{1,15}$/.test(ticker)) return;
    if (cerSelection) {
      if (!cerSelection.has(ticker)) return;
    } else {
      const description = String(s.description ?? "").toUpperCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "");
      if (/\b(?:CER|TAMAR|BADLAR|UVA|USD|DUAL|DOLAR|DOLLAR|DLK)\b/.test(description) ||
        !(/\b(?:LECAP|BONCAP|CAPITALIZABLE)\b/.test(description) || /^[ST](?:0[1-9]|[12][0-9]|3[01])[EFMARJLOSGNDVY][0-9]$/.test(ticker))) return;
    }
    const ref = s.refData || {};
    const factor = [ref.factor, ref.priceConvertionFactor, ref.PriceConvertionFactor].find(positive);
    const rawDate = ref.maturityDateStr;
    const maturity = typeof rawDate === "string" && /^\d{8}$/.test(rawDate)
      ? rawDate.replace(/^(\d{4})(\d{2})(\d{2})$/, "$1-$2-$3") : undefined;
    const stamp = Date.parse(maturity);
    return { id: s.id, ticker, priceFactor: positive(factor) ? factor : undefined,
      maturity: finite(stamp) && new Date(stamp).toISOString().slice(0, 10) === maturity ? maturity : undefined };
  }
  function curveCatalog(c, cerSelection) {
    const entries = new Map();
    for (const security of c.ss.securities) {
      const instrument = curveInstrument(security, cerSelection);
      if (!instrument) continue;
      const previous = entries.get(instrument.ticker);
      // An ambiguous ticker must never select one of the two settlements/instruments arbitrarily.
      entries.set(instrument.ticker, previous === undefined || previous?.instrument.id === instrument.id
        ? { instrument, security } : null);
    }
    return [...entries.values()].filter(Boolean);
  }
  function curveQuotes(c, selected) {
    if (!c.connected) return Object.fromEntries(selected.map(({ instrument }) => [instrument.ticker, { issue: "Mercado desconectado" }]));
    const fresh = selected.map(({ instrument }) => instrument.id).filter(id => !curveSubscribed.has(id));
    if (fresh.length) {
      check(typeof c.ms.dmaWebSocket?.addSubscription === "function", "Cotizaciones T+1 no disponibles.");
      c.ms.dmaWebSocket.addSubscription("md", fresh.map(id => "md." + id));
      fresh.forEach(id => curveSubscribed.add(id));
    }
    return Object.fromEntries(selected.map(({ instrument, security }) => {
      const value = quote(security, instrument);
      return [instrument.ticker, { value: value.last, at: value.tradedAt, issue: value.issue }];
    }));
  }
  function bondCurveMarket(c, species, reference, includeCerCatalog) {
    const symbol = ticker => typeof ticker === "string" && /^[A-Z][A-Z0-9]{1,15}$/.test(ticker);
    const keyOf = (ticker, currency) => ticker + "/" + currency;
    check(Array.isArray(species) && species.length > 0 && species.length <= 82 &&
      species.every(item => symbol(item?.ticker) && ["ARS", "USD", "EXT"].includes(item.currency)),
      "Selección de bonos inválida.");
    if (!c.connected) return { connected: false, quotes: {} };
    const tickers = new Set(species.map(item => item.ticker));
    const knownCable = new Set(species.filter(item => item.currency === "EXT" && item.legacyCable === true).map(item => item.ticker));
    const selected = new Map(species.map(({ ticker, currency }) => [keyOf(ticker, currency), undefined]));
    const mepIds = new Set(), cableIds = new Set(), candidates = new Map();
    const unknownVenue = new Set(), oppositeVenue = new Set();
    for (const security of c.ss.securities) {
      if (security?.marketId !== "bm" || String(security.settlementType) !== "2" ||
        security.isProduct || security.isPortfolio || !/^D[A-Z]{5}$/.test(security.cfiCode) || !text(security.id)) continue;
      const rawTicker = security.symbolStr || security.symbol;
      if (!text(rawTicker, 100)) continue;
      const ticker = rawTicker.trim().toUpperCase();
      if (security.currency === "ARS") {
        if (text(security.securityMepId)) mepIds.add(security.securityMepId);
        if (text(security.securityCableId)) cableIds.add(security.securityCableId);
      }
      if (tickers.has(ticker)) candidates.set(security, ticker);
    }
    for (const [security, ticker] of candidates) {
      const mep = mepIds.has(security.id), cable = cableIds.has(security.id);
      if (security.currency !== "ARS" && mep && (cable || security.currency === "EXT")) {
        unknownVenue.add(keyOf(ticker, "USD"));
        unknownVenue.add(keyOf(ticker, "EXT"));
        continue;
      }
      // Prefer the catalog's relations when Matriz uses USD for both venues.
      let currency = security.currency;
      if (currency === "USD" && !mep) {
        if (cable || knownCable.has(ticker)) currency = "EXT";
        else if (ticker.endsWith("C")) {
          unknownVenue.add(keyOf(ticker, "USD"));
          unknownVenue.add(keyOf(ticker, "EXT"));
          continue;
        }
      }
      if (currency === "USD") oppositeVenue.add(keyOf(ticker, "EXT"));
      if (currency === "EXT") oppositeVenue.add(keyOf(ticker, "USD"));
      const code = keyOf(ticker, currency);
      if (!selected.has(code)) continue;
      const previous = selected.get(code);
      if (previous === undefined) selected.set(code, security);
      else if (previous?.id !== security.id) selected.set(code, null);
    }
    const hasCatalogConflict = code => selected.get(code) === null ||
      (selected.get(code) === undefined && (unknownVenue.has(code) || oppositeVenue.has(code)));
    let referenceIssue, referencePending;
    if (reference !== undefined) {
      const { ars, usd } = reference || {};
      check(symbol(ars) && symbol(usd) && ars !== usd && selected.has(keyOf(ars, "ARS")) &&
        selected.has(keyOf(usd, "USD")), "Selección de referencia MEP inválida.");
      const arsKey = keyOf(ars, "ARS"), usdKey = keyOf(usd, "USD");
      const pesos = selected.get(arsKey), dollars = selected.get(usdKey);
      if (!pesos || !dollars) {
        referenceIssue = "El par MEP no tiene dos especies únicas a 24 h.";
        referencePending = !hasCatalogConflict(arsKey) && !hasCatalogConflict(usdKey);
      } else {
        const sameMep = pesos.securityMepId === dollars.id || dollars.securityMepId === pesos.id;
        const cable = pesos.securityCableId === dollars.id || dollars.securityCableId === pesos.id;
        // Some ONs and provincials expose only matching descriptions in Matriz.
        const byDescription = !pesos.securityMepId && !dollars.securityMepId && usd.endsWith("D") &&
          text(pesos.description) && pesos.description === dollars.description;
        if (cable || (!sameMep && !byDescription)) referenceIssue = "Matriz no identifica el par como pesos y USD MEP del mismo título.";
      }
    }
    const fresh = [...new Set([...selected.values()].flatMap(security => security && !curveSubscribed.has(security.id) ? [security.id] : []))];
    if (fresh.length) {
      check(typeof c.ms.dmaWebSocket?.addSubscription === "function", "Cotizaciones 24 h no disponibles.");
      c.ms.dmaWebSocket.addSubscription("md", fresh.map(id => "md." + id));
      fresh.forEach(id => curveSubscribed.add(id));
    }
    const cerCatalog = includeCerCatalog === true ? [...selected.values()].flatMap(security => {
      const instrument = curveInstrument(security, cerTickers);
      return instrument ? [instrument] : [];
    }) : undefined;
    return { connected: true, contextId: c.contextId, cerCatalog, referenceIssue, referencePending, quotes: Object.fromEntries([...selected].map(([code, security]) => {
      if (!security) return [code, { catalogConflict: hasCatalogConflict(code), issue: security === null ? "Especie 24 h ambigua"
        : unknownVenue.has(code) ? "Plaza USD MEP o cable sin confirmar" : "Especie 24 h fuera del catálogo" }];
      const instrument = descriptor(security);
      if (!instrument) return [code, { issue: "Especie 24 h fuera del catálogo" }];
      const value = quote(security, instrument);
      return [code, { instrumentId: instrument.id, value: value.last, reference: value.reference, at: value.tradedAt,
        factor: instrument.priceFactor, issue: value.issue }];
    })) };
  }
  async function curveHistory(c, params, op, selected, cerSelection) {
    const { from, to } = params, market = dailyMarket(c);
    check(Number.isSafeInteger(from) && Number.isSafeInteger(to) && from % DAY === 0 && to % DAY === 0 &&
      from >= Date.UTC(2026, 0, 1) && to < market.today && to >= from && to - from < 366 * DAY,
      "Período histórico inválido.");
    const entries = await Promise.all(selected.map(async ({ instrument }) => {
      const response = await readDailySeries(market, instrument.id, from, to, params.refresh === true, op, true);
      return [instrument.ticker, cerSelection ? { ...response, factor: instrument.priceFactor } : response];
    }));
    current(op);
    check(dailyMarket(context()).scope === market.scope, "Cambió el contexto de mercado.");
    const latest = new Map(curveCatalog(c, cerSelection).map(({ instrument }) => [instrument.ticker, instrument]));
    check(selected.every(({ instrument }) => {
      const next = latest.get(instrument.ticker);
      return next?.id === instrument.id && next.priceFactor === instrument.priceFactor && next.maturity === instrument.maturity;
    }), cerSelection ? "Cambió el catálogo CER. Volvé a actualizar el cierre." : "Cambió el catálogo de capitalizables. Volvé a actualizar el cierre.");
    return Object.fromEntries(entries);
  }
  // Matriz can publish a trade slightly ahead of the PC clock. Only Ratios
  // allows this skew, and never across a Buenos Aires market day boundary.
  const ratioClockSkewMs = 2000;
  function tradeTime(value, now, skewMs = 0) {
    const at = value instanceof Date ? value.getTime() : typeof value === "string" ? Date.parse(value) : NaN;
    if (!finite(at) || at > now + skewMs) return;
    if (at <= now || marketDate.format(at) === marketDate.format(now)) return at;
  }
  function resetQuoteDay(now) {
    if (quoteDayStart !== undefined && now >= quoteDayStart && now < quoteDayStart + DAY) return;
    quoteDayStart = Date.parse(marketDate.format(now) + "T00:00:00-03:00");
    sequences.clear();
    datedSequences.clear();
    lastTrades.clear();
    curveLastTrades.clear();
  }
  function quote(s, instrument, skewMs = 0) {
    const md = s.md || {}, book = s.book || {};
    const now = Date.now();
    resetQuoteDay(now);
    const tradedAt = tradeTime(md.lstdStr || md.lstd, now, skewMs);
    const ref = md.refdStr || md.refd;
    const referenceAt = ref instanceof Date ? ref.getTime() : typeof ref === "string" ? Date.parse(ref) : NaN;
    if (finite(md.seq)) {
      // A fresh book may carry the last trade from yesterday. Its sequence
      // still protects depth, but cannot raise today's dated-price watermark.
      const currentReference = positive(md.refp) && referenceAt <= now &&
        (referenceAt % DAY === 0 ? referenceAt === quoteDayStart - 3 * 3600000 : referenceAt >= quoteDayStart);
      const dated = tradedAt >= quoteDayStart || currentReference;
      if (md.seq < (sequences.get(s.id) ?? -Infinity) ||
        (dated && md.seq < (datedSequences.get(s.id) ?? -Infinity))) return { issue: "Esperando una secuencia de mercado actual." };
      sequences.set(s.id, md.seq);
      if (dated) datedSequences.set(s.id, md.seq);
    }
    const level = (side, size, index) => {
      // Matriz's best level lives in md; Book1..4 are the following four levels.
      const source = index === 0 ? md : book;
      const p = source[index === 0 ? side : side + "Book" + index], q = source[index === 0 ? size : size + "Book" + index];
      return positive(p) && positive(q) ? { price: p, size: q } : undefined;
    };
    const depth = Array.from({ length: 5 }, (_, i) => ({ bid: level("bid", "bsz", i), ask: level("ask", "asz", i) }));
    return { last: positive(md.lst) ? md.lst : undefined, bid: depth[0].bid, ask: depth[0].ask, depth,
      reference: positive(md.refp) ? md.refp : undefined,
      referenceDate: finite(referenceAt) && referenceAt <= now ? new Date(referenceAt).toISOString().slice(0, 10) : undefined,
      tradedAt,
      amountFactor: instrument.amountFactor, priceFactor: instrument.priceFactor };
  }
  function ratioQuote(security, instrument) {
    const value = quote(security, instrument, ratioClockSkewMs);
    if (value.issue) return value;
    const { last } = value;
    const previous = lastTrades.get(instrument.id);
    if (value.tradedAt === undefined && security.md?.lstdStr) value.tradedAt = tradeTime(security.md.lstd, Date.now(), ratioClockSkewMs);
    // Book updates can repeat the last price while omitting its trade time.
    if (last === previous?.last) value.tradedAt ??= previous?.tradedAt;
    if (last !== undefined && value.tradedAt !== undefined) {
      if (last !== previous?.last || value.tradedAt !== previous?.tradedAt) lastTrades.set(instrument.id, { last, tradedAt: value.tradedAt });
    } else if (previous) lastTrades.delete(instrument.id);
    return value;
  }
  function subscribeQuotes(c, instruments) {
    check(typeof c.ms.dmaWebSocket?.addSubscription === "function", "Las suscripciones de mercado todavía no están disponibles.");
    const fresh = instruments.filter(instrument => instrument && !subscribed.has(instrument.id));
    for (let start = 0; start < fresh.length; start += 100) {
      const batch = fresh.slice(start, start + 100);
      c.ms.dmaWebSocket.addSubscription("md", batch.map(({ id }) => "md." + id));
      const priced = batch.filter(instrument => !instrument.monitorOnly);
      if (priced.length) c.ms.dmaWebSocket.addSubscription("book", priced.map(({ id }) => "book." + id));
      batch.forEach(({ id }) => subscribed.add(id));
    }
  }
  function watchAlertQuotes(c, channel, ids, references = []) {
    const socket = c.ms.dmaWebSocket?.socket;
    check(socket?.readyState === 1 && typeof socket.addEventListener === "function" &&
      typeof socket.removeEventListener === "function", "Este sitio todavía no ofrece actualizaciones de puntas para las alertas.");
    check(Array.isArray(ids) && ids.length > 0 && ids.length <= 300 && new Set(ids).size === ids.length &&
      ids.every(id => text(id)), "Selección inválida para las alertas de ratios.");
    const selected = new Set(ids);
    check(Array.isArray(references) && references.length <= 100 && new Set(references).size === references.length &&
      references.every(id => selected.has(id)), "Referencias inválidas para las alertas de ratios.");
    const instruments = new Map();
    for (const security of c.ss.securities) {
      if (!selected.has(security?.id)) continue;
      const instrument = descriptor(security);
      if (instrument) instruments.set(instrument.id, instrument);
    }
    const wanted = new Set(instruments.keys());
    // Alert watches share the native subscriptions used by the table. A new
    // socket needs those topics even when the table's refresh is paused.
    subscribeQuotes(c, [...instruments.values()]);
    const lastSequence = new Map();
    let day;
    const publish = (at, quotes) => window.postMessage({ channel, kind: "ratioAlertQuotes", contextId: c.contextId, at, quotes }, location.origin);
    const positiveValue = value => positive(Number(value)) ? Number(value) : undefined;
    const level = (price, size) => price && size ? { price, size } : undefined;
    const stop = () => {
      socket.removeEventListener("message", message);
      socket.removeEventListener("close", end);
      if (alertWatches.get(channel) === stop) alertWatches.delete(channel);
    };
    const end = () => {
      stop();
      window.postMessage({ channel, kind: "ratioAlertEnded", contextId: c.contextId }, location.origin);
    };
    const message = event => {
      const raw = event.data;
      // Read only market-data frames from the socket Matriz already owns.
      if (typeof raw !== "string" || raw.length > 2000000 || !(raw.startsWith("M") || raw.startsWith('["M'))) return;
      try {
        const now = context();
        if (!now.connected || now.contextId !== c.contextId || now.ms.dmaWebSocket?.socket !== socket) { end(); return; }
        const at = Date.now(), today = marketDate.format(at), ticks = raw[0] === "[" ? JSON.parse(raw) : [raw], quotes = new Map();
        if (!Array.isArray(ticks)) return;
        if (day !== today) { day = today; lastSequence.clear(); }
        const flush = () => {
          if (!quotes.size) return;
          publish(at, [...quotes.values()]);
          quotes.clear();
        };
        for (const tick of ticks) {
          if (typeof tick !== "string" || tick[0] !== "M") continue;
          const fields = tick.slice(2).split("|", 8);
          if (fields.length < 6) continue;
          const [id, rawSeq, bsz, bid, ask, asz, last, trade] = fields;
          if (!wanted.has(id) || !/^\d+$/.test(rawSeq ?? "")) continue;
          const seq = Number(rawSeq);
          if (!Number.isSafeInteger(seq) || seq <= (lastSequence.get(id) ?? -1)) continue;
          lastSequence.set(id, seq);
          // A second tick for this same instrument may undo a short-lived book change.
          if (quotes.has(id)) flush();
          const tradedAt = Date.parse(trade);
          quotes.set(id, { id, seq, bid: level(positiveValue(bid), positiveValue(bsz)), ask: level(positiveValue(ask), positiveValue(asz)),
            ...(fields.length < 8 ? { bookOnly: true } : { last: positiveValue(last), tradedAt: finite(tradedAt) && tradedAt <= at ? tradedAt : undefined }) });
        }
        flush();
      } catch { /* A malformed frame does not affect Matriz or the last valid quote. */ }
    };
    alertWatches.get(channel)?.();
    alertWatches.set(channel, stop);
    socket.addEventListener("message", message);
    socket.addEventListener("close", end);
    // A reference can publish once a day. Its stored trade timestamp is usable,
    // unlike a cached top-of-book level with no market timestamp.
    const referenceIds = new Set(references.filter(id => wanted.has(id)));
    const at = Date.now();
    const referenceQuotes = c.ss.securities.flatMap(s => {
      if (!referenceIds.has(s?.id)) return [];
      const last = s.md?.lst, rawTime = s.md?.lstdStr || s.md?.lstd;
      const tradedAt = rawTime instanceof Date ? rawTime.getTime() : Date.parse(rawTime);
      return positive(last) && finite(tradedAt) && tradedAt <= at ? [{ id: s.id, last, tradedAt, referenceSeed: true }] : [];
    });
    if (referenceQuotes.length) publish(at, referenceQuotes);
  }
  async function lookup(ss, id, op) {
    let timer;
    try {
      return await Promise.race([ss.getSecurity(id), new Promise((_, reject) => {
        op.cancel = () => reject(new ReadError("Lectura de cotizaciones retirada."));
        timer = setTimeout(() => reject(new ReadError("La lectura de cotizaciones demoró demasiado. Volvé a intentarlo.")), 10000);
      })]);
    } finally { clearTimeout(timer); op.cancel = undefined; }
  }
  function retireQuoteRead(channel, id) {
    if (reading?.channel !== channel || (id !== undefined && reading.id !== id)) return;
    reading.cancel?.();
    reading = undefined;
  }
  window.addEventListener("message", async event => {
    const m = event.data;
    if (event.source !== window || !channels.has(m?.channel)) return;
    if (m.kind === "detach") {
      alertWatches.get(m.channel)?.();
      channels.delete(m.channel);
      retireQuoteRead(m.channel);
      if (!channels.size) resetQuoteState();
      return;
    }
    if (m.kind === "retire") {
      if (text(m.id)) {
        retired.add(m.id);
        if (retired.size > 1000) retired.delete(retired.values().next().value);
        retireQuoteRead(m.channel, m.id);
      }
      return;
    }
    if (m.kind !== "request" || !text(m.id)) return;
    const reply = payload => { if (channels.has(m.channel) && !retired.has(m.id)) window.postMessage({ channel: m.channel, kind: "response", id: m.id, ...payload }, location.origin); };
    let quoteRead;
    try {
      if (m.method === "optionDailyHistory") {
        check(location.origin === "https://matriz.cocos.xoms.com.ar", "Entre bases está disponible solo para usuarios de Cocos Pro.");
      }
      const daily = ["ratioDailyHistory", "curveHistory", "cerCurveHistory", "dollarFuturesHistory", "optionDailyHistory"].includes(m.method);
      check(daily || ["ratioContext", "ratioHistoryContext", "ratioSearch", "ratioQuotes", "ratioReferenceFactors", "ratioWatchAlerts", "curveMarket", "bondCurveMarket", "inflationCatalog", "curveSessionPrices"].includes(m.method), "Método no permitido por el lector de ratios.");
      const c = context(), p = m.params || {}, op = { channel: m.channel, id: m.id, contextId: c.contextId, deadline: Date.now() + (daily ? 20000 : 14000) };
      if (m.method === "curveSessionPrices") {
        reply({ result: curveSessionPrices(c, p, op) });
        return;
      }
      if (m.method === "inflationCatalog") {
        check(location.origin === "https://matriz.cocos.xoms.com.ar" && !document.hidden,
          "Conectá una cuenta activa en Matriz de Cocos Pro.");
        reply({ result: { contextId: c.contextId, fixed: curveCatalog(c).map(({ instrument }) => instrument),
          cer: curveCatalog(c, cerTickers).map(({ instrument }) => instrument) } });
        return;
      }
      if (m.method === "ratioHistoryContext") {
        reply({ result: { contextId: c.contextId } }); return;
      }
      if (m.method === "ratioContext") {
        check(typeof p.storageSalt === "string" && /^[a-f0-9]{64}$/.test(p.storageSalt), "Guardado local de ratios no disponible.");
        const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(JSON.stringify([p.storageSalt, location.origin, c.ms.profileStore.activeAccount])));
        current(op);
        reply({ result: { contextId: c.contextId, storageScope: Array.from(new Uint8Array(digest), b => b.toString(16).padStart(2, "0")).join(""), connected: c.connected } }); return;
      }
      if (m.method === "bondCurveMarket") {
        check(!document.hidden, "Lectura de bonos pausada.");
        const result = bondCurveMarket(c, p.species, p.reference, p.includeCerCatalog);
        current(op);
        reply({ result });
        return;
      }
      if (m.method === "dollarFuturesHistory") {
        reply({ result: await dollarFuturesHistory(c, p, op) });
        return;
      }
      if (m.method === "cerCurveHistory") {
        current(op);
        const offlineInflation = p.allowOffline === true && location.origin === "https://matriz.cocos.xoms.com.ar";
        check((c.connected || offlineInflation) && p.contextId === c.contextId && !document.hidden, "Cambió o se pausó la lectura de la curva CER.");
        check(Array.isArray(p.tickers) && p.tickers.length > 0 && p.tickers.length <= 4 &&
          p.tickers.every(ticker => cerTickers.has(ticker)) && new Set(p.tickers).size === p.tickers.length, "Selección histórica CER inválida.");
        const wanted = new Set(p.tickers);
        reply({ result: await curveHistory(c, p, op, curveCatalog(c, wanted), wanted) });
        return;
      }
      if (m.method === "curveMarket" || m.method === "curveHistory") {
        const history = m.method === "curveHistory", tickers = p.tickers;
        const ticker = value => typeof value === "string" && /^[A-Z][A-Z0-9]{1,15}$/.test(value);
        const catalog = curveCatalog(c);
        if (history) {
          current(op);
          check(p.contextId === c.contextId && !document.hidden, "Cambió o se pausó la lectura de la curva.");
          check(Array.isArray(p.instruments) && p.instruments.length > 0 && p.instruments.length <= 4 &&
            p.instruments.every(item => ticker(item?.ticker) && text(item.id)), "Selección histórica de capitalizables inválida.");
          const byTicker = new Map(catalog.map(entry => [entry.instrument.ticker, entry]));
          const selected = p.instruments.map(expected => {
            const item = byTicker.get(expected.ticker);
            check(item?.instrument.id === expected.id && item.instrument.priceFactor === expected.priceFactor &&
              item.instrument.maturity === expected.maturity, "Cambió el catálogo de capitalizables. Volvé a actualizar el cierre.");
            return item;
          });
          reply({ result: await curveHistory(c, p, op, selected) });
        } else {
          check(Array.isArray(tickers) && tickers.length <= 80 && tickers.every(ticker), "Selección de capitalizables inválida.");
          const wanted = new Set(tickers);
          const quotes = curveQuotes(c, catalog.filter(({ instrument }) => wanted.has(instrument.ticker)));
          current(op);
          reply({ result: { contextId: c.contextId, catalog: catalog.map(({ instrument }) => instrument), quotes } });
        }
        return;
      }
      check(p.contextId === c.contextId, "Cambió la cuenta o conexión. Esperá la actualización de ratios.");
      if (m.method === "ratioWatchAlerts") {
        check(c.connected, "Mercado desconectado.");
        watchAlertQuotes(c, m.channel, p.ids, p.references);
        reply({ result: true }); return;
      }
      if (m.method === "optionDailyHistory") { reply({ result: await optionDailyHistory(c, p, op) }); return; }
      if (daily) { reply({ result: await ratioDailyHistory(c, p, op) }); return; }
      if (m.method === "ratioSearch") {
        check(typeof p.query === "string" && p.query.length <= 60, "Búsqueda de instrumento inválida.");
        const query = key(p.query).normalize("NFD").replace(/[\u0300-\u036f]/g, "");
        const result = query ? c.ss.securities.map(searchableInstrument).filter(s => s && (key(s.symbol).normalize("NFD").replace(/[\u0300-\u036f]/g, "").includes(query) || s.id === "rx_DDF_DLR_SPOT" && "DOLAR OFICIAL DOLAR USA DLR/SPOT".includes(query)))
          .sort((a, b) => Number(key(b.symbol) === query) - Number(key(a.symbol) === query) || a.symbol.localeCompare(b.symbol) || a.id.localeCompare(b.id)).slice(0, 60) : [];
        current(op); reply({ result }); return;
      }
      if (m.method === "ratioReferenceFactors") {
        check(Array.isArray(p.ids) && p.ids.length > 0 && p.ids.length <= 600 && new Set(p.ids).size === p.ids.length &&
          p.ids.every(id => text(id)), "Selección de referencias de Ratios inválida.");
        const wanted = new Set(p.ids);
        const result = Object.fromEntries(c.ss.securities.flatMap(s => {
          if (!wanted.has(s?.id)) return [];
          const instrument = descriptor(s);
          return instrument?.priceFactor === undefined ? [] : [[instrument.id, instrument.priceFactor]];
        }));
        current(op); reply({ result }); return;
      }
      check(!reading, "Hay una lectura de cotizaciones pendiente.");
      check(Array.isArray(p.ids) && p.ids.length > 0 && p.ids.length <= 100 && new Set(p.ids).size === p.ids.length && p.ids.every(id => text(id)), "Selección de cotizaciones inválida (hasta 100 por lote).");
      quoteRead = reading = op;
      const instruments = {};
      if (!c.connected) {
        p.ids.forEach(id => { instruments[id] = { issue: "Mercado desconectado." }; });
      } else {
        const wanted = new Set(p.ids), catalog = new Map();
        for (const security of c.ss.securities) {
          const id = security?.id;
          if (wanted.has(id)) catalog.set(id, security);
        }
        subscribeQuotes(c, p.ids.map(id => descriptor(catalog.get(id))));
        for (const id of p.ids) {
          current(op);
          const s = descriptor(catalog.get(id)) ? await lookup(c.ss, id, op) : undefined;
          current(op);
          const instrument = s?.id === id && descriptor(s);
          if (instrument) instruments[id] = ratioQuote(s, instrument);
          else {
            lastTrades.delete(id);
            instruments[id] = { issue: "Instrumento no disponible en el catálogo." };
          }
        }
      }
      current(op); reply({ result: { contextId: c.contextId, instruments } });
    } catch (error) { reply({ error: error instanceof ReadError ? error.message : "No se pudo leer el mercado de ratios. Volvé a intentarlo." }); }
    finally { if (reading === quoteRead) reading = undefined; }
  });
  window.__chuchotrizRatioOperations = { attach(next) { if (text(next) && channels.size < 8) channels.add(next); } };
})();
