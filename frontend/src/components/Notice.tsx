import type { ReactNode } from "react";
import "../styles/notice.css";

export type NoticeVariant = "saving" | "success" | "error" | "warning" | "info";

/** Inline feedback stays next to the operation, including retry actions. */
export default function Notice({ variant = "info", children, className = "", id, live = true }: {
  variant?: NoticeVariant;
  children: ReactNode;
  className?: string;
  id?: string;
  live?: boolean;
}) {
  if (children === "" || children === null || children === undefined || children === false) return null;
  return <div id={id} className={`app-notice app-notice--${variant} ${className}`.trim()}
    role={!live ? "note" : variant === "error" ? "alert" : "status"} aria-atomic={live ? "true" : undefined}>
    <svg className="app-notice__icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      {variant === "saving" ? <path d="M12 3a9 9 0 1 1-9 9" />
        : variant === "success" ? <><circle cx="12" cy="12" r="9" /><path d="m8 12 3 3 5-6" /></>
        : variant === "warning" ? <><path d="m12 3 10 18H2Z" /><path d="M12 9v4m0 4h.01" /></>
        : variant === "error" ? <><circle cx="12" cy="12" r="9" /><path d="m9 9 6 6m0-6-6 6" /></>
        : <><circle cx="12" cy="12" r="9" /><path d="M12 11v6m0-10h.01" /></>}
    </svg>
    <div className="app-notice__content">{children}</div>
  </div>;
}
