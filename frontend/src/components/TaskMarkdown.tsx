import Markdown from "react-markdown";
import type { MouseEvent } from "react";
import "../styles/task-markdown.css";

const allowedElements = ["p", "h1", "h2", "h3", "h4", "h5", "h6", "strong", "em",
  "ul", "ol", "li", "code", "pre", "blockquote", "a", "hr", "br"];

function openMarkdownLink(event: MouseEvent<HTMLAnchorElement>, href?: string) {
  if (!href) { event.preventDefault(); return; }
  if (event.defaultPrevented || event.button !== 0 || event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) return;
  event.preventDefault();
  event.stopPropagation();
  // Open synchronously in the click gesture; never navigate the editor tab.
  window.open(href, "_blank", "noopener,noreferrer");
}

export default function TaskMarkdown({ children, className = "" }: { children: string; className?: string }) {
  // Keep raw HTML as text and retain the library's safe URL transformation.
  // No raw HTML plugins or innerHTML: content becomes ordinary React elements.
  return <div className={`task-markdown ${className}`.trim()}>
    <Markdown allowedElements={allowedElements} components={{
      a: ({ href, title, children }) => <a href={href} title={title} target="_blank" rel="noopener noreferrer" onClick={event => openMarkdownLink(event, href)}>{children}</a>,
    }}>{children}</Markdown>
  </div>;
}
