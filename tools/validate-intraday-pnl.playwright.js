async page => {
  if (!/^http:\/\/127\.0\.0\.1:\d+\/fixture(?:\?scenario=regression)?$/.test(page.url())) throw Error("Local fixture required");
  const check = (actual, description) => { if (!actual) throw Error(description); };
  const checks = [];
  await page.evaluate(() => {
    const store = window.mainStore;
    const now = Date.now();
    const optionSymbol = "GGAL Call 6.000 · Dic";
    window.pnlOriginalAccount = store.profileStore.activeAccount;
    const securities = [
      { id: "bma", symbolStr: "BMA", currency: "ARS", marketId: "bm", settlementType: "2", cfiCode: "ESXXXX",
        fixSymbol: "MERV - XMEV - BMA - 24hs",
        refData: { totalAmountFactor: 1, contractMultiplier: 1 }, md: { lst: 1014, lstdStr: new Date(now).toISOString() } },
      { id: "al30d", symbolStr: "AL30D", currency: "USD", marketId: "bm", settlementType: "1", cfiCode: "DBXXXX",
        fixSymbol: "MERV - XMEV - AL30D - CI",
        refData: { totalAmountFactor: .01, contractMultiplier: 1 }, md: {} },
      { id: "cerr", symbolStr: "CERR", currency: "ARS", marketId: "bm", settlementType: "2", cfiCode: "ESXXXX",
        fixSymbol: "MERV - XMEV - CERR - 24hs", refData: { totalAmountFactor: 1, contractMultiplier: 1 } },
      { id: "rueda", symbolStr: "RUEDA", currency: "ARS", marketId: "bm", settlementType: "2", cfiCode: "ESXXXX",
        fixSymbol: "MERV - XMEV - RUEDA - 24hs", refData: { totalAmountFactor: 1, contractMultiplier: 1 } },
      { id: "rueda-ci", symbolStr: "RUEDA", currency: "ARS", marketId: "bm", settlementType: "1", cfiCode: "ESXXXX",
        fixSymbol: "MERV - XMEV - RUEDA - CI", refData: { totalAmountFactor: 1, contractMultiplier: 1 } },
      { id: "rx_DDF_DLR_DIC26", symbolStr: "DLR/DIC26", currency: "ARS", marketId: "rx", cfiCode: "FXXXSX",
        md: { lst: 1490, lstdStr: new Date(now).toISOString() } },
      { id: "repo-ars", symbolStr: "PESOS - 1D", currency: "ARS", marketId: "bm", cfiCode: "RPXXXX" },
      { id: "repo-usd", symbolStr: "DOLAR - 1D", currency: "USD", marketId: "bm", cfiCode: "RPXXXX" },
      { id: "corrected", symbolStr: "CORR", currency: "ARS", marketId: "bm", settlementType: "2", cfiCode: "ESXXXX",
        fixSymbol: "MERV - XMEV - CORR - 24hs", refData: { totalAmountFactor: 1, contractMultiplier: 1 } },
      { id: "ggal", symbolStr: "GGAL", currency: "ARS", marketId: "bm", cfiCode: "ESXXXX" },
      { id: "ggal-option", symbolStr: optionSymbol, fixSymbol: optionSymbol, currency: "ARS", marketId: "bm",
        settlementType: "2", cfiCode: "OCASPS", underlying: "ggal", refData: { totalAmountFactor: 1, contractMultiplier: 1, roundLot: 100 } },
    ];
    window.pnlQuoteRequests = [];
    const regularBma = securities[0];
    securities.push({ ...regularBma, id: "bma-ci", settlementType: "1", fixSymbol: "MERV - XMEV - BMA - CI",
      md: { lst: 2000, lstdStr: new Date(now).toISOString() } });
    store.dmaWebSocket.addSubscription = (kind, topics) => window.pnlQuoteRequests.push({ kind, topics });
    window.pnlCarryScenario = () => {
      window.pnlUseCi = true;
      regularBma.md = {};
    };
    window.pnlPublishBmaQuote = () => { regularBma.md = { lst: 1014, lstdStr: new Date().toISOString() }; };
    const entry = { account: store.profileStore.activeAccount, eventSubtype: "execution_report", execType: "F", ordStatus: "2",
      transactTime: new Date(now).toISOString(), side: "2" };
    const getSecurity = store.securityStore.getSecurity.bind(store.securityStore);
    store.securityStore.findSecurityFromId = id => id === "repo-usd" ? undefined : securities.find(security => security.id === id);
    store.securityStore.getSecurity = async id => id === "repo-usd" ? securities.find(security => security.id === id) : getSecurity(id);
    window.pnlReads = 0;
    window.pnlPositionReads = 0;
    Object.getPrototypeOf(store.portfolioStore).getDetailedPositionReport = async function () {
      window.pnlPositionReads++;
      const ci = window.pnlUseCi ? 40 : 0;
      const ciSold = window.pnlSellCi ? 5 : 0;
      const ruedaExtra = window.pnlRuedaExtraSale ? 5 : 0;
      const ruedaCiRoundTrip = window.pnlRuedaExtraSale ? 500 : 0;
      return Object.assign(this.detailedPositionReport, {
        lastCalculation: new Date(),
        types: [{ type: "STOCK", securitiesDetailed: [{ instrumentCurrentSize: ci - ciSold - 50, instrumentInitialSize: ci + 50, instrumentFilledSize: -100 - ciSold,
          detailedPositions: [
            { tradingSymbol: "MERV - XMEV - BMA - 24hs", settlType: 0, totalCurrentSize: ci - ciSold, totalInitialSize: ci,
              totalFilledSize: -ciSold, buyFilledSize: 0, sellFilledSize: ciSold },
            { tradingSymbol: "MERV - XMEV - BMA - 24hs", totalCurrentSize: -50, totalInitialSize: 50, totalFilledSize: -100, buyFilledSize: 0, sellFilledSize: 100 },
          ] }, { instrumentCurrentSize: 10, instrumentInitialSize: 20, instrumentFilledSize: -10,
            detailedPositions: [{ tradingSymbol: "MERV - XMEV - CERR - 24hs", totalCurrentSize: 10, totalInitialSize: 20,
              totalFilledSize: -10, buyFilledSize: 0, sellFilledSize: 10 }],
          }, ...(window.pnlRuedaRoundTrip && !window.pnlRuedaMissingOpening ? [{ instrumentCurrentSize: 500 - ruedaExtra, instrumentInitialSize: 500,
            instrumentFilledSize: -ruedaExtra, detailedPositions: [
              { tradingSymbol: "MERV - XMEV - RUEDA - 24hs", settlType: 0, totalCurrentSize: 500, totalInitialSize: 500,
                totalFilledSize: 0, buyFilledSize: ruedaCiRoundTrip, sellFilledSize: ruedaCiRoundTrip },
              { tradingSymbol: "MERV - XMEV - RUEDA - 24hs", totalCurrentSize: -ruedaExtra, totalInitialSize: 0,
                totalFilledSize: -ruedaExtra, buyFilledSize: 100, sellFilledSize: 100 + ruedaExtra },
            ] }] : [])] }, ...(window.pnlSupplyOption ? [{ type: "STOCK_OPTION_CALL", securitiesDetailed: [{
            instrumentCurrentSize: 0, instrumentInitialSize: 0, instrumentFilledSize: 0,
            detailedPositions: [{ tradingSymbol: optionSymbol, totalCurrentSize: 0, totalInitialSize: 0,
              totalFilledSize: 0, buyFilledSize: 3, sellFilledSize: 3 }],
          }] }] : [])],
      });
    };
    store.orderEventStore.getOrderEventsForAccountReport = async () => {
      window.pnlReads++;
      if (window.pnlNoFills) return [];
      const repos = [
        { ...entry, id: 12, securityId: "repo-ars", lastQty: 1000, lastPx: 31 },
        { ...entry, id: 1, securityId: "repo-usd", lastQty: 100, lastPx: 2 },
      ];
      if (window.pnlOnlyRepos) return repos;
      const fills = [
        { ...entry, id: 1, securityId: "bma", orderId: "ORDER-FIXTURE", cumQty: 80, lastQty: 80, lastPx: 1000,
          transactTime: new Date(now - 1000).toISOString() },
        { ...entry, id: 4, securityId: "bma", lastQty: 20, lastPx: 1100 },
        { ...entry, id: 2, securityId: "al30d", lastQty: 1000, lastPx: 65 },
        { ...entry, id: 5, securityId: "cerr", lastQty: 10, lastPx: 20 },
        ...repos,
      ];
      fills.push({ ...fills[0], id: 10, ordStatus: "5" });
      if (window.pnlSellCi) fills.push({ ...entry, id: 21, securityId: "bma-ci", lastQty: 5, lastPx: 1000 });
      if (window.pnlRuedaRoundTrip) fills.push(
        { ...entry, id: 30, securityId: "rueda", lastQty: 50, lastPx: 102, transactTime: new Date(now - 4000).toISOString() },
        { ...entry, id: 31, securityId: "rueda", lastQty: 30, lastPx: 101, transactTime: new Date(now - 3000).toISOString() },
        { ...entry, id: 32, securityId: "rueda", lastQty: 20, lastPx: 99, transactTime: new Date(now - 2000).toISOString() },
        { ...entry, id: 33, securityId: "rueda", side: "1", lastQty: 100, lastPx: 100, transactTime: new Date(now - 1000).toISOString() },
      );
      if (window.pnlRuedaExtraSale) fills.push(
        { ...entry, id: 34, securityId: "rueda", lastQty: 5, lastPx: 99 },
        { ...entry, id: 35, securityId: "rueda-ci", lastQty: 500, lastPx: 101, transactTime: new Date(now - 4000).toISOString() },
        { ...entry, id: 36, securityId: "rueda-ci", side: "1", lastQty: 500, lastPx: 100 },
      );
      if (window.pnlBadExecution) fills.push({ ...entry, id: 11, securityId: "cerr", lastQty: 1, lastPx: 0 });
      if (window.pnlFutureExecution) fills.push({ ...entry, id: 14, securityId: "cerr", lastQty: 1, lastPx: 20,
        transactTime: new Date(Date.now() + 15000).toISOString() });
      if (window.pnlAmbiguousReplacement) fills.push({ ...fills[0], id: 15, ordStatus: "5", cumQty: undefined });
      if (window.pnlSupplyUnknown) fills.push({ ...entry, id: 3, lastQty: 20, lastPx: 100 });
      if (window.pnlSupplyDollar) fills.push({ ...entry, id: 8, securityId: "rx_DDF_DLR_DIC26", lastQty: 1, lastPx: 1500 });
      if (window.pnlSupplyOption) fills.push(
        { ...entry, id: 6, securityId: "ggal-option", side: "1", lastQty: 3, lastPx: 120, transactTime: new Date(now - 3000).toISOString() },
        { ...entry, id: 7, securityId: "ggal-option", lastQty: 3, lastPx: 132, transactTime: new Date(now - 2000).toISOString() },
      );
      const correction = { ...entry, id: 9, securityId: "corrected", execType: "G" };
      if (window.pnlOnlyCorrection) return [correction];
      if (window.pnlIncludeCorrection) fills.push(correction);
      return fills;
    };
  });
  await page.getByRole("link", { name: "Configuración (ChuchoTriz)" }).click();
  const theme = await page.evaluate(() => matchMedia("(prefers-color-scheme: light)").matches ? "light" : "dark");
  const chipColors = theme === "light"
    ? { Long: "rgb(220, 243, 228)", Short: "rgb(251, 228, 226)" }
    : { Long: "rgb(22, 64, 44)", Short: "rgb(77, 40, 48)" };
  const checkChip = async (row, label) => {
    const chip = row.locator(".ct-pnl-side").filter({ hasText: new RegExp("^" + label + "$") });
    check(await chip.evaluate(element => getComputedStyle(element).backgroundColor) === chipColors[label],
      "Expected " + label + " chip color in " + theme);
  };
  const settings = page.locator('#ct-free-settings-panel[data-color-scheme="' + theme + '"]');
  check(await page.evaluate(() => window.pnlReads === 0 && window.pnlPositionReads === 0), "Other tabs do not read executions or holdings");
  await settings.getByRole("button", { name: "P/L de hoy", exact: true }).click();
  const panel = settings.getByRole("region", { name: "P/L de aperturas de hoy" });
  const rowColors = theme === "light" ? ["rgb(246, 248, 252)", "rgb(234, 240, 248)"]
    : ["rgb(24, 34, 49)", "rgb(32, 45, 64)"];
  const checkStripes = async (rows, description) => {
    await page.mouse.move(0, 0);
    const colors = await rows.evaluateAll(items => items.map(item => getComputedStyle(item).backgroundColor));
    check(colors.length > 1 && colors.every((color, index) => color === rowColors[index % 2]), description);
  };
  const sections = panel.getByRole("tablist", { name: "P/L de hoy", exact: true });
  const operationsTab = sections.getByRole("tab", { name: "Operaciones de hoy", exact: true });
  const balancesTab = sections.getByRole("tab", { name: "Saldos iniciales", exact: true });
  const trades = panel.getByRole("region", { name: "Operaciones de hoy", exact: true });
  const balanceTable = panel.getByRole("region", { name: "Saldos iniciales por instrumento y plazo" });
  const cards = panel.getByRole("region", { name: "Resultado por moneda" });
  const feeControl = panel.locator(".ct-pnl-workspace-header").getByRole("textbox", { name: "Comisión ALyC % por lado" });
  const bma = trades.locator(".ct-pnl-instrument").filter({ hasText: "BMA" });
  const short = bma.locator(".ct-pnl-instrument-total");
  const bmaToggle = short.getByRole("button");
  await trades.locator("tbody tr").first().waitFor();
  check(await trades.getByRole("button", { name: /^(PESOS|DOLAR) - 1D/ }).count() === 0 &&
    await panel.getByText("3 tickers · 2 aperturas · 4 ejecuciones", { exact: true }).isVisible(),
    "ARS and USD cauciones are excluded from operations and execution counts");
  check(await bmaToggle.innerText() === "BMA · 24 h", "A BYMA ticker displays its settlement without the market label");
  const chart = short.getByRole("link", { name: /Abrir gráfico de BMA · BYMA · 24 h · ARS/ });
  check(await chart.getAttribute("href") === "/security/bma?interval=5" &&
    await chart.innerText() === "" && await chart.locator("svg[aria-hidden=true]").isVisible(),
    "The single settlement has a compact native chart link");
  await bmaToggle.press("Tab");
  check(await chart.evaluate(a => a.matches(":focus-visible") && getComputedStyle(a).outlineStyle === "solid" &&
    a.offsetWidth >= 24 && a.offsetHeight >= 24 && a.scrollWidth <= a.clientWidth),
    "The chart follows the expand button with visible keyboard focus and a full icon");
  await checkStripes(trades.locator(".ct-pnl-instrument-total"), "Summary rows alternate their background by ticker");
  check(await cards.isVisible() && await operationsTab.getAttribute("aria-selected") === "true",
    "Currency cards and operations are visible on entry");
  check(!await balanceTable.isVisible() && await feeControl.isVisible(), "Initial balances are hidden and the operation controls are in the header");
  check(await panel.getByText(/Base de entrada|Base inicial/i).count() === 0, "The presentation omits entry basis");
  check(await page.evaluate(() => window.pnlReads === 1 && window.pnlPositionReads === 1), "Each initial snapshot is read once without clicking");
  check(await panel.evaluate(element => getComputedStyle(element).backgroundColor) ===
    (theme === "light" ? "rgb(246, 248, 252)" : "rgb(24, 34, 49)"), "Expected Matriz theme");

  const viewport = page.viewportSize();
  const refreshLabel = "Actualizar";
  const refresh = panel.getByRole("button", { name: refreshLabel, exact: true });
  const overviewActions = panel.locator(".ct-pnl-overview button");
  check((await overviewActions.allTextContents()).map(text => text.trim()).join() === refreshLabel,
    "The panel exposes only the Matriz refresh action in the overview");
  const refreshAppearance = button => button.evaluate(element => {
    const style = getComputedStyle(element);
    const icon = element.querySelector("svg[aria-hidden=true] path");
    return { background: style.backgroundColor, border: style.borderTop, color: style.color,
      padding: style.padding, gap: style.gap, minHeight: style.minHeight,
      path: icon?.getAttribute("d"), stroke: icon && getComputedStyle(icon).stroke };
  });
  const refreshAtLeft = () => refresh.evaluate(button =>
    button.parentElement.firstElementChild === button &&
    Math.abs(button.getBoundingClientRect().left - button.parentElement.getBoundingClientRect().left) <= 1);
  const pnlRefresh = await refreshAppearance(refresh);
  check(pnlRefresh.path && pnlRefresh.stroke === (theme === "light" ? "rgb(0, 115, 138)" : "rgb(97, 212, 230)"),
    "The refresh action shows the decorative cyan icon for the active theme");
  await page.setViewportSize({ width: 1700, height: 900 });
  check(await refreshAtLeft(), "The refresh action is left-aligned in the wide header");
  check(await panel.locator(".ct-pnl-overview").evaluate(header => {
    const parts = [...header.children].map(element => element.getBoundingClientRect());
    const centers = parts.map(box => (box.top + box.bottom) / 2);
    return parts.length === 3 && Math.max(...centers) - Math.min(...centers) < 2;
  }), "Context, currency cards, and buttons share one line at a wide viewport");
  const fillsAvailableHeight = table => table.evaluate(element => {
    const workspace = element.closest(".ct-pnl-workspace");
    const pnl = workspace.closest(".ct-pnl");
    const workspaceBottom = workspace.getBoundingClientRect().bottom;
    return element.clientHeight > 448 && workspaceBottom - element.getBoundingClientRect().bottom <= 9 &&
      pnl.getBoundingClientRect().bottom - workspaceBottom <= 50 &&
      getComputedStyle(element.querySelector("thead th")).position === "sticky";
  });
  check(await fillsAvailableHeight(trades), "The operations table fills the remaining height and keeps a sticky header");
  await balancesTab.click();
  check(await fillsAvailableHeight(balanceTable), "The balances table fills the remaining height and keeps a sticky header");
  check(await balanceTable.getByRole("rowheader", { name: /^(PESOS|DOLAR) - 1D/ }).count() === 0,
    "Cauciones do not create opening balances or reconciliation warnings");
  await operationsTab.click();
  await cards.locator("img").evaluateAll(flags => Promise.all(flags.map(flag => flag.decode())));
  const cardStyles = await cards.evaluate(section => ["ARS", "USD"].map(currency => {
    const card = section.querySelector('[data-currency="' + currency + '"]');
    const flag = card?.querySelector("img");
    return card && { flag: flag?.naturalWidth ?? 0, border: Number.parseFloat(getComputedStyle(card).borderTopWidth),
      bold: getComputedStyle(card.querySelector("dd")).fontWeight, labelColor: getComputedStyle(card.querySelector("h4")).color };
  }));
  // Chromium can quantize a CSS pixel to a device pixel when the display scale is fractional.
  check(cardStyles.every(card => card?.flag > 0 && card.border > 0 && card.border <= 1 && card.bold === "700"),
    "Both cards have loaded flags, a one-pixel border and bold amounts " + JSON.stringify(cardStyles));
  const labelColor = theme === "dark" ? "rgb(237, 243, 251)" : "rgb(24, 38, 58)";
  check(cardStyles.every(card => card?.labelColor === labelColor), "Currency codes use the foreground color of the active theme");
  await page.setViewportSize({ width: 2150, height: 800 });
  check(await cards.evaluate(section => {
    const label = section.nextElementSibling;
    const lastCard = section.querySelector("article:last-child");
    const distance = label.getBoundingClientRect().left - lastCard.getBoundingClientRect().right;
    return label.matches(".ct-pnl-context") && distance > 0 && distance <= 12;
  }), "The report timestamp sits immediately after the cards");
  const baselines = await cards.evaluate(section => {
    const measure = node => {
      const marker = document.createElement("span");
      marker.style.cssText = "display:inline-block;width:0;height:0;vertical-align:baseline";
      node.append(marker);
      const baseline = marker.getBoundingClientRect().top;
      marker.remove();
      return baseline;
    };
    const center = node => { const box = node.getBoundingClientRect(); return (box.top + box.bottom) / 2; };
    return Array.from(section.querySelectorAll("article"), card => {
      const values = Array.from(card.querySelectorAll(".ct-pnl-currency-code, .ct-pnl-currency-percent, dt, dd"), measure);
      return { values, flagOffset: Math.abs(center(card.querySelector("img")) - center(card.querySelector("h4"))) };
    });
  });
  const textLines = baselines.flatMap(card => card.values);
  check(Math.max(...textLines) - Math.min(...textLines) <= 1.5 && baselines.every(card => card.flagOffset <= 1.5),
    "Flags are centered and currency, percent, and amounts share a baseline " + JSON.stringify(baselines));
  const rightGaps = await cards.locator("article").evaluateAll(items => items.map(card => {
    const lastAmount = card.querySelector("dl > div:last-child > dd");
    return card.getBoundingClientRect().right - lastAmount.getBoundingClientRect().right;
  }));
  check(rightGaps.length === 2 && rightGaps.every(px => px > 0 && px <= 12),
    "Currency cards end at their last amount plus padding " + JSON.stringify(rightGaps));
  await page.setViewportSize({ width: 760, height: 560 });
  check(await refreshAtLeft(), "The refresh action stays on the left at a narrow width");
  check(await cards.evaluate(section => [...section.querySelectorAll("article")].every(card =>
    card.scrollWidth <= card.clientWidth + 1 && card.getBoundingClientRect().right <= section.getBoundingClientRect().right + 1)),
  "Currency cards wrap within their container on narrow screens");
  check(await trades.locator("tbody tr").first().evaluate(row => {
    const table = row.closest(".ct-pnl-table");
    return row.getBoundingClientRect().bottom <= table.getBoundingClientRect().bottom + 1;
  }), "The first trade fits below its header in a small viewport");
  await bmaToggle.press("Enter");
  await bma.getByRole("tab", { name: "Trades" }).press("ArrowRight");
  const executions = bma.getByRole("tabpanel", { name: "Ejecuciones" });
  check(await executions.locator("tbody > tr").count() === 2,
    "A replaced order report with another row ID does not duplicate the confirmed execution");
  await checkStripes(executions.locator("tbody > tr"), "Raw execution rows alternate their backgrounds");
  check(await panel.evaluate(element => element.scrollWidth <= element.clientWidth + 1),
    "Ticker details stay within the panel on a narrow viewport");
  await operationsTab.press("ArrowRight");
  check(await balancesTab.getAttribute("aria-selected") === "true" && await balancesTab.evaluate(element => element === document.activeElement) &&
    await balanceTable.isVisible() && !await trades.isVisible() && !await feeControl.isVisible() && await cards.isVisible(),
    "Arrow navigation activates the balances, hides operations and their fee control, and keeps the currency cards visible");
  await balancesTab.press("Home");
  await bma.getByRole("tab", { name: "Ejecuciones" }).press("Home");
  check(await bma.getByRole("tabpanel", { name: "Trades" }).isVisible(), "The keyboard returns to the ticker trades");
  await bmaToggle.press("Space");
  if (viewport) await page.setViewportSize(viewport);
  checks.push("Both main tabs fill the available height with sticky headers, and keyboard navigation preserves ticker detail");

  const summaryCells = short.getByRole("cell");
  check(await summaryCells.last().evaluate(cell => getComputedStyle(cell).cursor === "pointer"),
    "Ticker metrics show that the full row is clickable");
  await summaryCells.first().click();
  check(await bmaToggle.getAttribute("aria-expanded") === "true" && await bma.getByRole("tabpanel", { name: "Trades" }).isVisible(),
    "Clicking the currency cell expands the ticker");
  await summaryCells.last().click();
  check(await bmaToggle.getAttribute("aria-expanded") === "false" && await bma.getByRole("tabpanel").count() === 0,
    "Clicking the P/L percentage cell collapses the ticker");
  checks.push("The entire ticker row toggles the detail and the ticker button remains operable by keyboard");

  const closingOnly = trades.locator(".ct-pnl-instrument").filter({ hasText: "CERR" });
  check((await closingOnly.innerText()).includes("Sólo cierres"), "A ticker with only closes stays listed");
  await closingOnly.locator(".ct-pnl-expand").click();
  await closingOnly.getByRole("tab", { name: "Ejecuciones" }).click();
  check(await closingOnly.getByRole("tabpanel").locator("tbody > tr").count() === 1, "A prior-position close retains its execution");
  await closingOnly.locator(".ct-pnl-expand").click();
  const pendingTicker = trades.locator(".ct-pnl-instrument").filter({ hasText: "AL30D" });
  check((await pendingTicker.innerText()).includes("Por conciliar"), "An unverified position keeps the ticker visible");
  await pendingTicker.locator(".ct-pnl-expand").click();
  await pendingTicker.getByRole("tab", { name: "Ejecuciones" }).click();
  check(await pendingTicker.getByRole("tabpanel").locator("tbody > tr").count() === 1, "An unverified position retains its raw execution");
  await pendingTicker.locator(".ct-pnl-expand").click();

  const balance = panel.getByRole("textbox", { name: "Saldo inicial de BMA · BYMA · 24 h · ARS" });
  check(!await balance.isVisible(), "Balance controls stay hidden on the operations tab");
  check((await short.innerText()).includes("50 / 50"), "The group totals the two openings after closing the prior 50");
  check((await short.innerText()).includes("+2,38%"), "Group P/L uses the sum of profit divided by the total entry basis");
  check(await bma.locator(".ct-pnl-trade-opening").count() === 0, "Opening rows are deferred until expansion");
  await bmaToggle.press("Enter");
  const openings = bma.locator(".ct-pnl-trade-opening");
  check(await openings.count() === 2, "The group opens exactly its two opening rows");
  await openings.first().getByRole("button").press("Enter");
  await checkStripes(openings, "An expanded trade detail does not shift the stripes of the opening rows");
  const charge = panel.getByRole("region", { name: "Desglose de gastos" }).getByRole("row", { name: /Pendientes/ });
  const commission = panel.getByRole("textbox", { name: "Comisión ALyC % por lado" });
  check((await charge.getByRole("cell").allTextContents()).join(" / ") === "+30,21 / +6,34 / 0,00",
    "BYMA rights apply automatically and VAT is separate");
  await commission.fill("0,10");
  check((await charge.getByRole("cell").allTextContents()).join(" / ") === "+30,21 / +6,34 / +60,42",
    "The optional ALyC commission adds to rights without replacing them");
  await commission.fill("");
  await panel.getByRole("button", { name: "Cerrar detalle" }).click();
  await checkChip(openings.first(), "Short");
  check((await openings.first().innerText()).includes("30 / 30"), "Only 30 of the 80-unit sell open today");
  check((await openings.first().innerText()).includes("-1,52%"), "The first opening uses its executed price");
  await openings.first().getByRole("checkbox").check();
  check((await panel.getByRole("region", { name: "Resultado por moneda" }).innerText()).includes("-1,52%"), "A checked opening filters the currency summary");
  check((await short.innerText()).includes("+2,38%"), "Selecting one opening does not change the instrument total");
  await panel.getByRole("button", { name: "Quitar selección" }).click();
  check(await pendingTicker.getByText("N/D", { exact: true }).count() === 3, "An unverified balance cannot turn into a zero");
  await balancesTab.click();
  await checkStripes(balanceTable.locator("table > tbody > tr"), "Opening balance rows use the same stripes as operations");
  const bmaBalance = balanceTable.getByRole("row").filter({
    has: page.getByRole("rowheader", { name: /^BMA · BYMA · 24 h/ }),
  });
  const matchesMatriz = () => bmaBalance.getByRole("cell").allTextContents()
    .then(cells => cells.slice(0, 4).join(" / ") === "ARS / 50 / -100 / -50");
  check(await matchesMatriz(),
    "The balance detail matches Matriz's 24 h row and excludes CI holdings");
  check(await bmaBalance.getByRole("cell").nth(1).evaluate(cell => getComputedStyle(cell).textAlign === "right"),
    "Numeric balances are right aligned");
  await page.setViewportSize({ width: 760, height: 560 });
  check(await balanceTable.evaluate(table => table.scrollWidth > table.clientWidth &&
    table.closest(".ct-pnl").scrollWidth <= table.closest(".ct-pnl").clientWidth + 1),
    "Balances scroll within the table at narrow widths");
  if (viewport) await page.setViewportSize(viewport);
  check(await panel.getByText("50 cierran saldo anterior", { exact: false }).first().isVisible(), "Display amount assigned to prior balance");
  await balance.fill("60");
  await balance.press("Enter");
  await operationsTab.click();
  check((await short.innerText()).includes("40 / 40"), "A manual opening balance overrides Matriz within this session");
  await balancesTab.click();
  await panel.getByRole("button", { name: "Usar saldo de Matriz para BMA", exact: false }).click();
  await operationsTab.click();
  check((await short.innerText()).includes("50 / 50"), "Restore the reconstructed opening quantity");
  await balancesTab.click();
  checks.push("Native holdings reconcile the reversal automatically and can be overridden without historical PPC");

  const adjustment = panel.getByRole("combobox", { name: /Tipo de ajuste de BMA/ });
  const allowed = panel.getByRole("textbox", { name: /Nominales habilitados para short de BMA/ });
  const applyShort = panel.getByRole("button", { name: /Aplicar ajuste short a BMA/ });
  await adjustment.selectOption("shortCapacity");
  await allowed.fill("51");
  await applyShort.click();
  check(await panel.getByRole("alert").filter({ hasText: "Inicial conciliado" }).isVisible(), "Cannot exclude more units than Matriz reconciled");
  await allowed.fill("30");
  await applyShort.click();
  check(await panel.getByText("Saldo propio inicial 20", { exact: false }).isVisible(), "Show the own holdings used for P/L");
  await operationsTab.click();
  check((await short.innerText()).includes("80 / 80"), "Only the real initial balance closes first");
  await balancesTab.click();
  await allowed.fill("50");
  await applyShort.click();
  check(await matchesMatriz(), "The Matriz amounts stay visible");
  await operationsTab.click();
  check((await short.innerText()).includes("100 / 100"), "The adjustment recognizes the whole sale as short");
  check(await openings.filter({ hasText: "Abierto" }).count() === 2, "A 24 h short is pending before any buyback");
  await balancesTab.click();
  await panel.getByRole("button", { name: "Usar saldo de Matriz para BMA", exact: false }).click();
  await operationsTab.click();
  check((await short.innerText()).includes("50 / 50"), "The short adjustment is reversible");
  checks.push("Short capacity can be excluded partially or in full, without requiring a same-day buyback");

  await balancesTab.click();
  await panel.getByRole("textbox", { name: "Saldo inicial de AL30D · BYMA · CI · USD" }).fill("0");
  await panel.getByRole("button", { name: "Confirmar saldo de AL30D", exact: false }).click();
  await operationsTab.click();
  const al30d = trades.locator(".ct-pnl-instrument-total").filter({ hasText: "AL30D" });
  check(await al30d.getByRole("button").innerText() === "AL30D · CI" &&
    await al30d.getByRole("cell", { name: "USD", exact: true }).count() === 1,
    "A BYMA ticker keeps its settlement and shows currency in its own column");
  check((await al30d.innerText()).includes("1.000 / 1.000"), "Show the size of the reconciled bond position");
  check(await al30d.getByText("N/D", { exact: true }).count() === 2, "Missing mark suppresses pending and percentage");
  check(await panel.locator(".ct-pnl-totals article").count() === 2, "Currencies stay separate");
  const usdCard = cards.locator('[data-currency="USD"]');
  check(await usdCard.getByText("1 apertura sin precio", { exact: true }).isVisible() &&
    await usdCard.locator("dl dd").last().innerText() === "N/D", "The USD card identifies missing prices without an amount when all pending openings lack marks");
  await balancesTab.click();
  const closingBalance = panel.getByRole("textbox", { name: "Saldo inicial de CERR · BYMA · 24 h · ARS" });
  await closingBalance.fill("0");
  await closingBalance.press("Enter");
  await operationsTab.click();
  const arsCard = cards.locator('[data-currency="ARS"]');
  const expectedPending = (await short.getByRole("cell").nth(-2).innerText()).replace(/ ARS$/, "");
  check(await arsCard.getByText("Pendiente (subtotal)", { exact: true }).isVisible() &&
    await arsCard.locator("dl dd").last().innerText() === expectedPending &&
    await arsCard.getByText("1 apertura sin precio", { exact: true }).isVisible() &&
    await arsCard.locator(".ct-pnl-currency-percent").innerText() === "N/D",
  "The ARS card shows the marked subtotal, counts its unavailable opening, and leaves the full percentage unavailable");
  await balancesTab.click();
  await panel.getByRole("button", { name: "Usar saldo de Matriz para CERR", exact: false }).click();
  await operationsTab.click();
  check(await arsCard.getByText("Pendiente", { exact: true }).isVisible() &&
    await arsCard.getByText("1 apertura sin precio", { exact: true }).count() === 0,
    "The regular pending total returns when each open trade has a mark");
  check(await page.evaluate(() => window.pnlReads === 1 && window.pnlPositionReads === 1), "Local interactions haven't repeated the native reports");
  checks.push("Each currency shows its known pending subtotal and counts unpriced openings without a partial P/L percentage");

  await balancesTab.click();
  await adjustment.selectOption("shortCapacity");
  await allowed.fill("30");
  await applyShort.click();
  await operationsTab.click();
  await page.evaluate(() => {
    const store = window.mainStore.securityStore;
    const quote = store.findSecurityFromId("bma").md;
    quote.lst = 1100;
    quote.lstdStr = new Date(Date.parse(quote.lstdStr) - 35).toISOString();
  });
  await refresh.click();
  await short.waitFor();
  check((await short.innerText()).includes("80 / 80"), "Refresh preserves the adjustment for the same account and day");
  await balancesTab.click();
  await panel.getByRole("button", { name: "Usar saldo de Matriz para BMA", exact: false }).click();
  await operationsTab.click();
  await bmaToggle.click();
  await openings.last().getByRole("button").click();
  check(await panel.getByRole("region", { name: "Detalle del trade" }).getByText("Precio corroborado por ejecución").isVisible(),
    "A later fill at the same price corroborates the last price and shows its source");
  await panel.getByRole("button", { name: "Cerrar detalle" }).click();

  await page.evaluate(() => { window.pnlSupplyUnknown = true; });
  await refresh.click();
  await panel.getByRole("alert").filter({ hasText: "ejecución(es) sin identificar" }).waitFor();
  check((await cards.innerText()).includes("N/D"), "Unidentified executions suppress P/L on the visible cards");
  await balancesTab.click();
  check(await panel.getByRole("status").filter({ hasText: "Actualizá el reporte para conciliar" }).isVisible() && !await balanceTable.isVisible(),
    "The balances tab explains why editing is unavailable with unidentified executions");
  await operationsTab.click();
  check(await trades.locator(".ct-pnl-operation-detail").count() === 0, "Refresh starts with the ticker details collapsed");
  await bmaToggle.click();
  await bma.getByRole("tab", { name: "Ejecuciones" }).click();
  check(await bma.getByRole("tabpanel").locator("tbody > tr").count() === 2, "Unidentified executions leave identified raw fills available");

  await page.evaluate(() => { window.mainStore.profileStore.activeAccount = "DEMO-ACCOUNT-2"; });
  await panel.getByRole("alert").filter({ hasText: "Cambió la cuenta" }).waitFor();
  check(await panel.getByRole("row").count() === 0, "Clear results when changing accounts");
  await page.evaluate(() => {
    window.pnlSupplyUnknown = false;
    window.pnlSupplyOption = true;
    window.mainStore.profileStore.activeAccount = window.pnlOriginalAccount;
  });
  await refresh.click();
  const optionGroup = trades.locator(".ct-pnl-instrument").filter({ hasText: "GGAL Call" });
  await optionGroup.locator(".ct-pnl-instrument-total").getByRole("button").press("Space");
  const option = optionGroup.locator(".ct-pnl-trade-opening");
  await checkChip(option, "Long");
  check((await option.innerText()).includes("Cerrado"), "Retain trades opened and closed during today's session");
  await option.getByRole("button").press("Enter");
  const detailHeading = panel.getByRole("region", { name: "Detalle del trade" }).getByRole("heading");
  check(await detailHeading.evaluate(element => document.activeElement === element), "Focus moves to detail by keyboard");
  const matrizHeadingStyle = await page.addStyleTag({ content: "h3 { color: #000; }" });
  const expectedHeadingColor = theme === "dark" ? "rgb(237, 243, 251)" : "rgb(24, 38, 58)";
  check(await detailHeading.evaluate(element => getComputedStyle(element).color) === expectedHeadingColor,
    "The detail heading uses the P/L palette even when Matriz sets an explicit heading color");
  await matrizHeadingStyle.evaluate(element => element.remove());
  const optionCharges = optionGroup.getByRole("region", { name: "Desglose de gastos" }).getByRole("row", { name: /Realizados/ });
  check((await optionCharges.getByRole("cell").allTextContents()).join(" / ") === "+151,20 / +31,75 / 0,00" &&
    (await option.innerText()).includes("+9,49%"), "A BYMA equity option charges 0.20% and VAT over both traded premiums");
  await panel.getByRole("button", { name: "Cerrar detalle" }).click();
  check(await option.getByRole("button").evaluate(element => document.activeElement === element), "Focus returns to the opening trade");
  await optionGroup.locator(".ct-pnl-instrument-total").getByRole("button").press("Space");
  check(await option.count() === 0, "The instrument returns to one row when collapsed");

  await page.evaluate(() => {
    const storage = chrome.storage.local;
    const get = storage.get;
    window.pnlBcraReads = 0;
    storage.get = keys => {
      if (Array.isArray(keys) && keys.some(key => key.startsWith("Ratios:OfficialDollar:"))) window.pnlBcraReads++;
      return get(keys);
    };
    window.pnlSupplyOption = false;
    window.pnlSupplyDollar = true;
  });
  await refresh.click();
  const rate = panel.getByRole("textbox", { name: "A 3500 (ARS/USD)" });
  await rate.waitFor();
  const dollar = trades.locator(".ct-pnl-instrument-total").filter({ hasText: "DLR/DIC26" });
  check((await dollar.getByRole("button").innerText()).includes(" · A3"), "A3 tickers identify their market");
  const dollarBalance = panel.getByRole("textbox", { name: /Saldo inicial de DLR\/DIC26/ });
  await balancesTab.click();
  await dollarBalance.fill("0");
  await dollarBalance.press("Enter");
  await operationsTab.click();
  check((await dollar.innerText()).includes("Bruto · DDMM N/D"), "DLR remains gross if the same-day BCRA observation is unavailable");
  check(await cards.getByText("Bruto · DDMM incompletos").count() === 1, "Unavailable fees keep the currency subtotal in gross and label it");
  await rate.fill("1.600");
  check(await rate.getAttribute("aria-invalid") === "true" && (await dollar.innerText()).includes("Bruto · DDMM N/D"),
    "An ambiguous thousands separator cannot enter the A 3500 estimate");
  await rate.fill("1600");
  check((await dollar.innerText()).includes("+0,62%"), "USD 0.20 per side uses the entered A 3500 and 1,000 USD of DLR notional");
  await page.evaluate(async () => {
    const day = new Intl.DateTimeFormat("en-CA", { timeZone: "America/Argentina/Buenos_Aires", year: "numeric", month: "2-digit", day: "2-digit" }).format(Date.now());
    await chrome.storage.local.set({ ["DollarFutures:BCRA:" + day]: 1600 });
  });
  await refresh.click();
  await panel.getByText("A 3500 BCRA 1.600", { exact: true }).waitFor();
  check((await dollar.innerText()).includes("+0,62%") && await page.evaluate(() => window.pnlBcraReads) === 2,
    "The imported same-day rate applies on refresh and is read once per report");
  await page.evaluate(() => { window.pnlIncludeCorrection = true; });
  await refresh.click();
  const corrected = trades.locator(".ct-pnl-instrument").filter({ hasText: "CORR" });
  await corrected.getByText("Por conciliar", { exact: true }).waitFor();
  check(await cards.locator('[data-currency="ARS"]').getByText("Subtotal · Por conciliar", { exact: true }).isVisible(),
    "A subtotal identifies excluded corrections directly on the affected currency card");
  await corrected.getByRole("button", { name: /CORR/ }).click();
  await corrected.getByRole("tab", { name: "Ejecuciones" }).click();
  check(await corrected.getByText(/ejecución corregida/).isVisible(), "A correction-only ticker explains why no raw fill is shown");
  await page.evaluate(() => { window.pnlOnlyCorrection = true; });
  await refresh.click();
  await corrected.getByText("Por conciliar", { exact: true }).waitFor();
  check(await cards.locator('[data-currency="ARS"]').getByText("N/D", { exact: true }).count() === 3,
    "An affected currency has no P/L when the report only contains a correction");
  await page.evaluate(() => { window.pnlOnlyCorrection = false; window.pnlIncludeCorrection = false; window.pnlBadExecution = true; });
  await refresh.click();
  await closingOnly.getByText("Por conciliar", { exact: true }).waitFor();
  await closingOnly.getByRole("button", { name: /CERR/ }).click();
  await closingOnly.getByRole("tab", { name: "Ejecuciones" }).click();
  check(await closingOnly.getByText("Precio de ejecución inválido.", { exact: true }).isVisible() &&
    await closingOnly.getByRole("tabpanel").locator("tbody > tr").count() === 1,
    "The executions tab shows the exact warning alongside verified rows for the same ticker");
  await balancesTab.click();
  check(await balanceTable.getByText("Precio de ejecución inválido.", { exact: true }).isVisible(),
    "Opening balances identify the same invalid field");
  await operationsTab.click();
  await page.evaluate(() => {
    window.pnlBadExecution = false;
    window.pnlFutureExecution = true;
    window.pnlAmbiguousReplacement = true;
  });
  await refresh.click();
  await closingOnly.getByText("Por conciliar", { exact: true }).waitFor();
  check(await trades.locator(".ct-pnl-instrument-total").filter({ hasText: "AL30D" }).isVisible(),
    "A future execution leaves other tickers available");
  await balancesTab.click();
  check(await balanceTable.getByText("Fecha de ejecución posterior a la lectura del reporte.", { exact: true }).isVisible() &&
    await balanceTable.getByText(/Falta una cantidad acumulada válida/).isVisible(),
    "The balances tab distinguishes a future execution from an ambiguous replacement copy");
  await operationsTab.click();
  await page.evaluate(() => {
    window.pnlAmbiguousReplacement = false;
    window.pnlFutureExecution = false;
    window.pnlCarryScenario();
  });
  await refresh.click();
  await short.getByText("N/D", { exact: true }).first().waitFor();
  check((await short.innerText()).includes("10 / 10"), "Only the ten units beyond CI and 24 h holdings open a short");
  await balancesTab.click();
  const ciRow = balanceTable.getByRole("row").filter({ has: page.getByRole("rowheader", { name: /^BMA · BYMA · CI/ }) });
  check((await ciRow.getByRole("cell").allTextContents()).slice(0, 4).join(" / ") === "ARS / 40 / 0 / 40",
    "Balances show the CI holdings even when the security traded only at 24 h");
  check(await balanceTable.getByText(/90 cierran saldo anterior/).isVisible(), "The 24 h sales close holdings from both settlements");
  await operationsTab.click();
  const readsBeforeQuote = await page.evaluate(() => [window.pnlReads, window.pnlPositionReads]);
  await page.evaluate(() => window.pnlPublishBmaQuote());
  await short.getByText(/\+7,\d+%/).waitFor();
  check(await page.evaluate(() => window.pnlQuoteRequests.some(({ kind, topics }) => kind === "md" && topics.includes("md.bma")) &&
    !window.pnlQuoteRequests.some(({ topics }) => topics.includes("md.bma-ci"))), "Only the traded settlement subscribes to market data");
  check((await page.evaluate(() => [window.pnlReads, window.pnlPositionReads])).join() === readsBeforeQuote.join(),
    "The late quote revalues the pending P/L without reloading executions or holdings");
  checks.push("CI holdings appear separately, reduce the short at 24 h and the exact-line quote updates pending P/L");
  await page.evaluate(() => { window.pnlSellCi = true; });
  await refresh.click();
  await balancesTab.click();
  const ciOpening = balanceTable.getByRole("textbox", { name: "Saldo inicial de BMA · BYMA · CI · ARS" });
  const regularOpening = balanceTable.getByRole("textbox", { name: "Saldo inicial de BMA · BYMA · 24 h · ARS" });
  await ciOpening.waitFor();
  check(await regularOpening.inputValue() === "85", "CI sales take priority over 24 h coverage");
  await ciOpening.fill("20");
  await balanceTable.getByRole("button", { name: "Confirmar saldo de BMA · BYMA · CI · ARS" }).click();
  check(await regularOpening.inputValue() === "65" && await balanceTable.getByText(/65 cierran saldo anterior/).isVisible(),
    "The 24 h adjustment resets its default when CI holdings change");
  checks.push("CI sales reserve inventory and a CI balance adjustment updates the editable 24 h default");
  await operationsTab.click();
  const ciChart = short.getByRole("link", { name: /Abrir gráfico de .*BYMA · CI · ARS/ });
  check(await ciChart.innerText() === "CI" && await chart.innerText() === "24 h", "Multi-settlement links identify the exact line");
  check(await short.locator(".ct-pnl-chart").evaluateAll(links => links.length === 2 && links.every(link =>
    link.scrollWidth <= link.clientWidth && link.scrollHeight <= link.clientHeight &&
    link.getBoundingClientRect().right <= link.closest("th").getBoundingClientRect().right)),
    "Both settlement labels and icons fit inside the ticker cell");
  const beforeChart = page.url(), wasExpanded = await bmaToggle.getAttribute("aria-expanded");
  check(await ciChart.evaluate(a => a.href === location.origin + "/security/bma-ci?interval=5" &&
    a.target === "_blank" && a.relList.contains("noopener") && a.relList.contains("noreferrer")), "Only a local chart can open");
  await page.evaluate(async () => {
    const origin = "https://matriz.example.com", id = "chart-fixture";
    let listener;
    const dispatch = (message, tab, path) => new Promise(resolve =>
      listener(message, { id, tab: { id: tab, windowId: 1 }, frameId: 0, origin, url: origin + path }, resolve));
    chrome.runtime.onMessage = { addListener: callback => { listener = callback; } };
    chrome.runtime.id = id;
    chrome.runtime.sendMessage = message => dispatch(message, 1, "/principal");
    chrome.tabs = { create: async ({ url, active }) => {
      if (url !== origin + "/security/bma-ci?interval=5" || !active) throw Error("Unexpected destination");
      window.open("/security/bma-ci?interval=5", "_blank", "noopener,noreferrer");
      return { id: 2 };
    } };
    const channel = new BroadcastChannel("pnl-chart-fixture");
    channel.onmessage = async event => channel.postMessage(await dispatch(event.data, 2, "/security/bma-ci?interval=5"));
    await import("/service-worker-loader.js");
  });
  const [popup] = await Promise.all([page.waitForEvent("popup", { timeout: 5000 }), ciChart.press("Enter")]);
  try {
    await popup.locator("#tv_chart_container").waitFor({ state: "attached", timeout: 5000 });
    check(await popup.evaluate(() => !window.opener && location.pathname === "/security/bma-ci" && location.search === "?interval=5"),
      "Chart opens on the selected settlement without exposing the source");
    const bar = popup.locator(".ct-ppc");
    await bar.getByText("↓ Short · 5 VN").waitFor({ timeout: 8000 });
    check((await bar.innerText()).includes("PPC 1.000"),
      "The day position appears without a second click");
    check(await popup.evaluate(() => {
      const v = window.pnlChart;
      return v.interval === "5" && v.type === 1 && v.mode === 0 && v.auto && v.overlay &&
        v.studies.join() === "Volume" && v.range.from === v.open && v.range.to === v.last;
    }), "P/L replaces the inherited comparison and ratio with candles and volume from the previous session");
    await popup.evaluate(() => {
      window.pnlChart.interval = "15";
      window.pnlChart.studies.push("User study");
    });
    await bar.locator(".ct-ppc-refresh").click();
    await popup.waitForFunction(() => window.pnlReads === 2, null, { timeout: 5000 });
    await bar.getByText("↓ Short · 5 VN").waitFor({ timeout: 5000 });
    check(await popup.evaluate(() => {
      const v = window.pnlChart;
      return v.cleans === 1 && v.fits === 1 && v.interval === "15" && v.studies.includes("User study");
    }), "Refreshing executions preserves the new chart settings");
    checks.push("The P/L chart starts with two sessions and volume only, without resetting later edits");
    await bar.getByRole("button", { name: /P&L del día/ }).click();
    check(await popup.evaluate(() => window.pnlReads === 2 && !document.querySelector(".ct-ppc-refresh")),
      "The automatic position can be turned off");
    await popup.reload({ waitUntil: "domcontentloaded" });
    await bar.locator('button[aria-pressed="false"]').waitFor({ timeout: 6000 });
    await popup.waitForTimeout(300);
    check(await popup.evaluate(() => window.pnlReads === 0 && !window.pnlChart.cleans && !document.querySelector(".ct-ppc-refresh")),
      "Reload does not reuse the P/L request");
    checks.push("Only the new P/L tab starts its position automatically and closing or reloading keeps it off");
  } finally { await popup.close(); }
  check(page.url() === beforeChart && await bmaToggle.getAttribute("aria-expanded") === wasExpanded,
    "Chart navigation preserves the P/L row and original tab");
  checks.push("P/L chart links support keyboard focus, a separate tab and exact settlement without expanding the row");

  await page.evaluate(() => { window.pnlRuedaRoundTrip = true; });
  await refresh.click();
  const ruedaToggle = page.getByRole("button", { name: "RUEDA · 24 h", exact: true });
  await ruedaToggle.waitFor();
  const ruedaSummary = trades.locator(".ct-pnl-instrument-total").filter({ has: ruedaToggle });
  const ruedaMetrics = (await ruedaSummary.getByRole("cell").allTextContents()).slice(3, 6);
  check(ruedaMetrics.join(" | ") === "0 / 100 | +97,83 ARS | 0,00 ARS",
    "RUEDA realizes the full round trip while leaving no quantity or P/L pending: " + JSON.stringify(ruedaMetrics));
  await ruedaToggle.click();
  const ruedaTicker = trades.locator(".ct-pnl-instrument").filter({ has: ruedaToggle });
  check(await ruedaTicker.locator(".ct-pnl-trade-opening").getByText("Cerrado", { exact: true }).count() === 3,
    "Every RUEDA sale is closed by the same-day buy");
  await page.evaluate(() => { window.pnlRuedaMissingOpening = true; });
  await refresh.click();
  await ruedaSummary.getByText("+97,83 ARS", { exact: true }).waitFor();
  await balancesTab.click();
  const ruedaBalance = balanceTable.getByRole("row", { name: /^RUEDA · BYMA · 24 h/ });
  await ruedaBalance.waitFor();
  check((await ruedaBalance.getByRole("cell").allTextContents()).slice(1, 4).join(" / ") === "— / — / —",
    "A fully paired round trip has realized P/L with an unknown initial balance");
  await operationsTab.click();
  await page.evaluate(() => {
    window.pnlRuedaMissingOpening = false;
    window.pnlRuedaExtraSale = true;
  });
  await refresh.click();
  const ruedaLine = trades.getByRole("button", { name: "RUEDA", exact: true });
  await ruedaLine.waitFor();
  await balancesTab.click();
  const ruedaBalanceText = await ruedaBalance.getByRole("rowheader").innerText();
  check(ruedaBalanceText.includes("500 iniciales de CI para ventas a 24 h") && ruedaBalanceText.includes("5 cierran saldo anterior"),
    "The unmatched 24 h sale can close CI holdings after the CI round trip is paired");
  checks.push("RUEDA realizes a fully paired round trip with or without initial holdings, and unmatched sales can use available CI");
  await operationsTab.click();
  await page.evaluate(() => { window.pnlNoFills = true; });
  await refresh.press("Enter");
  await panel.getByRole("status").filter({ hasText: "No hay ejecuciones para P/L en esta rueda" }).waitFor();
  check((await overviewActions.allTextContents()).map(text => text.trim()).join() === refreshLabel && await refreshAtLeft(),
    "An empty Matriz report still offers refresh");
  await operationsTab.press("End");
  check(await panel.getByRole("status").filter({ hasText: "No hay saldos iniciales" }).isVisible(), "The balances tab has an empty state");
  await operationsTab.click();
  await page.evaluate(() => { window.pnlNoFills = false; window.pnlOnlyRepos = true; });
  await refresh.click();
  await panel.getByRole("status").filter({ hasText: "No hay ejecuciones para P/L en esta rueda" }).waitFor();
  check(await cards.locator("article").count() === 0 && !await trades.isVisible(),
    "A report with only cauciones yields no currency totals or operations");
  await settings.getByRole("button", { name: "Simulador de opciones", exact: true }).click();
  await settings.getByRole("tab", { name: "Operaciones", exact: true }).click();
  const optionsRefresh = settings.locator(".ct-sim-topbar").getByRole("button", { name: "Actualizar desde Matriz", exact: true });
  await optionsRefresh.waitFor();
  check(JSON.stringify(await refreshAppearance(optionsRefresh)) === JSON.stringify(pnlRefresh),
    "P/L and Options Operations share the same refresh button and icon");
  checks.push("Actualizar stays on the left at wide and narrow widths with the Options Operations style and icon");
  checks.push("BYMA fees and VAT including option premiums, optional ALyC commission, separate currency labels, gross fallback and DLR at A 3500");
  checks.push("Replacement copies are counted once, and unreconciled lines identify ambiguous copies, future timestamps and other invalid fields");
  checks.push("Account changes clear results and the Matriz reader supports fully closed trades and keyboard detail");
  checks.push("Empty reports provide a message in each tab and let the user refresh");
  checks.push("The trade detail heading keeps the P/L text color against Matriz heading styles");
  checks.push("Long and Short show distinct green and red text chips");
  return { checks };
}
