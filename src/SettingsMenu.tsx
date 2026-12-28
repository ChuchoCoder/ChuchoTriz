import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import ChuchoTrizTools, { sameTabClick, toolTabs, type ChuchoTrizTool } from "./ChuchoTrizTools";
import type { PresetEditorRequest } from "./InstrumentPresetsOptions";
import { sidebarShortcutsKey, useBooleanPreference } from "./GeneralPreferences";
import { containsChangedElements, observePageStructure } from "./pageStructure";
import { marketPanel, panels } from "./heatmap/panels";
import ToolbarIcon from "./ToolbarIcon";
import chuchotrizIcon from "../public/logo48.png?inline";
import "./SettingsMenu.css";

const barSelector = ".DirectAccessBar";
const legacyMenuHash = "#chuchotriz";
const routeParameter = "chuchotriz";
const toolPaths = {
  menu: "menu",
  ratios: "ratios",
  heatmap: "mapa",
  capitalizables: "curva",
  simulator: "simulador",
  executions: "operaciones",
  pnl: "pnl",
  presets: "configuracion",
  general: "general",
} as const satisfies Record<ChuchoTrizTool | "menu" | "executions", string>;
type MenuRoute = keyof typeof toolPaths;
const pathTools = new Map(Object.entries(toolPaths).map(([tool, path]) => [path as string, tool as MenuRoute]));
const shortcutTabs = toolTabs.filter(tool => tool.id !== "presets" && tool.id !== "general");
const headerSelector = ".HeaderDMA";
const toolsSelector = "#ToolPanel";
const drawerSelector = "#ToolPanel .ToolContent";
const ticketSelector = "#MiniOrderForm";
const mobileHeaderSelector = ".MobileHeaderDma";
const boundarySelectors = [headerSelector, barSelector, toolsSelector, drawerSelector, ticketSelector, mobileHeaderSelector, ".MobileFooterDma"];
const loginSelector = ".loginScreen";
const workspaceSelector = [headerSelector, barSelector, mobileHeaderSelector, ticketSelector].join(", ");
const workspaceChangeSelector = `${loginSelector}, ${workspaceSelector}`;

function matrizWorkspaceReady() {
  return !document.querySelector(loginSelector) && document.querySelector(workspaceSelector) !== null;
}

function requestedTool(url: URL): MenuRoute | undefined {
  return pathTools.get(url.searchParams.get(routeParameter) ?? "") ?? (url.hash === legacyMenuHash ? "menu" : undefined);
}

function nativeSearch(url: URL) {
  // Keep Matriz's query segments byte for byte, including encoding and valueless flags.
  return url.search.slice(1).split("&")
    .filter(segment => !new URLSearchParams(segment).has(routeParameter)).join("&");
}

function matrizUrl(address: string | URL) {
  const url = new URL(address);
  if (pathTools.has(url.searchParams.get(routeParameter) ?? "")) url.search = nativeSearch(url);
  if (url.hash === legacyMenuHash) url.hash = "";
  return url;
}

function toolUrl(href: string, tool: MenuRoute) {
  const url = new URL(href);
  if (tool === "heatmap" && !marketPanel(url.pathname)) {
    url.pathname = panels[0][1]; url.hash = ""; url.search = "";
  }
  const original = nativeSearch(url);
  url.search = `${original ? original + "&" : ""}${routeParameter}=${toolPaths[tool]}`;
  if (url.hash === legacyMenuHash) url.hash = "";
  return url.href;
}

function documentUrl() {
  const entry = performance.getEntriesByType("navigation")[0];
  return entry && new URL(entry.name);
}

function chartCanonicalization(previous: URL | undefined, native: URL) {
  return native.pathname.startsWith("/security/") && previous?.pathname === native.pathname
    && previous.hash === native.hash && native.searchParams.has("interval");
}

function toolForSameScreen(request: URL | undefined, native: URL) {
  if (!request) return;
  const previous = matrizUrl(request);
  if (previous.href === native.href || chartCanonicalization(previous, native)) return requestedTool(request);
}

function toolCopiedToAnotherScreen(previous: URL | undefined, native: URL, tool: MenuRoute, navigationType?: string) {
  if (!previous || (navigationType !== "push" && navigationType !== "replace") || requestedTool(previous) !== tool) return false;
  const previousNative = matrizUrl(previous);
  return previousNative.href !== native.href && !(navigationType === "replace" && chartCanonicalization(previousNative, native));
}

