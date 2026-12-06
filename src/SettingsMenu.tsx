import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import ChuchoTrizTools, { sameTabClick, toolTabs, type ChuchoTrizTool } from "./ChuchoTrizTools";
import type { PresetEditorRequest } from "./InstrumentPresetsOptions";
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
  presets: "configuracion",
} as const satisfies Record<ChuchoTrizTool | "menu", string>;
type MenuRoute = keyof typeof toolPaths;
const pathTools = new Map(Object.entries(toolPaths).map(([tool, path]) => [path as string, tool as MenuRoute]));
const sidebarShortcutsKey = "ChuchoTrizSidebarShortcuts";
const shortcutTabs = toolTabs.filter(tool => tool.id !== "presets");
const headerSelector = ".HeaderDMA";
const toolsSelector = "#ToolPanel";
const drawerSelector = "#ToolPanel .ToolContent";
const boundarySelectors = [headerSelector, barSelector, toolsSelector, drawerSelector, "#MiniOrderForm", ".MobileHeaderDma", ".MobileFooterDma"];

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

function documentOpenedWithMonitor(native: URL) {
  const entry = performance.getEntriesByType("navigation")[0];
  if (!entry) return false;
  const original = new URL(entry.name);
  return requestedTool(original) === "ratios" && matrizUrl(original).href === native.href;
}

function bounds() {
  const [header, bar, tools, drawer, ticket, mobileHeader, mobileFooter] = boundarySelectors.map(selector => {
    const rect = document.querySelector(selector)?.getBoundingClientRect();
    return rect && rect.width > 0 && rect.height > 0 ? rect : undefined;
  });
  return {
    top: Math.max(0, header?.bottom ?? 0, mobileHeader?.bottom ?? 0), left: Math.max(0, bar?.right ?? 0),
    right: Math.max(0, innerWidth - Math.min(tools?.left ?? innerWidth, drawer?.left ?? innerWidth)),
    bottom: Math.max(0, ticket ? innerHeight - ticket.top : 0, mobileFooter ? innerHeight - mobileFooter.top : 0),
  };
}

export type PresetSettingsRequest = PresetEditorRequest & { returnFocus: () => HTMLElement | null };

function useSidebarShortcuts() {
  const [enabled, setEnabled] = useState<boolean | null>(null);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const revision = useRef(0);

  useEffect(() => {
    let disposed = false;
    const initialRevision = revision.current;
    const handleChange = (changes: Record<string, chrome.storage.StorageChange>, area: string) => {
      if (area !== "local" || !(sidebarShortcutsKey in changes)) return;
      revision.current++;
      setEnabled(changes[sidebarShortcutsKey].newValue === true);
      setError("");
    };
    chrome.storage.onChanged.addListener(handleChange);
    void chrome.storage.local.get(sidebarShortcutsKey).then(values => {
      if (!disposed && revision.current === initialRevision) setEnabled(values[sidebarShortcutsKey] === true);
    }, () => {
      if (disposed || revision.current !== initialRevision) return;
      setEnabled(false);
      setError("No se pudo leer la preferencia de la barra izquierda.");
    });
    return () => { disposed = true; chrome.storage.onChanged.removeListener(handleChange); };
  }, []);

  async function save(next: boolean) {
    const beforeSave = revision.current;
    setSaving(true);
    setError("");
    try {
      await chrome.storage.local.set({ [sidebarShortcutsKey]: next });
      if (revision.current === beforeSave) setEnabled(next);
    } catch {
      setError("No se pudo guardar la preferencia. Volvé a intentar.");
    } finally {
      setSaving(false);
    }
  }

  return { enabled, saving, error, save };
}

