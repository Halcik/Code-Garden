import { afterEach, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import Notice from "./Notice";

afterEach(cleanup);

it("announces failures and keeps retry actions accessible without moving focus", () => {
  const retry = vi.fn();
  render(<><button>Edytuj</button><Notice variant="error"><p>Nie zapisano zmian.</p><button onClick={retry}>Ponów zapis</button></Notice></>);
  screen.getByRole("button", { name: "Edytuj" }).focus();
  expect(screen.getByRole("alert").textContent).toContain("Nie zapisano zmian.");
  expect(document.activeElement).toBe(screen.getByRole("button", { name: "Edytuj" }));
  fireEvent.click(screen.getByRole("button", { name: "Ponów zapis" }));
  expect(retry).toHaveBeenCalledOnce();
});

it("uses distinct icons alongside the text and announces changing save states", () => {
  const { rerender } = render(<Notice variant="warning">Niezapisane zmiany</Notice>);
  const warningIcon = screen.getByRole("status").querySelector("svg")!.innerHTML;
  rerender(<Notice variant="saving">Zapisywanie…</Notice>);
  expect(screen.getByRole("status").textContent).toBe("Zapisywanie…");
  const savingIcon = screen.getByRole("status").querySelector("svg")!.innerHTML;
  rerender(<Notice variant="success">Zapisano</Notice>);
  expect(screen.getByRole("status").textContent).toBe("Zapisano");
  const successIcon = screen.getByRole("status").querySelector("svg")!;
  expect(successIcon.getAttribute("aria-hidden")).toBe("true");
  expect(new Set([warningIcon, savingIcon, successIcon.innerHTML]).size).toBe(3);
});

it("does not leave empty panels and can present a static note without a live region", () => {
  const { container, rerender } = render(<Notice variant="error">{""}</Notice>);
  expect(container.childElementCount).toBe(0);
  rerender(<Notice live={false}>Tylko do odczytu.</Notice>);
  expect(screen.getByRole("note").textContent).toBe("Tylko do odczytu.");
  expect(screen.queryByRole("status")).toBeNull();
});

it("renders server messages as text", () => {
  const { container } = render(<Notice variant="error">{'<img src=x onerror="alert(1)">'}</Notice>);
  expect(container.querySelector("img")).toBeNull();
  expect(screen.getByRole("alert").textContent).toContain("onerror");
});
