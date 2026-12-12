import { afterEach, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import TaskMarkdown from "./TaskMarkdown";

afterEach(() => { cleanup(); vi.restoreAllMocks(); });

it("renders educational Markdown with semantic headings, emphasis, lists and code", () => {
  const { container } = render(<TaskMarkdown>{[
    "# Nagłówek", "", "## Przykład", "", "To **ważne**: użyj `len(values)`.", "",
    "- Pierwszy element", "- Drugi element", "  - Zagnieżdżony", "",
    "1. Wczytaj dane", "2. Oblicz wynik", "", "```python", "for i in range(3):", "    print(i)", "```",
  ].join("\n")}</TaskMarkdown>);
  expect(screen.getByRole("heading", { level: 1, name: "Nagłówek" })).toBeTruthy();
  expect(screen.getByRole("heading", { level: 2, name: "Przykład" })).toBeTruthy();
  expect(screen.getByText("ważne").tagName).toBe("STRONG");
  expect(screen.getByText("len(values)").tagName).toBe("CODE");
  expect(container.querySelectorAll("ul")).toHaveLength(2);
  expect(container.querySelectorAll("ol > li")).toHaveLength(2);
  expect(container.querySelector("pre > code")?.textContent).toBe("for i in range(3):\n    print(i)\n");
  expect(container.querySelector("pre > code")?.className).toBe("language-python");
});

it("preserves plain text, soft line breaks, paragraphs and escaped programming examples", () => {
  const { container } = render(<TaskMarkdown>{"Opis zadania\nDruga linia\n\nKolejny akapit: x < 5 && y > 0.\n\n    print('indented code')"}</TaskMarkdown>);
  expect(screen.getByText("Opis zadania Druga linia").textContent).toBe("Opis zadania\nDruga linia");
  expect(container.querySelectorAll("p")).toHaveLength(2);
  expect(screen.getByText("Kolejny akapit: x < 5 && y > 0.")).toBeTruthy();
  expect(container.querySelector("pre code")?.textContent).toBe("print('indented code')\n");
});

it("renders HTML as inert text and never creates executable or embedded elements", () => {
  const payload = '<script>alert(1)</script>\n\n<img src=x onerror="alert(1)">\n\n<svg onload="alert(1)"><a href="javascript:alert(1)">x</a></svg>\n\n<iframe srcdoc="<script>alert(1)</script>"></iframe>\n\n<a onclick="alert(1)" href="javascript:alert(1)">HTML link</a>';
  const { container } = render(<TaskMarkdown>{payload}</TaskMarkdown>);
  expect(container.querySelector("script, img, svg, iframe, a, object, embed, style")).toBeNull();
  expect(container.textContent).toContain("<script>alert(1)</script>");
  for (const element of container.querySelectorAll("*")) {
    expect(element.getAttributeNames().some(name => name.startsWith("on"))).toBe(false);
  }
});

it.each([
  "javascript:alert%281%29", "JaVaScRiPt:alert%281%29", "&#x6a;avascript:alert%281%29",
  "java&#x09;script:alert%281%29", "vbscript:msgbox%281%29", "data:text/html;base64,PHNjcmlwdD4=",
])("blocks unsafe Markdown link destinations: %s", url => {
  const open = vi.spyOn(window, "open").mockReturnValue(null);
  const { container } = render(<TaskMarkdown>{`[link](${url})`}</TaskMarkdown>);
  expect(screen.getByText("link")).toBeTruthy();
  for (const anchor of container.querySelectorAll("a")) {
    expect(anchor.getAttribute("href")).toBe("");
    fireEvent.click(anchor);
  }
  expect(open).not.toHaveBeenCalled();
});

it("keeps safe links and displays executable-looking code as code", () => {
  render(<TaskMarkdown>{"[Dokumentacja](https://docs.python.org/3/)\n\n```html\n<script>alert(1)</script>\n```"}</TaskMarkdown>);
  expect(screen.getByRole("link", { name: "Dokumentacja" }).getAttribute("href")).toBe("https://docs.python.org/3/");
  expect(screen.getByRole("link", { name: "Dokumentacja" }).getAttribute("target")).toBe("_blank");
  expect(screen.getByRole("link", { name: "Dokumentacja" }).getAttribute("rel")).toBe("noopener noreferrer");
  expect(screen.getByText("<script>alert(1)</script>").tagName).toBe("CODE");
});
