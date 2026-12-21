// No account access, orders or layout storage. Only a new P/L tab gets an initial view.
(() => {
  const channel = document.currentScript?.dataset.channel;
  if (!channel) return;
  let initialId = document.currentScript.dataset.initialPnlChart, viewWarning, dataDeadline;
  let active, detached = false, position, pending;
  function binding(id) {
    const path = /^\/security\/([^/]+)\/?$/.exec(location.pathname);
    if (!path || decodeURIComponent(path[1]) !== id) return;
    const host = document.getElementById("tv_chart_container");
    const key = host && Object.keys(host).find(k => /^__react(?:Fiber|InternalInstance)/.test(k));
    let fiber = host?.[key];
    for (let i = 0; fiber && i < 40; i++, fiber = fiber.return) {
      const widget = fiber.stateNode?.widget, security = fiber.stateNode?.props?.security;
      if (!widget || widget._ready === false || security?.id !== id || !security.symbol) continue;
      const chart = widget.activeChart();
      if (chart?.symbol() !== security.symbol || !chart.resolution()) return;
      return { chart, interval: chart.resolution(), symbol: security.symbol };
    }
  }
  // Use actual 5-minute bars, so weekends, holidays and missing sessions need no calendar.
  async function frameSessions(chart, check) {
    const day = time => Math.floor((time - 10800) / 86400);
    const today = day(Date.now() / 1000);
    const bars = async () => {
      // A resolution change can temporarily leave the new series empty. Retry
      // only the read, within prepareView's deadline, without resetting any studies.
      for (;;) {
        check();
        const { data } = await chart.exportData({ includeStudies: false });
        check();
        const times = data.map(row => row[0]).filter(Number.isFinite).sort((a, b) => a - b);
        if (times.length) return times;
        await new Promise(resolve => setTimeout(() => resolve(), 500));
      }
    };
    let times = await bars();
    const range = (from, to) => chart.setVisibleRange({ from, to }, { percentRightMargin: 4, rejectByTimeout: 3000 });
    // A saved close-up may have loaded only today's bars or part of the previous session.
    const previous = times.findLast(t => day(t) < today);
    if (!previous || day(times[0]) === day(previous)) {
      await range((previous ?? times[0]) - 7 * 86400, times.at(-1));
      check();
      times = await bars();
    }
    const last = times.at(-1);
    const startDay = day(times.findLast(t => day(t) < today) ?? times[0]);
    const first = times.find(t => day(t) === startDay);
    if (first < last) await range(first, last);
  }
  async function prepareView(id, chart) {
    let expired = false, timer;
    const check = () => {
      if (expired || detached || binding(id)?.chart !== chart || chart.resolution() !== "5") throw Error();
    };
    async function setup() {
      if (chart.resolution() !== "5") await chart.setResolution("5");
      check();
      chart.removeAllStudies();
      if (chart.getAllStudies().length) throw Error();
      chart.setChartType(1); // Candles, with a numeric, autoscaled price axis.
      const scale = chart.getSeries().priceScale();
      scale.setMode(0);
      scale.setAutoScale(true);
      // Keep the volume in the price pane. Never remove personal drawings.
      try { await chart.createStudy("Volume", true, false); } catch { /* Optional. */ }
      // Let TradingView reclaim the space used by the comparison axis before fitting.
      await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
      check();
      await frameSessions(chart, check);
    }
    // A missing or slow layout API must not prevent the position from loading.
    const timeout = new Promise((_, reject) => { timer = setTimeout(() => reject(Error()), 9000); });
    try { await Promise.race([setup(), timeout]); }
    catch { viewWarning = "No se pudo completar la vista inicial"; }
    finally { expired = true; clearTimeout(timer); }
  }
  function remove(chart, id) {
    try { chart.removeEntity(id, { disableUndo: true }); } catch { /* Disposed widget. */ }
  }
  function clear() {
    const old = active;
    active = undefined;
    if (!old) return;
    for (const sub of old.subscriptions) {
      try { sub.unsubscribe(old, clear); } catch { /* Widget already removed. */ }
    }
    for (const id of old.ids) remove(old.chart, id);
  }
  function current(state) {
    if (detached || state !== active) return false;
    try {
      const now = binding(state.id);
      return now?.chart === state.chart && now.interval === state.interval;
    } catch { return false; } // A widget can disappear while createShape resolves.
  }
  async function add(state, point, shape, overrides, text = "") {
    if (!current(state)) throw Error();
    let timer;
    const job = Promise.resolve(state.chart.createShape(point, { shape, text, lock: true, disableSelection: true,
      disableSave: true, disableUndo: true, showInObjectsTree: false, overrides }));
    const timeout = new Promise(resolve => { timer = setTimeout(() => resolve(null), 3500); });
    const id = await Promise.race([job, timeout]).finally(() => clearTimeout(timer));
    if (id == null) {
      job.then(late => { if (late != null) remove(state.chart, late); }).catch(() => {});
      throw Error();
    }
    if (!current(state)) { remove(state.chart, id); throw Error(); }
    state.ids.push(id);
    return state.chart.getShapeById(id).getPoints()[0];
  }
  async function draw(state) {
    const { chart, interval } = state;
    const { ppc, ppcLabel, fills, light } = position;
    const time = chart.getVisibleRange().to;
    if (!(time > 0)) throw Error();
    if (ppc) {
      const color = light ? "#195bbe" : "#80b4ff";
      await add(state, { time, price: ppc }, "horizontal_line", {
        // TradingView's duplicate axis tag always uses the symbol's fixed precision.
        linecolor: color, textcolor: color, showLabel: true, showPrice: false, linestyle: 2, linewidth: 2,
        // In the two-session view the opening candles often fall in the middle.
        horzLabelsAlign: position.leftLabel ? "left" : "center", vertLabelsAlign: "top", bold: true,
      }, "PPC " + ppcLabel);
    }
    const daily = /^(1)?D$/.test(interval);
    const seconds = daily ? 86400 : Number(interval) * 60;
    if (!(seconds > 0)) return "Usá velas intradiarias o diarias para ver las flechas.";
    // One marker per side per actual bar. Never accept a snap to a previous day or a gap.
    const start = daily ? Math.floor((fills[0].time - 10800) / 86400) * 86400 : fills[0].time - seconds;
    const { data } = await chart.exportData({ from: start, to: fills[fills.length - 1].time, includeStudies: false });
    const times = data.map(row => row[0]).filter(Number.isFinite).sort((a, b) => a - b);
    const marks = new Map();
    let index = -1, missing = false;
    for (const fill of fills) {
      while (index + 1 < times.length && times[index + 1] <= fill.time) index++;
      const bar = times[index];
      if (index < 0 || (daily ? Math.floor(bar / 86400) * 86400 !== start :
        fill.time - bar >= seconds || Math.floor((bar - 10800) / 86400) !== Math.floor((fill.time - 10800) / 86400))) {
        missing = true; continue;
      }
      const at = daily ? start : bar;
      marks.set(at + ":" + fill.buy, { time: at, buy: fill.buy });
    }
    const recent = [...marks.values()].slice(-100);
    for (let i = 0; i < recent.length; i += 8) {
      await Promise.all(recent.slice(i, i + 8).map(async ({ time, buy }) => {
        const color = buy ? (light ? "#00745c" : "#3ed0ae") : (light ? "#b32940" : "#ff7d8a");
        const point = await add(state, { time, channel: buy ? "low" : "high" }, buy ? "arrow_up" : "arrow_down", { arrowColor: color });
        if (point?.time !== time) throw Error();
      }));
    }
    if (missing) state.retry = Date.now() + 30000;
    if (marks.size > recent.length) return "Últimas 100 marcas";
    return missing ? "Faltan velas para algunas ejecuciones" : "";
  }
  async function sync(params) {
    const { id, update } = params;
    if (typeof id !== "string" || !id || id.length > 160) throw Error();
    if (update) {
      if (!(update.ppc >= 0) || !Number.isFinite(update.ppc) || !Array.isArray(update.fills) || update.fills.length > 50000 ||
        (update.ppc && (typeof update.ppcLabel !== "string" || !/^[0-9.,]{1,48}$/.test(update.ppcLabel))) ||
        update.fills.some(f => !Number.isSafeInteger(f.time) || f.time <= 0 || typeof f.buy !== "boolean")) throw Error();
      const key = JSON.stringify(update);
      if (position?.key !== key) { clear(); position = { ...update, key }; }
    }
    let bound = binding(id);
    if (bound && initialId === id) {
      if (params.prepare !== true) {
        // Leave time for setup inside the 30 s startup window, even on an illiquid symbol.
        dataDeadline ??= Date.now() + 18000;
        if (Date.now() < dataDeadline && bound.chart.dataReady?.() === false) return { ready: false };
        return { ready: false, canPrepare: true };
      }
      initialId = undefined;
      await prepareView(id, bound.chart);
      if (detached) return { ready: false };
      bound = binding(id);
    }
    if (!bound) { clear(); return { ready: false }; }
    if (active && !current(active)) clear();
    if (!position?.fills.length) return { ready: true, warning: viewWarning };
    if (active?.retry && Date.now() >= active.retry) clear();
    if (!active) {
      const list = window.mainStore?.securityStore?.securities;
      const symbol = bound.symbol.toUpperCase();
      const matches = Array.isArray(list) ? list.filter(s => !s.isProduct && !s.isPortfolio &&
        typeof s.symbol === "string" && s.symbol.toUpperCase() === symbol) : [];
      if (matches.length !== 1 || matches[0].id !== id) {
        return { ready: true, warning: "Símbolo ambiguo · sin dibujos" };
      }
      const state = active = { ...bound, id, ids: [], subscriptions: [], warning: "Dibujando…" };
      for (const sub of [state.chart.onSymbolChanged?.(), state.chart.onIntervalChanged?.()]) {
        if (sub) { sub.subscribe(state, clear); state.subscriptions.push(sub); }
      }
      // Drawing can involve loading additional TradingView modules. Keep quote checks independent.
      void draw(state).then(warning => {
        state.warning = warning;
      }).catch(() => {
        if (active !== state) return;
        clear();
        active = { ...bound, id, ids: [], subscriptions: [], warning: "Dibujos no disponibles", retry: Date.now() + 15000 };
      });
    }
    return { ready: true, warning: active.warning || viewWarning };
  }
  function detach() {
    detached = true;
    clear();
    window.removeEventListener("message", receive);
    window.removeEventListener("pagehide", detach);
  }
  async function receive(event) {
    const msg = event.data;
    if (event.source !== window || event.origin !== location.origin || msg?.channel !== channel) return;
    if (msg.kind === "detach") { detach(); return; }
    if (msg.kind !== "request" || msg.method !== "ppcChart" || pending) return;
    pending = true;
    let result;
    try { result = await sync(msg.params); }
    catch { clear(); result = { ready: false }; }
    pending = false;
    if (!detached) window.postMessage({ channel, kind: "response", id: msg.id, result }, location.origin);
  }
  window.addEventListener("message", receive);
  window.addEventListener("pagehide", detach);
})();
