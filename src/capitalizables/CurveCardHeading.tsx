import { useEffect, useId, useRef, useState, type ReactNode } from "react";
import ToolbarIcon from "../ToolbarIcon";

function positionMethod(trigger: HTMLButtonElement, popup: HTMLParagraphElement) {
  const { clientWidth, clientHeight } = popup.ownerDocument.documentElement;
  const anchor = trigger.getBoundingClientRect();
  const margin = 10, gap = 4;
  const width = Math.min(320, clientWidth - margin * 2);
  const left = Math.max(margin, Math.min(anchor.right - width, clientWidth - width - margin));
  const anchorTop = Math.min(anchor.top, clientHeight - margin);
  const anchorBottom = Math.max(anchor.bottom, margin);
  const above = anchorTop - gap - margin;
  const below = clientHeight - anchorBottom - gap - margin;
  const placeAbove = below < 100 && above > below;
  popup.style.left = `${left}px`;
  popup.style.top = placeAbove ? "auto" : `${anchorBottom + gap}px`;
  popup.style.bottom = placeAbove ? `${clientHeight - anchorTop + gap}px` : "auto";
  popup.style.maxHeight = `${placeAbove ? above : below}px`;
}

function observeEarlierContent(button: HTMLButtonElement, reposition: () => void) {
  const view = button.closest(".ct-curve");
  const panel = view?.closest(".ct-free-settings-panel");
  const ancestors: Element[] = [];
  for (let element: Element | null = button; element && element !== view; element = element.parentElement) {
    ancestors.push(element);
  }
  const sizes = new ResizeObserver(reposition);
  function observeSizes() {
    sizes.disconnect();
    sizes.observe(button);
    for (const element of ancestors) {
      for (let sibling = element.previousElementSibling; sibling; sibling = sibling.previousElementSibling) sizes.observe(sibling);
    }
  }
  const structure = new MutationObserver(records => {
    if (records.some(record => record.type === "childList")) observeSizes();
    reposition();
  });
  for (const element of ancestors) {
    if (element.parentElement) structure.observe(element.parentElement, { childList: true });
  }
  if (panel) structure.observe(panel, { attributes: true, attributeFilter: ["style"] });
  observeSizes();
  return () => {
    sizes.disconnect();
    structure.disconnect();
  };
}

export default function CurveCardHeading({ title, children }: { title: string; children: ReactNode }) {
  const id = useId();
  const label = "Metodología y fuente";
  const nativePopover = typeof HTMLElement.prototype.showPopover === "function";
  const trigger = useRef<HTMLButtonElement>(null);
  const popup = useRef<HTMLParagraphElement>(null);
  const [open, setOpen] = useState(false);
  useEffect(() => {
    const button = trigger.current, method = popup.current;
    if (!open || !button || !method) return;
    let frame = 0;
    const reposition = () => {
      if (frame) return;
      frame = requestAnimationFrame(() => {
        frame = 0;
        positionMethod(button, method);
      });
    };
    const onScroll = (event: Event) => {
      const target = event.target;
      if (target === document || (target instanceof Element && target.contains(button))) reposition();
    };
    const stopObserving = observeEarlierContent(button, reposition);
    window.addEventListener("resize", reposition);
    document.addEventListener("scroll", onScroll, true);
    return () => {
      stopObserving();
      cancelAnimationFrame(frame);
      window.removeEventListener("resize", reposition);
      document.removeEventListener("scroll", onScroll, true);
    };
  }, [open]);

  return <div className="ct-curve-card-heading">
    <h3>{title}</h3>
    {nativePopover ? <>
      <button ref={trigger} className="ct-curve-method-trigger" type="button" aria-label={label} title={label}
        aria-controls={id} popoverTarget={id}><ToolbarIcon name="info" /></button>
      <p ref={popup} id={id} className="ct-curve-method ct-curve-method-popover" popover="auto"
        onBeforeToggle={event => {
          if (event.newState === "open" && trigger.current) positionMethod(trigger.current, event.currentTarget);
        }}
        onToggle={event => setOpen(event.newState === "open")}>{children}</p>
    </> : <details className="ct-curve-method-fallback" data-ct-inline-editor onKeyDown={event => {
      const details = event.currentTarget;
      if (event.key !== "Escape" || !details.open) return;
      event.preventDefault();
      event.stopPropagation();
      details.open = false;
      details.querySelector("summary")?.focus();
    }}>
      <summary className="ct-curve-method-trigger" aria-label={label} title={label}><ToolbarIcon name="info" /></summary>
      <p className="ct-curve-method">{children}</p>
    </details>}
  </div>;
}
