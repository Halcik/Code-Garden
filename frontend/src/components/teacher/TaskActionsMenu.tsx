import { useLayoutEffect, useRef, useState } from "react";
import type { ReactNode } from "react";
import { createPortal } from "react-dom";

export default function TaskActionsMenu({ anchor, id, label, children }: {
  anchor: HTMLButtonElement; id: string; label: string; children: ReactNode;
}) {
  const menu = useRef<HTMLDivElement>(null);
  const [position, setPosition] = useState({ top: 0, left: 0 });
  useLayoutEffect(() => {
    function place() {
      const rect = anchor.getBoundingClientRect();
      const bounds = menu.current?.getBoundingClientRect();
      const width = bounds?.width || 220;
      const height = bounds?.height || 0;
      const below = rect.bottom + 4;
      setPosition({
        left: Math.max(8, Math.min(rect.right - width, window.innerWidth - width - 8)),
        top: Math.max(8, below + height <= window.innerHeight - 8 ? below : rect.top - height - 4),
      });
    }
    place();
    menu.current?.querySelector<HTMLElement>("button:not(:disabled), a[href]")?.focus({ preventScroll: true });
    window.addEventListener("resize", place);
    window.addEventListener("scroll", place, true);
    const observer = typeof ResizeObserver === "undefined" ? null : new ResizeObserver(place);
    if (menu.current) observer?.observe(menu.current);
    return () => {
      window.removeEventListener("resize", place);
      window.removeEventListener("scroll", place, true);
      observer?.disconnect();
    };
  }, [anchor]);
  // Outside the scrollable table so the complete action list remains visible.
  return createPortal(<div ref={menu} id={id} role="group" aria-label={label}
    className="teacher-action-menu teacher-layout" style={position}>{children}</div>, document.body);
}