export function SettingsMenu({ presetRequest }: { presetRequest?: PresetSettingsRequest }) {
  const [slot, setSlot] = useState<HTMLElement | null>(null);
  const [open, setOpen] = useState(false);
  const [visited, setVisited] = useState(false);
  const [selectedTool, setTab] = useState<MenuRoute>("menu");
  const [hostUrl, setHostUrl] = useState(() => matrizUrl(location.href).href);
  const observedUrl = useRef("");
  const pendingMarketPath = useRef("");
  const chartUrlRepairs = useRef(0);
  const monitorUrlRepairs = useRef(0);
  const [position, setPosition] = useState(bounds);
  const closeButton = useRef<HTMLButtonElement>(null);
  const returnFocus = useRef<PresetSettingsRequest["returnFocus"] | null>(null);
  const panel = useRef<HTMLElement>(null);
  const [colorScheme, setColorScheme] = useState("dark");
  const sidebar = useSidebarShortcuts();
  const [railVisible, setRailVisible] = useState(false);
  const observeRail = sidebar.enabled === true && slot !== null;
  const navigationReady = sidebar.enabled !== null;
  const splitNavigation = observeRail && railVisible;
  const menuTool = sidebar.enabled === true ? "presets" : "ratios";
  const tab = selectedTool === "menu" ? menuTool : selectedTool;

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
    else updateUrl(href, "pushState");
  }

  function navigateMarketPanel(path: string) {
    if (!marketPanel(path)) return;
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
    const openFromUrl = (event?: Event) => {
      if (observedUrl.current === location.href) return;
      const previous = observedUrl.current ? new URL(observedUrl.current) : undefined;
      const address = new URL(location.href);
      const requested = requestedTool(address);
      if (pendingMarketPath.current) {
        const expected = pendingMarketPath.current;
        pendingMarketPath.current = "";
        if (address.pathname === expected) {
          const native = matrizUrl(address);
          setHostUrl(native.href);
          // The map is already open and focus stays on its selector.
          // Let the host finish committing its native route first.
          queueMicrotask(() => { if (location.href === address.href) updateUrl(toolUrl(native.href, "heatmap"), "replaceState"); });
          return;
        }
      }
      const native = matrizUrl(address);
      setHostUrl(native.href);
      const navigationType = (event as (Event & { navigationType?: string }) | undefined)?.navigationType;
      if (navigationType !== "replace") {
        chartUrlRepairs.current = 0;
        monitorUrlRepairs.current = 0;
      }
      if (!previous && !requested && documentOpenedWithMonitor(native)) {
        // The dashboard can canonicalize its address before this effect is mounted.
        monitorUrlRepairs.current++;
        openPanel("ratios");
        updateUrl(toolUrl(native.href, "ratios"), "replaceState");
        return;
      }
      const previousTool = previous && requestedTool(previous);
      const previousNative = previous && matrizUrl(previous);
      const chartCanonicalization = navigationType === "replace" && native.pathname.startsWith("/security/")
        && previousNative?.pathname === native.pathname && previousNative.hash === native.hash
        && native.searchParams.has("interval");
      if ((navigationType === "push" || navigationType === "replace")
        && requested && previousTool === requested && previousNative?.href !== native.href && !chartCanonicalization) {
        // A native navigation copied our query to a different screen. Only clear the new entry.
        updateUrl(native.href, "replaceState");
        closeFromNavigation();
        return;
      }
      const monitorCanonicalization = navigationType === "replace" && previousTool === "ratios"
        && previousNative?.href === native.href;
      const repairs = chartCanonicalization ? chartUrlRepairs : monitorCanonicalization ? monitorUrlRepairs : undefined;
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
  }, []);

  useEffect(() => {
    if (!presetRequest) return;
    openPanel("presets", presetRequest.returnFocus);
    navigateToTool("presets");
  }, [presetRequest]);

  useEffect(() => {
    if (open && selectedTool === "menu" && navigationReady) {
      setTab(current => current === "menu" ? menuTool : current);
    }
  }, [open, selectedTool, navigationReady, menuTool]);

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
    if (open) closeButton.current?.focus();
  }, [open, presetRequest]);

  useEffect(() => {
    if (!open || !panel.current) return;
    let frame = 0;
    const update = () => {
      // The panel background follows Matriz's theme; its child editor has its own palette.
      const channels = getComputedStyle(panel.current!).backgroundColor.match(/[\d.]+/g)?.map(Number);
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
  }, [open]);

  useEffect(() => {
    const item = document.createElement("div");
    item.className = "ct-free-settings-slot";
    let bar: Element | null = null;
    const attach = () => {
      bar = document.querySelector(barSelector);
      if (bar && item.parentElement !== bar) bar.append(item);
      setSlot(bar ? item : null);
    };
    attach();
    const stop = observePageStructure(({ elements }) => {
      if (bar && (!bar.isConnected || item.parentElement !== bar) || containsChangedElements(elements, barSelector)) attach();
    });
    return () => { stop(); item.remove(); };
  }, []);

  useEffect(() => {
    if (!open) return;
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
  }, [open]);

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
  const settingsSelected = open && !activeShortcut;
  const menuRoute = navigationReady ? menuTool : "menu";
  return <>
    {slot && createPortal(<>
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
        const selected = open && tab === tool.id;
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
    {visited && <section ref={panel} id="ct-free-settings-panel" className="ct-free-settings-panel" style={position}
      data-color-scheme={colorScheme}
      aria-label={activeShortcut ? `ChuchoTriz · ${activeShortcut.label}` : "Configuración de ChuchoTriz"} hidden={!open}
      onKeyDownCapture={event => {
        // A dialog rendered through a portal handles Escape outside this panel.
        if (event.key !== "Escape" || !event.currentTarget.contains(event.target as Node)) return;
        const popover = typeof HTMLElement.prototype.hidePopover === "function"
          ? event.currentTarget.querySelector<HTMLElement>('[popover="hint"]:popover-open')
            ?? event.currentTarget.querySelector<HTMLElement>('[popover="auto"]:popover-open') : null;
        if (popover) {
          event.preventDefault(); event.stopPropagation(); popover.hidePopover(); return;
        }
        if (event.target instanceof Element && event.target.closest("[data-ct-inline-editor]")) return;
        if (event.target instanceof HTMLInputElement && event.target.getAttribute("role") === "searchbox" && event.target.value) return;
        event.preventDefault(); event.stopPropagation(); close();
      }}>
      <ChuchoTrizTools tab={tab} onTabChange={tool => { setTab(tool); navigateToTool(tool); }} embedded
        active={open && (selectedTool !== "menu" || navigationReady)}
        marketPath={new URL(hostUrl).pathname} onMarketPanel={navigateMarketPanel}
        tabHref={tool => toolUrl(hostUrl, tool)}
        splitNavigation={splitNavigation} presetRequest={presetRequest} presetSettings={
          <div className="ct-sidebar-preference">
            <label>
              <input type="checkbox" checked={sidebar.enabled === true} disabled={!navigationReady}
                aria-disabled={sidebar.saving || undefined}
                onChange={event => {
                  if (sidebar.saving) return;
                  void sidebar.save(event.currentTarget.checked);
                }} />
              Mostrar herramientas en la barra izquierda
            </label>
            {sidebar.error && <span role="alert">{sidebar.error}</span>}
          </div>
        } headerAction={
        <button ref={closeButton} type="button" aria-label="Volver a Matriz" onClick={close}>×</button>
      } />
    </section>}
  </>;
}
