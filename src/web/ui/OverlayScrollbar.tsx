import { useEffect, useRef, useState, type PointerEvent } from "react";

const EDGE = 14;
const MIN_THUMB = 24;
const HIDE_AFTER = 900;
const OPT_OUT = "no-scrollbar";

interface Thumb {
  left: number;
  top: number;
  height: number;
}

function hasThumb(element: HTMLElement): boolean {
  return element.scrollHeight > element.clientHeight && !element.classList.contains(OPT_OUT);
}

function scrollableAncestor(node: EventTarget | null): HTMLElement | null {
  for (let element = node instanceof HTMLElement ? node : null; element; element = element.parentElement) {
    if (element.classList.contains(OPT_OUT)) continue;
    const overflow = getComputedStyle(element).overflowY;
    if ((overflow === "auto" || overflow === "scroll") && element.scrollHeight > element.clientHeight) return element;
  }
  return null;
}

function measure(element: HTMLElement): Thumb {
  const rect = element.getBoundingClientRect();
  const height = Math.max(MIN_THUMB, (element.clientHeight / element.scrollHeight) * rect.height);
  const travel = rect.height - height;
  const progress = element.scrollTop / (element.scrollHeight - element.clientHeight);
  return { left: rect.right - 8, top: rect.top + travel * progress, height };
}

export function OverlayScrollbar() {
  const [thumb, setThumb] = useState<Thumb | null>(null);
  const [visible, setVisible] = useState(false);
  const target = useRef<HTMLElement | null>(null);
  const dragging = useRef<{ startY: number; startScroll: number } | null>(null);
  const hideTimer = useRef<number>(0);

  useEffect(() => {
    const show = (element: HTMLElement) => {
      target.current = element;
      setThumb(measure(element));
      setVisible(true);
      window.clearTimeout(hideTimer.current);
      hideTimer.current = window.setTimeout(() => {
        if (!dragging.current) setVisible(false);
      }, HIDE_AFTER);
    };
    const onScroll = (event: Event) => {
      const element = event.target;
      if (element instanceof HTMLElement && hasThumb(element)) show(element);
    };
    const onMove = (event: globalThis.PointerEvent) => {
      if (dragging.current) return;
      const element = scrollableAncestor(event.target);
      if (element && event.clientX >= element.getBoundingClientRect().right - EDGE) show(element);
    };
    document.addEventListener("scroll", onScroll, true);
    document.addEventListener("pointermove", onMove);
    return () => {
      document.removeEventListener("scroll", onScroll, true);
      document.removeEventListener("pointermove", onMove);
      window.clearTimeout(hideTimer.current);
    };
  }, []);

  const onPointerDown = (event: PointerEvent<HTMLDivElement>) => {
    const element = target.current;
    if (!element?.isConnected) return;
    event.preventDefault();
    event.currentTarget.setPointerCapture(event.pointerId);
    dragging.current = { startY: event.clientY, startScroll: element.scrollTop };
    window.clearTimeout(hideTimer.current);
  };

  const onPointerMove = (event: PointerEvent<HTMLDivElement>) => {
    const element = target.current;
    if (!dragging.current || !element?.isConnected) return;
    const rect = element.getBoundingClientRect();
    const ratio = (element.scrollHeight - element.clientHeight) / Math.max(1, rect.height - (thumb?.height ?? MIN_THUMB));
    element.scrollTop = dragging.current.startScroll + (event.clientY - dragging.current.startY) * ratio;
  };

  const onPointerUp = (event: PointerEvent<HTMLDivElement>) => {
    dragging.current = null;
    event.currentTarget.releasePointerCapture(event.pointerId);
    hideTimer.current = window.setTimeout(() => setVisible(false), HIDE_AFTER);
  };

  if (!thumb) return null;
  return (
    <div
      className={`overlay-scrollbar${visible ? " is-visible" : ""}`}
      style={{ left: thumb.left, top: thumb.top, height: thumb.height }}
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={onPointerUp}
      onPointerCancel={onPointerUp}
    />
  );
}
