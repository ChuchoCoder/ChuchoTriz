// Reads the same account report as Matriz. Raw events and account identifiers stay in the page.
(() => {
  const channel = document.currentScript?.dataset.channel;
  if (!channel) return;
  if (window.__chuchotrizOptionsExecutionsReader) {
    window.__chuchotrizOptionsExecutionsReader.attach(channel);
    return;
  }

  const channels = new Map([[channel, null]]);
  const intradaySnapshots = new Map();
  let quoteConnection;
  const subscribedQuotes = new Set();
  const contextChanged = "Cambió la cuenta o la sesión de Matriz. Volvé a cargar las operaciones.";
  let previousContext, contextId, pendingPositionReads = 0;
  class ExecutionReadError extends Error {}
  const check = (condition, message) => { if (!condition) throw new ExecutionReadError(message); };

  function context(allowStartup = false) {
    const ms = window.mainStore, profile = ms?.profileStore;
    const events = ms?.orderEventStore, securities = ms?.securityStore;
    const signedIn = typeof profile?.activeAccount === "string" && profile.activeAccount;
    const available = typeof events?.getOrderEventsForAccountReport === "function" && typeof securities?.getSecurity === "function";
    if (allowStartup && (!signedIn || !available)) return;
    check(signedIn, "Iniciá sesión en Matriz para consultar las operaciones.");
    check(available, "El reporte de operaciones de Matriz todavía no está disponible.");
    const current = [ms, profile, profile.activeAccount, events, securities];
    if (!previousContext || current.some((value, index) => value !== previousContext[index])) {
      previousContext = current;
      contextId = crypto.randomUUID();
    }
    return { account: profile.activeAccount, events, securities, contextId };
  }

  const numeric = value => typeof value === "number" || (typeof value === "string" && /^\d+(?:\.\d+)?$/.test(value))
    ? Number(value) : NaN;
  const marketDate = new Intl.DateTimeFormat("en-CA", {
    timeZone: "America/Argentina/Buenos_Aires", year: "numeric", month: "2-digit", day: "2-digit",
  });
  const positive = value => typeof value === "number" && Number.isFinite(value) && value > 0;
  const text = value => typeof value === "string" && value.length > 0 && value.length <= 160 && !/[\u0000-\u001f\u007f]/.test(value);
  const zonedTime = value => typeof value === "string" && /(?:Z|[+-]\d{2}:?\d{2})$/i.test(value) ? Date.parse(value) : NaN;
  const spotLine = fix => typeof fix === "string" ? /^(MERV - [A-Z0-9]+ - [A-Z0-9.]+) - (?:CI|24hs|48hs)$/.exec(fix)?.[1] : undefined;
  const positionKinds = new Set(["STOCK", "CEDEAR", "BOND", "LETTER_NOTE", "STOCK_OPTION_CALL", "STOCK_OPTION_PUT"]);
  const quantity = value => Number.isFinite(value) && Math.abs(value) <= 1e12;
  const sameQuantity = (a, b) => quantity(a) && quantity(b) &&
    Math.abs(a - b) <= Math.max(1e-9, 8 * Number.EPSILON * Math.max(Math.abs(a), Math.abs(b)));

  function intradayClock(value) {
    if (!positive(value) || value > 8640000000000000 || typeof performance === "undefined") return Date.now;
    // Matriz runs in the page's JavaScript world. The extension supplies the wall clock for this read.
    const start = performance.now();
    return () => value + Math.max(0, performance.now() - start);
  }

  function spotFamilies(security) {
    if (security?.marketId !== "bm" || !/^(ES|EM|DB|DY)/.test(security.cfiCode)) return [];
    const families = [];
    const isin = security.refData?.isin;
    if (typeof isin === "string" && /^[A-Z]{2}[A-Z0-9]{9}[0-9]$/.test(isin)) families.push(isin);
    const fix = spotLine(security.fixSymbol);
    if (fix) families.push(fix);
    return families;
  }

  function positionIdentity(security) {
    if (security?.marketId !== "bm" || !text(security.fixSymbol)) return;
    const symbol = security.fixSymbol, root = spotLine(symbol);
    if (root && /^ES/.test(security.cfiCode)) return { kinds: ["STOCK"], root, symbol };
    if (root && /^EM/.test(security.cfiCode)) return { kinds: ["CEDEAR"], root, symbol };
    if (root && /^(DB|DY)/.test(security.cfiCode)) return { kinds: ["BOND", "LETTER_NOTE"], root, symbol };
    if (/^OC/.test(security.cfiCode)) return { kinds: ["STOCK_OPTION_CALL"], symbol };
    if (/^OP/.test(security.cfiCode)) return { kinds: ["STOCK_OPTION_PUT"], symbol };
  }

  function indexPositions(report) {
    const index = new Map(), visited = new Set(), opaqueKinds = new Set();
    let size = 0;
    for (const type of report.types) {
      const kind = type?.type;
      if (!positionKinds.has(kind)) continue;
      if (visited.has(kind) || !Array.isArray(type.securitiesDetailed) || type.securitiesDetailed.length > 10000) return;
      visited.add(kind);
      for (const item of type.securitiesDetailed) {
        const rows = item?.detailedPositions;
        if (!Array.isArray(rows) || (size += 1 + rows.length) > 10000) return;
        for (const row of rows) {
          const symbol = row?.tradingSymbol;
          const line = text(symbol) ? kind.startsWith("STOCK_OPTION") ? symbol : spotLine(symbol) : undefined;
          if (!line) {
            if ([row?.totalInitialSize, row?.totalCurrentSize, row?.buyFilledSize, row?.sellFilledSize].some(value => value !== 0)) opaqueKinds.add(kind);
            continue;
          }
          const key = JSON.stringify([kind, line]);
          const items = index.get(key) ?? new Set();
          items.add(item);
          index.set(key, items);
        }
      }
    }
    return { index, opaqueKinds };
  }

  function linkedSpotLines(catalog) {
    const byId = new Map(), byIsin = new Map(), links = new Map(), rows = [];
    const link = (a, b) => {
      if (!a || !b || a === b) return;
      for (const [from, to] of [[a, b], [b, a]]) {
        const neighbors = links.get(from) ?? new Set();
        neighbors.add(to);
        links.set(from, neighbors);
      }
    };
    for (const security of catalog ?? []) {
      if (security?.marketId !== "bm" || !text(security.id) || !/^(ES|EM|DB|DY)/.test(security.cfiCode)) continue;
      const root = spotLine(security.fixSymbol);
      if (!root) continue;
      byId.set(security.id, root);
      const isin = security.refData?.isin;
      if (typeof isin === "string" && /^[A-Z]{2}[A-Z0-9]{9}[0-9]$/.test(isin)) {
        link(root, byIsin.get(isin));
        byIsin.set(isin, root);
      }
      rows.push({ root, mep: security.securityMepId, cable: security.securityCableId });
    }
    for (const { root, mep, cable } of rows) {
      link(root, byId.get(mep));
      link(root, byId.get(cable));
    }
    return links;
  }

  function hasLinkedPosition(index, links, kinds, root) {
    const visited = new Set([root]);
    const pending = [root];
    for (let i = 0; i < pending.length; i++) {
      for (const other of links.get(pending[i]) ?? []) {
        if (visited.has(other)) continue;
        visited.add(other);
        pending.push(other);
        for (const kind of kinds) {
          const candidates = index.get(JSON.stringify([kind, other])) ?? [];
          for (const item of candidates) {
            if (item.detailedPositions.some(row => spotLine(row.tradingSymbol) === other &&
              [row.totalInitialSize, row.totalCurrentSize, row.buyFilledSize, row.sellFilledSize].some(value => value !== 0))) return true;
          }
        }
      }
    }
    return false;
  }

  function reconstructOpening(index, identity, fills, reportedAt, lastFillAt) {
    if (reportedAt < lastFillAt) return;
    const { kinds, root, symbol } = identity;
    const candidates = kinds.flatMap(kind => [...index.get(JSON.stringify([kind, root ?? symbol])) ?? []]);
    if (candidates.length !== 1) return;
    const item = candidates[0];
    let current = 0, prior = 0, net = 0;
    const positions = new Map();
    const effectiveSymbol = row => {
      if (!root || row.settlType === undefined) return row.tradingSymbol;
      const suffix = ["CI", "24hs", "48hs"][row.settlType];
      return suffix && `${root} - ${suffix}`;
    };
    for (const row of item.detailedPositions) {
      if (root ? spotLine(row.tradingSymbol) !== root : row.tradingSymbol !== symbol) return;
      const { totalCurrentSize: c, totalInitialSize: i, totalFilledSize: f, buyFilledSize: b, sellFilledSize: s } = row;
      if (![c, i, f, b, s].every(quantity) || b < 0 || !sameQuantity(b - Math.abs(s), f) || !sameQuantity(i + f, c)) return;
      current += c; prior += i; net += f;
      const line = effectiveSymbol(row);
      if (!line) {
        if ([c, i, f, b, s].some(value => value !== 0)) return;
        continue;
      }
      const position = positions.get(line) ?? { quantity: 0, current: 0, bought: 0, sold: 0, reportedAt };
      position.quantity += i; position.current += c; position.bought += b; position.sold += Math.abs(s);
      positions.set(line, position);
    }
    let executedBuys = 0, executedSells = 0;
    for (const fill of fills) {
      if (fill.quantity > 0) executedBuys += fill.quantity;
      else executedSells -= fill.quantity;
    }
    const opening = positions.get(symbol);
    if (!opening || !sameQuantity(current, item.instrumentCurrentSize) || !sameQuantity(prior, item.instrumentInitialSize) ||
      !sameQuantity(net, item.instrumentFilledSize) || !sameQuantity(prior + net, current) ||
      !sameQuantity(opening.bought, executedBuys) || !sameQuantity(opening.sold, executedSells) ||
      !sameQuantity(opening.current - executedBuys + executedSells, opening.quantity)) return;
    for (const position of positions.values()) {
      if (![position.quantity, position.current, position.bought, position.sold].every(quantity)) return;
      const normalized = Number(position.quantity.toFixed(8));
      if (!sameQuantity(normalized, position.quantity)) return;
      position.quantity = normalized;
    }
    const otherPositions = root ? [...positions].flatMap(([line, position]) => {
      const settlement = { CI: "1", "24hs": "2", "48hs": "3" }[line.slice(root.length + 3)];
      return line !== symbol && settlement ? [{ ...position, settlement }] : [];
    }) : [];
    return otherPositions.length ? { ...opening, otherPositions } : opening;
  }

  async function projectOpenings(groups, catalog, day, now, account, assertCurrent, remainingTime) {
    const eligible = groups.filter(group => group.position && !group.issue && group.fills.length && positive(group.instrument.factor));
    if (!eligible.length) return new Map();
    const unavailable = "No se pudo verificar la tenencia de Matriz para reconstruir los saldos.";
    let timer;
    try {
      const { portfolioStore: portfolio, profileStore: profile } = window.mainStore;
      const read = portfolio && Object.getPrototypeOf(portfolio)?.getDetailedPositionReport;
      const Report = portfolio?.detailedPositionReport?.constructor;
      if (pendingPositionReads >= 2 || typeof read !== "function" || read !== portfolio.getDetailedPositionReport ||
        typeof Report !== "function" || Report === Object) return unavailable;
      const budget = Math.min(4500, remainingTime() - 500);
      if (budget <= 0) return unavailable;
      const collateral = profile.context?.riskDetailedCollateralEnabled;
      // The native read mutates its receiver. Keep each timed or retired read away from the visible portfolio.
      const receiver = { detailedPositionReport: new Report(), setSecurityToDetailPosition() {} };
      pendingPositionReads++;
      const nativeRead = Promise.resolve().then(() => {
        assertCurrent();
        return read.call(receiver, account, collateral);
      }).finally(() => { pendingPositionReads--; });
      const report = await Promise.race([
        nativeRead,
        new Promise(resolve => { timer = setTimeout(() => resolve(), budget); }),
      ]);
      assertCurrent();
      if (!report || portfolio !== window.mainStore.portfolioStore || profile.context?.riskDetailedCollateralEnabled !== collateral ||
        report !== receiver.detailedPositionReport || !Array.isArray(report.types) || report.types.length > 50) return unavailable;
      const reportedAt = Date.prototype.getTime.call(report.lastCalculation);
      if (!positive(reportedAt) || marketDate.format(reportedAt) !== day || reportedAt > now() + 2000) return unavailable;
      const positions = indexPositions(report);
      if (!positions) return unavailable;
      const { index, opaqueKinds } = positions;
      const links = eligible.some(group => group.position.root) ? linkedSpotLines([
        ...catalog, ...eligible.map(group => group.nativeSecurity),
      ]) : new Map();
      return new Map(eligible.flatMap(({ fills, position, instrument, lastFillAt }) => {
        if (position.kinds.some(kind => opaqueKinds.has(kind))) return [];
        if (position.root && hasLinkedPosition(index, links, position.kinds, position.root)) return [];
        const opening = reconstructOpening(index, position, fills, reportedAt, lastFillAt);
        return opening ? [[instrument.id, opening]] : [];
      }));
    } catch {
      return unavailable;
    } finally {
      clearTimeout(timer);
    }
  }

  function intradayInstrument(id, security, relatedCurrency, underlying) {
    if (security?.id !== id || security.isProduct || security.isPortfolio || !text(security.symbolStr)) return { id, label: "Instrumento sin identificar" };
    const { cfiCode = "" } = security;
    const ref = security.refData ?? {};
    const spot = /^(ES|EM|DB|DY)/.test(cfiCode);
    const option = /^O[CP]/.test(cfiCode);
    const future = ["bm", "rx"].includes(security.marketId) && /^F[A-Z]{5}$/.test(cfiCode);
    const underlyingCfi = underlying?.id === security.underlying && underlying?.marketId === "bm" &&
      !underlying.isProduct && !underlying.isPortfolio ? underlying.cfiCode : undefined;
    const publicUnderlying = underlyingCfi === "DBXXXX" || underlyingCfi === "DYXTXR";
    const multiplication = spot || option ? [ref.totalAmountFactor, ref.contractMultiplier, option ? ref.roundLot : 1] :
      future ? [[ref.totalAmountFactor, ref.priceConvertionFactor, ref.PriceConvertionFactor, ref.factor].find(positive),
        [ref.contractMultiplier, ref.ContractMultiplier].find(positive)] : [];
    const amount = multiplication.length && multiplication.every(positive) ? multiplication.reduce((a, b) => a * b, 1) : undefined;
    let currency = security.currency;
    if (currency === "USD" && spot && security.marketId === "bm") {
      // Matriz can use USD for the cable venue. Use native relations when present.
      if (relatedCurrency !== undefined) currency = relatedCurrency;
      else if (/C(?:\s*\(?CI\)?|\s+24\s*h\w*)?$/i.test(security.symbolStr.trim())) currency = undefined;
    }
    return {
      id, label: security.symbolStr,
      ticker: spot && security.marketId === "bm" ? spotLine(security.fixSymbol)?.split(" - ").at(-1) : undefined,
      market: text(security.marketId) ? security.marketId : undefined,
      cfi: /^[A-Z]{6}$/.test(cfiCode) ? cfiCode : undefined,
      underlyingCfi: (security.marketId === "rx" && future && publicUnderlying || security.marketId === "bm" && option &&
        (publicUnderlying || /^(ES|EM)[A-Z]{4}$/.test(underlyingCfi ?? ""))) ? underlyingCfi : undefined,
      settlement: text(security.settlementType) ? security.settlementType : undefined,
      currency: ["ARS", "USD", "EXT"].includes(currency) ? currency : undefined,
      factor: positive(amount) ? amount : undefined,
    };
  }

  function fifoFills(fills) {
    const byTime = new Map();
    for (const fill of fills) {
      const ties = byTime.get(fill.timestamp) ?? [];
      ties.push(fill);
      byTime.set(fill.timestamp, ties);
    }
    const sequence = new Map();
    for (const ties of byTime.values()) {
      const first = ties[0];
      if (ties.length < 2 || !first.order || !ties.every(fill => fill.order === first.order &&
        fill.clientOrder === first.clientOrder && Math.sign(fill.quantity) === Math.sign(first.quantity) &&
        positive(fill.cumulative) && fill.cumulative >= Math.abs(fill.quantity))) continue;
      ties.sort((a, b) => a.cumulative - b.cumulative);
      if (ties.some((fill, i) => i && (fill.cumulative <= ties[i - 1].cumulative ||
        !sameQuantity(ties[i - 1].cumulative + Math.abs(fill.quantity), fill.cumulative)))) continue;
      ties.forEach((fill, i) => sequence.set(fill.id, i));
    }
    return fills.map(({ id, timestamp, quantity, price }) => ({ id, timestamp, quantity, price, fifoSequence: sequence.get(id) }));
  }

  function intradayMark(security, day, now, lastFillAt, fills) {
    const md = security?.md;
    const at = [md?.lstdStr, md?.lstd].map(value => value instanceof Date ? value.getTime() : zonedTime(value)).find(Number.isFinite);
    if (!positive(md?.lst) || at === undefined || at > now || marketDate.format(at) !== day) return {};
    if (at >= lastFillAt) return { last: md.lst, lastAt: at };
    // A fill can corroborate the quoted price at a later time without substituting a different price.
    const latest = fills.filter(fill => fill.timestamp === lastFillAt);
    if (lastFillAt <= now && lastFillAt - at <= 1000 && latest.length && latest.every(fill => fill.price === md.lst)) {
      return { last: md.lst, lastAt: lastFillAt, lastSource: "execution" };
    }
    return {};
  }

  function intradayMarks(channel, params, current) {
    const snapshot = intradaySnapshots.get(channel);
    const ids = params.markIds;
    check(snapshot?.contextId === current.contextId && snapshot.day === params.day &&
      Array.isArray(ids) && ids.length <= 200 && ids.every(id => snapshot.sources.has(id)),
    "El reporte de cotizaciones ya no está disponible.");
    const ms = window.mainStore, socket = ms?.dmaWebSocket;
    const connected = !!ms?.webSocketConnectionStatus;
    const connection = [socket, socket?.socket, connected];
    if (!quoteConnection || connection.some((value, index) => value !== quoteConnection[index])) {
      quoteConnection = connection;
      subscribedQuotes.clear();
    }
    const fresh = [...new Set(ids)].filter(id => !subscribedQuotes.has(id));
    if (connected && fresh.length && typeof socket?.addSubscription === "function") {
      try {
        socket.addSubscription("md", fresh.map(id => "md." + id));
        fresh.forEach(id => subscribedQuotes.add(id));
      } catch { /* A disconnected feed can be retried on the next context check. */ }
    }
    const now = intradayClock(params.readAt)();
    return ids.flatMap(id => {
      const source = snapshot.sources.get(id);
      const live = current.securities.findSecurityFromId?.(id);
      const mark = intradayMark(live?.id === id ? live : source.nativeSecurity, snapshot.day, now, source.lastFillAt, source.latestFills);
      return mark.last === undefined ? [] : [{ id, ...mark }];
    });
  }

  function validCumulative({ cumulative, quantity }) {
    return positive(cumulative) && cumulative >= Math.abs(quantity);
  }

  function orderProgressKey(fill) {
    return fill.order && validCumulative(fill) ? JSON.stringify([fill.order, fill.cumulative]) : undefined;
  }

  function fillDifferences(prior, fill) {
    return [
      prior.timestamp !== fill.timestamp && "fecha",
      Math.sign(prior.quantity) !== Math.sign(fill.quantity) && "lado",
      Math.abs(prior.quantity) !== Math.abs(fill.quantity) && "cantidad",
      prior.price !== fill.price && "precio",
    ].filter(Boolean);
  }

  function distinctReplacementFills(fills, replacementProgress, issues) {
    if (!replacementProgress?.size) return fills;
    const byProgress = new Map(), duplicates = new Set();
    for (const fill of fills) {
      const progress = orderProgressKey(fill);
      if (!replacementProgress.has(progress)) continue;
      const copies = byProgress.get(progress) ?? new Map();
      byProgress.set(progress, copies);
      const terms = JSON.stringify([fill.timestamp, fill.quantity, fill.price]);
      const prior = copies.get(terms);
      if (!prior) {
        if (copies.size) {
          const differences = fillDifferences(copies.values().next().value, fill);
          issues.add(`Hay ejecuciones de una orden reemplazada con el mismo acumulado y diferencias en ${differences.join(", ")}.`);
        }
        copies.set(terms, fill);
      } else if (prior.replaced && !fill.replaced) {
        duplicates.add(prior);
        copies.set(terms, fill);
      } else {
        duplicates.add(fill);
      }
    }
    return fills.filter(fill => !duplicates.has(fill));
  }

  function flagAmbiguousReplacementFills(fills, issues) {
    const fromReplacement = fill => fill.replaced || fill.alsoReportedAsReplaced;
    if (!fills.some(fromReplacement)) return;
    const byTerms = new Map();
    for (const fill of fills) {
      const terms = JSON.stringify([fill.timestamp, fill.quantity, fill.price]);
      const copies = byTerms.get(terms) ?? [];
      copies.push(fill);
      byTerms.set(terms, copies);
    }
    for (const copies of byTerms.values()) {
      if (copies.length < 2 || !copies.some(fromReplacement)) continue;
      if (copies.some(fill => !fill.order)) {
        issues.add("Falta el identificador de orden para distinguir una posible copia de una ejecución con estado 5.");
      }
      const byOrder = new Map();
      for (const fill of copies) {
        if (!fill.order) continue;
        const order = byOrder.get(fill.order) ?? { count: 0, replaced: false, missingCumulative: false };
        order.count++;
        order.replaced ||= fromReplacement(fill);
        order.missingCumulative ||= !validCumulative(fill);
        byOrder.set(fill.order, order);
      }
      if ([...byOrder.values()].some(order => order.count > 1 && order.replaced && order.missingCumulative)) {
        issues.add("Falta una cantidad acumulada válida para distinguir una posible copia de una ejecución con estado 5.");
      }
    }
  }

  async function projectIntraday(report, { account, securities }, day, now, assertCurrent, remainingTime, chartId) {
    const events = Array.isArray(report) ? report : report?.orderEvents;
    check(Array.isArray(events) && events.length <= 50000 && !report?.nextTime,
      "Matriz devolvió un reporte incompleto o fuera del límite de lectura.");
    const executionCutoff = Math.floor(now());
    const executions = new Map(), excluded = new Set(), rows = [];
    let unmatched = 0;
    for (const event of events) {
      if (event?.eventSubtype !== "execution_report" || !["F", "G", "H"].includes(event.execType)) continue;
      if (text(event.account) && event.account !== account) continue;
      const timestamp = zonedTime(event.transactTime);
      if (Number.isFinite(timestamp) && marketDate.format(timestamp) !== day) continue;
      const id = event.securityId;
      if (event.account !== account || !text(id)) { unmatched++; continue; }
      if (excluded.has(id)) continue;
      let group = executions.get(id);
      if (!group) {
        const cached = securities.findSecurityFromId?.(id);
        const native = cached?.id === id ? cached : undefined;
        if (native?.cfiCode === "RPXXXX") {
          excluded.add(id);
          continue;
        }
        check(executions.size < 200, "El reporte supera los 200 instrumentos admitidos en esta vista.");
        group = { fills: [], lastFillAt: 0, issues: new Set(), security: native };
        executions.set(id, group);
      }
      rows.push({ event, timestamp, group });
    }
    // Resolve instrument class before IDs enter the shared deduplication index.
    const entries = [...executions];
    for (let offset = 0; offset < entries.length; offset += 8) {
      assertCurrent();
      await Promise.all(entries.slice(offset, offset + 8).map(async ([id, group]) => {
        group.security ??= await securities.getSecurity(id).catch(() => undefined);
        assertCurrent();
        if (group.security?.id === id && group.security.cfiCode === "RPXXXX") executions.delete(id);
      }));
    }
    const seen = new Map();
    for (const { event, timestamp, group } of rows) {
      if (!executions.has(event.securityId)) continue;
      if (event.execType !== "F") {
        group.issues.add(event.execType === "G" ? "Hay una ejecución corregida. Revisá el reporte en Matriz."
          : "Hay una ejecución anulada. Revisá el reporte en Matriz.");
        continue;
      }
      const fillId = Number.isSafeInteger(event.id) || text(event.id) ? String(event.id) : undefined;
      const side = String(event.side), quantity = numeric(event.lastQty), price = numeric(event.lastPx);
      const status = String(event.ordStatus), validStatus = ["1", "2", "5"].includes(status);
      const validSide = ["1", "2"].includes(side), validTime = Number.isFinite(timestamp);
      const futureTime = validTime && timestamp > executionCutoff;
      if (!fillId || !validSide || !positive(quantity) || !positive(price) || !validTime || futureTime || !validStatus) {
        const problems = [
          !fillId && "Identificador de ejecución inválido o ausente.",
          !validTime && (event.transactTime == null || event.transactTime === ""
            ? "Falta la fecha de ejecución." : "Fecha de ejecución inválida o sin zona horaria."),
          futureTime && "Fecha de ejecución posterior a la lectura del reporte.",
          !validSide && "Lado de ejecución inválido.",
          !positive(quantity) && "Cantidad ejecutada inválida.",
          !positive(price) && "Precio de ejecución inválido.",
          !validStatus && (event.ordStatus == null || status === "" ? "Falta el estado de la orden."
            : `Estado de orden${/^[0-9A-Z]$/.test(status) ? ` ${status}` : ""} no admitido para una ejecución.`),
        ];
        for (const problem of problems) if (problem) group.issues.add(problem);
        continue;
      }
      const signedQuantity = side === "1" ? quantity : -quantity;
      const order = text(event.orderId) || Number.isSafeInteger(event.orderId) ? String(event.orderId) : undefined;
      const clientOrder = text(event.clOrdId) ? event.clOrdId : undefined;
      const cum = numeric(event.cumQty);
      const cumulative = Number.isFinite(cum) ? cum : undefined;
      const fill = { id: seen.size, timestamp, quantity: signedQuantity, price, order, clientOrder, cumulative, replaced: status === "5" };
      const progress = fill.replaced ? orderProgressKey(fill) : undefined;
      const prior = seen.get(fillId);
      if (prior) {
        const differences = fillDifferences(prior.fill, fill);
        if (prior.group !== group) differences.push("instrumento");
        if (prior.fill.order !== order) differences.push("orden");
        if (prior.fill.cumulative !== cumulative) differences.push("cantidad acumulada");
        const replacementCopy = (fill.replaced || prior.fill.replaced) && orderProgressKey(fill) !== undefined;
        if (!replacementCopy && prior.fill.clientOrder !== clientOrder) differences.push("identificador de orden cliente");
        if (differences.length) {
          const reason = `El mismo identificador de ejecución tiene diferencias en ${differences.join(", ")}.`;
          group.issues.add(reason);
          prior.group.issues.add(reason);
        } else {
          if (progress) (group.replacementProgress ??= new Set()).add(progress);
          if (fill.replaced || prior.fill.replaced) prior.fill.alsoReportedAsReplaced = true;
          if (prior.fill.replaced && !fill.replaced) Object.assign(prior.fill, { replaced: false, clientOrder });
        }
        continue;
      }
      if (progress) (group.replacementProgress ??= new Set()).add(progress);
      seen.set(fillId, { fill, group });
      group.fills.push(fill);
      group.lastFillAt = Math.max(group.lastFillAt, timestamp);
    }
    const related = new Map();
    const advertised = securities.securities;
    const catalog = Array.isArray(advertised) && advertised.length <= 30000 && executions.size ? advertised : [];
    if (catalog.length) {
      for (const source of catalog) {
        if (source?.currency !== "ARS" || source.marketId !== "bm") continue;
        for (const [id, currency] of [[source.securityMepId, "USD"], [source.securityCableId, "EXT"]]) {
          if (!executions.has(id)) continue;
          const old = related.get(id);
          related.set(id, { currency: old && old.currency !== currency ? null : currency,
            families: [...new Set([...(old?.families ?? []), ...spotFamilies(source)])] });
        }
      }
    }
    const groups = [];
    let optionUnderlyings;
    function readUnderlying(security) {
      const option = security?.marketId === "bm" && /^O[CP]/.test(security.cfiCode);
      if ((!option && security?.marketId !== "rx") || !text(security.underlying)) return;
      const cached = securities.findSecurityFromId?.(security.underlying);
      if (!option || cached?.id === security.underlying &&
        (cached.isProduct || cached.isPortfolio || cached.marketId && (cached.marketId !== "bm" || cached.cfiCode))) return cached;
      if (!optionUnderlyings) {
        const listed = securities.underlyingsForMatrix;
        optionUnderlyings = new Map();
        if (Array.isArray(listed) && listed.length <= 2000) for (const item of listed) {
          if (text(item?.id)) optionUnderlyings.set(item.id, optionUnderlyings.has(item.id) ? undefined : item);
        }
      }
      return optionUnderlyings.get(security.underlying);
    }
    for (const [id, group] of executions) {
      const security = group.security;
      const relation = related.get(id);
      const families = security?.id === id ? [...new Set([...(relation?.families ?? []), ...spotFamilies(security)])] : [];
      const nativeSecurity = security?.id === id ? security : undefined;
      const underlying = readUnderlying(nativeSecurity);
      flagAmbiguousReplacementFills(group.fills, group.issues);
      const fills = distinctReplacementFills(group.fills, group.replacementProgress, group.issues);
      const issue = group.issues.size ? [...group.issues].join(" ") : undefined;
      groups.push({ fills, issue, families, nativeSecurity, position: positionIdentity(nativeSecurity), lastFillAt: group.lastFillAt,
        instrument: intradayInstrument(id, security, relation?.currency, underlying) });
    }
    const familyDomains = new Map(), symbolCounts = new Map();
    for (const { families, position, instrument } of groups) {
      if (position) symbolCounts.set(position.symbol, (symbolCounts.get(position.symbol) ?? 0) + 1);
      const domain = position?.root && instrument.currency ? JSON.stringify([position.root, instrument.currency]) : instrument.id;
      for (const family of families) {
        const domains = familyDomains.get(family) ?? new Set();
        domains.add(domain);
        familyDomains.set(family, domains);
      }
    }
    const classified = groups.map(({ families, ...group }) => {
      if (symbolCounts.get(group.position?.symbol) > 1 || families.some(family => familyDomains.get(family).size > 1)) {
        return { ...group, issue: group.issue ?? "La misma especie operó en líneas que no se pueden separar por moneda o símbolo en Matriz." };
      }
      return group;
    });
    // The chart starts flat. Never request opening inventory for it.
    const openings = unmatched || chartId ? new Map() : await projectOpenings(classified, catalog, day, now, account, assertCurrent, remainingTime);
    assertCurrent();
    const capturedAt = Math.floor(now());
    check(marketDate.format(capturedAt) === day, "Cambió la fecha de rueda. Volvé a cargar las operaciones.");
    const projected = classified.map(({ position, nativeSecurity, lastFillAt, ...group }) => ({
      ...group, fills: fifoFills(group.fills),
      instrument: { ...group.instrument, ...intradayMark(nativeSecurity, day, capturedAt, lastFillAt, group.fills) },
      opening: typeof openings === "string" ? undefined : openings.get(group.instrument.id),
    }));
    const sources = new Map(classified.flatMap(({ instrument, nativeSecurity, lastFillAt, fills }) =>
      nativeSecurity && fills.length ? [[instrument.id, { nativeSecurity, lastFillAt, latestFills: fills.filter(fill => fill.timestamp === lastFillAt) }]] : []));
    if (chartId) {
      for (const id of sources.keys()) if (id !== chartId) sources.delete(id);
    }
    return { report: { day, capturedAt, groups: chartId ? projected.filter(g => g.instrument.id === chartId) : projected,
      unmatched, openingIssue: typeof openings === "string" ? openings : undefined }, sources };
  }

  async function projectExecutions(report, { account, securities }, assertCurrent) {
    const events = Array.isArray(report) ? report : report?.orderEvents;
    check(Array.isArray(events) && events.length <= 50000 && !(report?.nextTime && report.noData !== true),
      "Matriz devolvió un reporte incompleto o fuera del límite de lectura.");
    const options = securities.options, underlyings = securities.underlyingsForMatrix;
    check(Array.isArray(options) && options.length <= 10000 && Array.isArray(underlyings) && underlyings.length <= 2000,
      "El catálogo de opciones de Matriz todavía no está disponible.");
    const byId = new Map(options.map(sec => [sec.id, sec]));
    const byUnderlying = new Map(underlyings.map(sec => [sec.id, sec.symbolStr]));
    const seen = new Set(), rows = [];
    let unmatched = 0;

    for (const event of events) {
      if (event?.account !== account || event.eventSubtype !== "execution_report" || event.execType !== "F" ||
        !["1", "2"].includes(String(event.ordStatus))) continue;

      const securityId = event.securityId;
      if (typeof securityId !== "string" || !securityId) {
        unmatched++;
        continue;
      }
      if (!byId.has(securityId)) {
        assertCurrent();
        const security = await securities.getSecurity(securityId).catch(() => undefined);
        assertCurrent();
        byId.set(securityId, security);
      }
      const security = byId.get(securityId);
      if (security?.id !== securityId) {
        unmatched++;
        continue;
      }
      const kind = /^OC/.test(security.cfiCode) ? "call" : /^OP/.test(security.cfiCode) ? "put" : undefined;
      if (!kind) continue;

      const id = event.id, side = String(event.side), quantity = numeric(event.lastQty), price = numeric(event.lastPx);
      const timestamp = typeof event.transactTime === "string" ? Date.parse(event.transactTime) : NaN;
      const symbol = security.symbolStr, underlying = byUnderlying.get(security.underlying) || security.underlyingSymbol;
      const { strikePrice: strike, maturityDateStr, strikeCurrency = "" } = security.refData ?? {};
      const { currency, settlementType: settlement } = security;
      if (!(typeof id === "number" && Number.isSafeInteger(id) || typeof id === "string" && id) ||
        !["1", "2"].includes(side) || !Number.isSafeInteger(quantity) || quantity <= 0 ||
        !Number.isFinite(price) || price <= 0 || !Number.isFinite(timestamp) ||
        typeof symbol !== "string" || !symbol || typeof underlying !== "string" || !underlying ||
        !Number.isFinite(strike) || strike <= 0 || typeof maturityDateStr !== "string" || !/^\d{8}$/.test(maturityDateStr) ||
        typeof currency !== "string" || !currency || typeof settlement !== "string" ||
        (strikeCurrency != null && typeof strikeCurrency !== "string")) {
        unmatched++;
        continue;
      }
      const key = String(id);
      if (seen.has(key)) continue;
      const expiration = maturityDateStr.replace(/^(\d{4})(\d{2})(\d{2})$/, "$1-$2-$3");
      const expirationTime = Date.parse(expiration);
      if (!Number.isFinite(expirationTime) || new Date(expirationTime).toISOString().slice(0, 10) !== expiration) {
        unmatched++;
        continue;
      }
      seen.add(key);
      rows.push({ securityId, symbol, underlying, expiration, kind, strike, currency, strikeCurrency: strikeCurrency ?? "",
        settlement, timestamp, quantity: side === "1" ? quantity : -quantity, price });
    }
    return { rows, unmatched };
  }

  // Cheap invalidation hint only. The authoritative fills still come from the account report.
  function activity(events) {
    const rows = events.orderEvents;
    return Array.isArray(rows) ? [rows.length, rows[0]?.id, rows[rows.length - 1]?.id] : [];
  }

  window.addEventListener("message", async event => {
    const msg = event.data;
    if (event.source !== window || event.origin !== location.origin || !msg || !channels.has(msg.channel)) return;
    if (msg.kind === "detach") { channels.delete(msg.channel); intradaySnapshots.delete(msg.channel); return; }
    if (msg.kind === "retire") {
      if (channels.get(msg.channel)?.id === msg.id) channels.set(msg.channel, null);
      return;
    }
    if (msg.kind !== "request") return;
    const reply = payload => {
      if (channels.has(msg.channel)) window.postMessage({ channel: msg.channel, kind: "response", id: msg.id, ...payload }, location.origin);
    };
    let operation;
    try {
      if (msg.method === "verifyExecutionContext") {
        const current = context();
        check(msg.params?.contextId === current.contextId, contextChanged);
        if (msg.params.day !== undefined) check(msg.params.day === marketDate.format(intradayClock(msg.params.readAt)()), "Cambió la fecha de rueda. Volvé a cargar.");
        if (msg.params.chartId) {
          const snapshot = intradaySnapshots.get(msg.channel);
          check(snapshot?.chartId === msg.params.chartId && snapshot.day === msg.params.day, contextChanged);
          const connected = !!window.mainStore.webSocketConnectionStatus;
          const changed = activity(current.events).some((v, i) => v !== snapshot.activity[i]) ||
            snapshot.socket !== window.mainStore.dmaWebSocket?.socket;
          const marks = connected ? intradayMarks(msg.channel, msg.params, current) : [];
          reply({ result: { marks, connected, changed } });
        } else reply({ result: msg.params.markIds === undefined ? true : intradayMarks(msg.channel, msg.params, current) });
        return;
      }
      const intraday = msg.method === "intradayExecutions";
      check(intraday || msg.method === "executions", "Método no permitido por el lector de operaciones.");
      check(!channels.get(msg.channel), "Hay una lectura de operaciones pendiente.");
      const chartId = intraday && text(msg.params?.chartId) ? msg.params.chartId : undefined;
      const current = context(!!chartId && msg.params.startup === true && !intradaySnapshots.has(msg.channel));
      if (!current) { reply({ result: { initializing: true } }); return; }
      operation = { id: msg.id, deadline: Date.now() + 14000 };
      channels.set(msg.channel, operation);
      const assertCurrent = () => {
        check(channels.get(msg.channel) === operation, "Lectura de operaciones cerrada.");
        check(Date.now() <= operation.deadline, "La lectura de operaciones superó el tiempo de espera.");
        check(context().contextId === current.contextId, contextChanged);
      };
      const now = intraday ? intradayClock(msg.params?.readAt) : Date.now;
      const start = now();
      const day = intraday ? marketDate.format(start) : "";
      const chartState = chartId ? { chartId, activity: activity(current.events), socket: window.mainStore.dmaWebSocket?.socket } : {};
      const report = await current.events.getOrderEventsForAccountReport(current.account);
      assertCurrent();
      const result = intraday ? await projectIntraday(report, current, day, now, assertCurrent, () => 14000 - (now() - start), chartId)
        : { report: await projectExecutions(report, current, assertCurrent) };
      assertCurrent();
      if (intraday) intradaySnapshots.set(msg.channel, { contextId: current.contextId, day, sources: result.sources, ...chartState });
      reply({ result: { contextId: current.contextId, ...result.report } });
    } catch (error) {
      if (operation && channels.get(msg.channel) !== operation) return;
      const status = error?.response?.status;
      reply({ error: error instanceof ExecutionReadError ? error.message : status === 401 || status === 403
        ? "Matriz no autorizó la lectura. Volvé a iniciar sesión e intentá de nuevo."
        : "No se pudo leer el reporte de operaciones. Revisá la conexión de Matriz y volvé a intentar." });
    } finally {
      if (operation && channels.get(msg.channel) === operation) channels.set(msg.channel, null);
    }
  });

  window.__chuchotrizOptionsExecutionsReader = {
    attach(value) {
      if (typeof value === "string" && !channels.has(value) && channels.size < 8) channels.set(value, null);
    },
  };
})();