function bounds() {
  const { clientWidth, clientHeight } = document.documentElement;
  const [header, bar, tools, drawer, ticket, mobileHeader, mobileFooter] = boundarySelectors.map(selector => {
    const rect = document.querySelector(selector)?.getBoundingClientRect();
    return rect && rect.width > 0 && rect.height > 0 ? rect : undefined;
  });
  return {
    top: Math.max(0, header?.bottom ?? 0, mobileHeader?.bottom ?? 0), left: Math.max(0, bar?.right ?? 0),
    right: Math.max(0, clientWidth - Math.min(tools?.left ?? clientWidth, drawer?.left ?? clientWidth)),
    bottom: Math.max(0, clientHeight - Math.min(ticket?.top ?? clientHeight, mobileFooter?.top ?? clientHeight)),
  };
}

export type PresetSettingsRequest = PresetEditorRequest & { returnFocus: () => HTMLElement | null };

export function SettingsMenu({ presetRequest }: { presetRequest?: PresetSettingsRequest }) {
  const [slot, setSlot] = useState<HTMLElement | null>(null);
  const [workspaceReady, setWorkspaceReady] = useState(matrizWorkspaceReady);
  const [open, setOpen] = useState(false);
  const [visited, setVisited] = useState(false);
  const [selectedTool, setTab] = useState<MenuRoute>("menu");
  const [hostUrl, setHostUrl] = useState(() => matrizUrl(location.href).href);
  const observedUrl = useRef("");
  const pendingMarketPath = useRef("");
  const chartUrlRepairs = useRef(0);
  const monitorUrlRepairs = useRef(0);
  const checkInitialUrl = useRef(true);
  const deferredRoute = useRef<{ address: URL; copied: boolean }>(undefined);
  const [position, setPosition] = useState(bounds);
  const closeButton = useRef<HTMLButtonElement>(null);
  const returnFocus = useRef<PresetSettingsRequest["returnFocus"] | null>(null);
  const panel = useRef<HTMLElement>(null);
  const [colorScheme, setColorScheme] = useState("dark");
  const sidebar = useBooleanPreference(sidebarShortcutsKey, false);
  const [railVisible, setRailVisible] = useState(false);
  const panelOpen = workspaceReady && open;
  const observeRail = workspaceReady && sidebar.enabled === true && slot !== null;
  const navigationReady = sidebar.enabled !== null;
  const splitNavigation = observeRail && railVisible;
  const menuTool = sidebar.enabled === true ? "presets" : "ratios";
  const tab = selectedTool === "menu" ? menuTool : selectedTool === "executions" ? "simulator" : selectedTool;

  function openPanel(tool: MenuRoute, resolveTrigger?: PresetSettingsRequest["returnFocus"]) {
    returnFocus.current = resolveTrigger ?? null;
    setPosition(bounds());
    setTab(tool);
    setVisited(true);
    setOpen(true);
    closeButton.current?.focus();
  }

  function navigateToTool(tool: MenuRoute) {
    const href = toolUrl(location.href, tool);
    if (tool === "heatmap" && new URL(href).pathname !== location.pathname) navigateMarketPanel(new URL(href).pathname);
    else {
      pendingMarketPath.current = "";
      updateUrl(href, "pushState");
    }
  }

  function navigateMarketPanel(path: string) {
    if (!marketPanel(path)) return;
    pendingMarketPath.current = "";
    const href = toolUrl(new URL(path, location.origin).href, "heatmap");
    if (location.pathname === path) { updateUrl(href, "replaceState"); return true; }
    // A native click lets Matriz own its subscription changes and its history.
    // On mobile, a synthetic popstate would also trigger Matriz's Back action.
    const native = Array.from(document.querySelectorAll<HTMLAnchorElement>(".HeaderDMA a[href], .DirectAccessBar a[href], .MobileHeaderDma a[href]"))
      .find(a => a.origin === location.origin && a.pathname === path && !a.closest(".ct-free-settings-slot") && !a.search && !a.hash);
    if (!native || !("navigation" in window)) {
      if (!native && path === "/fci") return false;
      location.assign(href);
      return true;
    }
    pendingMarketPath.current = path;
    native.click();
    return true;
  }

  function focusLauncher() {
    const trigger = returnFocus.current?.();
    if (trigger?.isConnected) trigger.focus();
    else (document.querySelector<HTMLAnchorElement>(".ct-free-settings-slot a[aria-current=page]")
      ?? document.querySelector<HTMLAnchorElement>(".ct-free-settings-item"))?.focus();
  }

  function closeFromNavigation() {
    if (panel.current?.contains(document.activeElement)) focusLauncher();
    setOpen(false);
  }

  useEffect(() => {
    if (!workspaceReady) {
      // Leave the requested URL to Matriz while its login or startup screen is active.
      observedUrl.current = "";
      pendingMarketPath.current = "";
      setOpen(false);
      setVisited(false);
    }
    const openFromUrl = (event?: Event) => {
      if (observedUrl.current === location.href) return;
      const address = new URL(location.href);
      const requested = requestedTool(address);
      const native = matrizUrl(address);
      const navigationType = (event as (Event & { navigationType?: string }) | undefined)?.navigationType;
      if (checkInitialUrl.current) {
        checkInitialUrl.current = false;
        // Matriz can rewrite its URL before the content script starts.
        const original = !requested && documentUrl();
        if (original) deferredRoute.current = { address: original, copied: false };
      }
      const deferred = deferredRoute.current;
      if (!workspaceReady || document.querySelector(loginSelector)) {
        if (requested && deferred?.address.href !== address.href) {
          const stillCopied = deferred?.copied && navigationType === "replace" && requestedTool(deferred.address) === requested;
          deferredRoute.current = { address, copied: stillCopied || toolCopiedToAnotherScreen(deferred?.address, native, requested, navigationType) };
        } else if (!requested && event && (deferred?.copied || navigationType !== "replace" || !toolForSameScreen(deferred?.address, native))) {
          deferredRoute.current = undefined;
        }
        return;
      }
      deferredRoute.current = undefined;
      const previous = observedUrl.current ? new URL(observedUrl.current) : undefined;
      if (pendingMarketPath.current) {
        const expected = pendingMarketPath.current;
        pendingMarketPath.current = "";
        if (address.pathname === expected) {
          setHostUrl(native.href);
          // The map is already open and focus stays on its selector.
          // Let the host finish committing its native route first.
          queueMicrotask(() => { if (location.href === address.href) updateUrl(toolUrl(native.href, "heatmap"), "replaceState"); });
          return;
        }
      }
      setHostUrl(native.href);
      if (navigationType !== "replace") {
        chartUrlRepairs.current = 0;
        monitorUrlRepairs.current = 0;
      }
      const deferredTool = !requested && !deferred?.copied && toolForSameScreen(deferred?.address, native);
      if (deferredTool) {
        if (deferredTool === "ratios") monitorUrlRepairs.current++;
        openPanel(deferredTool);
        updateUrl(toolUrl(native.href, deferredTool), "replaceState");
        return;
      }
      const previousTool = previous && requestedTool(previous);
      const previousNative = previous && matrizUrl(previous);
      const chartReplaced = navigationType === "replace" && chartCanonicalization(previousNative, native);
      if (requested && (deferred?.copied && deferred.address.href === address.href
        || toolCopiedToAnotherScreen(previous, native, requested, navigationType))) {
        // A native navigation copied our query to a different screen. Only clear the new entry.
        updateUrl(native.href, "replaceState");
        closeFromNavigation();
        return;
      }
      const monitorCanonicalization = navigationType === "replace" && previousTool === "ratios"
        && previousNative?.href === native.href;
      const repairs = chartReplaced ? chartUrlRepairs : monitorCanonicalization ? monitorUrlRepairs : undefined;
      if (!requested && previousTool && repairs && repairs.current < 2) {
        // Allow startup rewrites without fighting a site that keeps removing the route.
        repairs.current++;
        updateUrl(toolUrl(native.href, previousTool), "replaceState");
        return;
      }
      observedUrl.current = location.href;
      if (!requested) {
        closeFromNavigation();
        return;
      }
      if (requested !== previousTool) openPanel(requested);
    };
    const navigation = (window as Window & { navigation?: EventTarget }).navigation;
    if (navigation) navigation.addEventListener("currententrychange", openFromUrl);
    else {
      window.addEventListener("popstate", openFromUrl);
      window.addEventListener("hashchange", openFromUrl);
    }
    openFromUrl();
    return () => {
      navigation?.removeEventListener("currententrychange", openFromUrl);
      window.removeEventListener("popstate", openFromUrl);
      window.removeEventListener("hashchange", openFromUrl);
    };
  }, [workspaceReady]);

  useEffect(() => {
    if (!presetRequest || !matrizWorkspaceReady()) return;
    openPanel("presets", presetRequest.returnFocus);
    navigateToTool("presets");
  }, [presetRequest]);

  useEffect(() => {
    if (panelOpen && selectedTool === "menu" && navigationReady) {
      setTab(current => current === "menu" ? menuTool : current);
    }
  }, [panelOpen, selectedTool, navigationReady, menuTool]);

  useEffect(() => {
    if (!observeRail || !slot) {
      setRailVisible(false);
      return;
    }
    // Keep the grouped tabs available when Matriz hides the desktop bar.
    const resize = new ResizeObserver(([{ contentRect }]) => {
      setRailVisible(contentRect.width > 0 && contentRect.height > 0);
    });
    resize.observe(slot);
    return () => resize.disconnect();
  }, [observeRail, slot]);

  useEffect(() => {
    if (panelOpen) closeButton.current?.focus();
  }, [panelOpen, presetRequest]);

  useEffect(() => {
    if (!panelOpen || !panel.current) return;
    let frame = 0;
    const update = () => {
      if (!panel.current) return;
      // The panel background follows Matriz's theme; its child editor has its own palette.
      const channels = getComputedStyle(panel.current).backgroundColor.match(/[\d.]+/g)?.map(Number);
      if (!channels || channels.length < 3) return;
      const [r, g, b] = channels;
      setColorScheme((r * .2126 + g * .7152 + b * .0722) > 128 ? "light" : "dark");
    };
    update();
    const observer = new MutationObserver(records => {
      if (records.every(record => panel.current?.contains(record.target))) return;
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(update);
    });
    observer.observe(document.documentElement, { attributes: true, childList: true, subtree: true,
      attributeFilter: ["class", "style", "href", "media"] });
    return () => { observer.disconnect(); cancelAnimationFrame(frame); };
  }, [panelOpen]);

  useEffect(() => {
    const item = document.createElement("div");
    item.className = "ct-free-settings-slot";
    let bar: Element | null = null;
    const reconcile = () => {
      const ready = matrizWorkspaceReady();
      bar = ready ? document.querySelector(barSelector) : null;
      if (item.parentElement !== bar) {
        if (bar) bar.append(item);
        else item.remove();
      }
      setSlot(bar ? item : null);
      setWorkspaceReady(ready);
    };
    reconcile();
    const stop = observePageStructure(({ elements }) => {
      if (bar && (!bar.isConnected || item.parentElement !== bar) || containsChangedElements(elements, workspaceChangeSelector)) reconcile();
    });
    return () => { stop(); item.remove(); };
  }, []);

  useEffect(() => {
    if (!panelOpen) return;
    let frame = 0;
    const update = () => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(() => {
        const next = bounds();
        setPosition(previous => Object.keys(next).every(key => next[key as keyof typeof next] === previous[key as keyof typeof previous]) ? previous : next);
        // The fixed drawer slides independently of the toolbar without resizing.
        if (document.querySelector(drawerSelector)?.getAnimations?.().some(animation => animation.pending || animation.playState === "running")) update();
      });
    };
    const resize = new ResizeObserver(update);
    const toolState = new MutationObserver(update);
    let observed: Element[] = [];
    const bind = () => {
      const nodes = boundarySelectors.map(selector => document.querySelector(selector)).filter((node): node is Element => node !== null);
      if (nodes.length === observed.length && nodes.every((node, index) => node === observed[index])) return;
      resize.disconnect(); observed = nodes;
      toolState.disconnect();
      nodes.forEach(node => {
        resize.observe(node);
        if (node.matches(`${toolsSelector}, ${drawerSelector}`)) toolState.observe(node, { attributes: true, attributeFilter: ["class", "style", "hidden"] });
      });
      update();
    };
    bind(); update();
    const structureSelector = boundarySelectors.join(", ");
    const stop = observePageStructure(({ elements }) => {
      if (observed.some(node => !node.isConnected) || containsChangedElements(elements, structureSelector)) bind();
    });
    const navigate = (event: MouseEvent) => {
      if (sameTabClick(event) && event.target instanceof Element) {
        const item = event.target.closest<HTMLAnchorElement>(`${barSelector} a.Item, ${headerSelector} a.NavItem`);
        if (item && (!item.target || item.target === "_self") && !item.closest(".ct-free-settings-slot")
          && matrizUrl(item.href).href === matrizUrl(location.href).href) hidePanel();
      }
    };
    document.addEventListener("click", navigate, true);
    window.addEventListener("resize", update);
    return () => {
      cancelAnimationFrame(frame); resize.disconnect(); toolState.disconnect(); stop();
      document.removeEventListener("click", navigate, true);
      window.removeEventListener("resize", update);
    };
  }, [panelOpen]);

  function updateUrl(href: string, method: "pushState" | "replaceState") {
    observedUrl.current = href;
    if (href === location.href) return;
    if (method === "pushState") {
      chartUrlRepairs.current = 0;
      monitorUrlRepairs.current = 0;
    }
    history[method](history.state, "", href);
  }

  function hidePanel() {
    pendingMarketPath.current = "";
    setOpen(false);
    const href = matrizUrl(location.href).href;
    updateUrl(href, "pushState");
    setHostUrl(href);
  }

  function close() {
    hidePanel();
    focusLauncher();
  }

  const activeShortcut = splitNavigation ? shortcutTabs.find(tool => tool.id === tab) : undefined;
  const settingsSelected = panelOpen && !activeShortcut;
  const menuRoute = navigationReady ? menuTool : "menu";
  return <>
    {workspaceReady && slot && createPortal(<>
      <a className={`Item ct-free-settings-item${settingsSelected ? " selected" : ""}`} href={toolUrl(hostUrl, menuRoute)}
        aria-label="Configuración (ChuchoTriz)" title="Configuración · ChuchoTriz"
        aria-controls="ct-free-settings-panel" aria-expanded={settingsSelected} aria-current={settingsSelected ? "page" : undefined}
        onClick={event => {
          if (!sameTabClick(event)) return;
          event.preventDefault();
          const trigger = event.currentTarget;
          openPanel(menuRoute, () => trigger);
          navigateToTool(menuRoute);
        }}>
        <img src={chuchotrizIcon} width="20" height="20" alt="" />
      </a>
      {splitNavigation && shortcutTabs.map(tool => {
        const selected = panelOpen && tab === tool.id;
        return <a key={tool.id} href={toolUrl(hostUrl, tool.id)}
          className={`ct-free-tool-shortcut${selected ? " selected" : ""}`}
          aria-label={tool.label} title={tool.label} aria-controls="ct-free-settings-panel"
          aria-expanded={selected} aria-current={selected ? "page" : undefined}
          onClick={event => {
            if (!sameTabClick(event)) return;
            event.preventDefault();
            const trigger = event.currentTarget;
            openPanel(tool.id, () => trigger);
            navigateToTool(tool.id);
          }}>
          <ToolbarIcon name={tool.icon} />
        </a>;
      })}
    </>, slot)}
    {workspaceReady && visited && <section ref={panel} id="ct-free-settings-panel" className="ct-free-settings-panel" style={position}
      data-color-scheme={colorScheme}
      aria-label={activeShortcut ? `ChuchoTriz · ${activeShortcut.label}` : "Configuración de ChuchoTriz"} hidden={!panelOpen}
      onKeyDownCapture={event => {
        // A dialog rendered through a portal handles Escape outside this panel.
        if (event.key !== "Escape" || !event.currentTarget.contains(event.target as Node)) return;
        const popover = typeof HTMLElement.prototype.hidePopover === "function"
          ? event.currentTarget.querySelector<HTMLElement>('[popover="hint"]:popover-open')
            ?? event.currentTarget.querySelector<HTMLElement>('[popover="auto"]:popover-open') : null;
        if (popover) {
          popover.hidePopover();
          if (event.target !== closeButton.current) {
            event.preventDefault(); event.stopPropagation(); return;
          }
        }
        if (event.target instanceof Element && event.target.closest("[data-ct-inline-editor]:not(details), details[open][data-ct-inline-editor]")) return;
        if (event.target instanceof HTMLInputElement && event.target.getAttribute("role") === "searchbox" && event.target.value) return;
        event.preventDefault(); event.stopPropagation(); close();
      }}>
      <ChuchoTrizTools tab={tab} onTabChange={tool => { setTab(tool); navigateToTool(tool); }} embedded
        operationsOpen={selectedTool === "executions"} onOperationsChange={open => {
          const route = open ? "executions" : "simulator";
          setTab(route);
          navigateToTool(route);
        }}
        active={panelOpen && (selectedTool !== "menu" || navigationReady)}
        marketPath={new URL(hostUrl).pathname} onMarketPanel={navigateMarketPanel}
        tabHref={tool => toolUrl(hostUrl, tool)}
        splitNavigation={splitNavigation} presetRequest={presetRequest} sidebarPreference={sidebar} headerAction={
        <button ref={closeButton} type="button" aria-label="Volver a Matriz" onClick={close}><ToolbarIcon name="close" /></button>
      } />
    </section>}
  </>;
}
