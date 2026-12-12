import { afterEach, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import TaskPreviewDialog from "./TaskPreviewDialog";
import { apiFetch } from "../../api/client";

vi.mock("../../api/client", () => ({ apiFetch: vi.fn() }));
vi.mock("../PythonCodeEditor", () => ({ default: (props: { value: string; readOnly: boolean; ariaLabel: string }) =>
  <textarea aria-label={props.ariaLabel} value={props.value} readOnly={props.readOnly} /> }));
afterEach(() => { cleanup(); vi.clearAllMocks(); vi.restoreAllMocks(); });

const task = { title: "Pętle", topic: "Python", description: "## Cel", instructions: "Użyj **pętli**.",
  theory: "Kod `range(3)`", starter_code: "for i in range(3):\n    print(i)",
  difficulty: "EASY", task_type: "STANDARD", estimated_time_minutes: "15" };
const items = [{ title: "Kierunek", content: "Wczytaj dane." }, { title: "Schemat", content: "Użyj pętli." }];

it("opens links from every material panel in a new tab without navigating the preview", () => {
  const open = vi.spyOn(window, "open").mockReturnValue(null);
  const onClose = vi.fn();
  render(<TaskPreviewDialog task={{ ...task,
    description: "[Link w opisie](https://example.com/description)",
    instructions: "[Link w poleceniu](https://example.com/instructions)",
    theory: "[Link w teorii](https://example.com/theory)",
  }} hints={{ items: [], loading: false, failed: false }} onClose={onClose} />);
  const dialog = within(screen.getByRole("dialog", { name: "Podgląd zadania" }));
  for (const [label, url] of [
    ["Link w opisie", "https://example.com/description"],
    ["Link w poleceniu", "https://example.com/instructions"],
    ["Link w teorii", "https://example.com/theory"],
  ]) {
    const link = dialog.getByRole("link", { name: label });
    expect(link.getAttribute("target")).toBe("_blank");
    const click = new MouseEvent("click", { bubbles: true, cancelable: true, button: 0 });
    fireEvent(link, click);
    expect(click.defaultPrevented).toBe(true);
    expect(open).toHaveBeenLastCalledWith(url, "_blank", "noopener,noreferrer");
  }
  expect(open).toHaveBeenCalledTimes(3);
  expect(onClose).not.toHaveBeenCalled();
  expect(screen.getByRole("dialog", { name: "Podgląd zadania" })).toBeTruthy();
  expect(apiFetch).not.toHaveBeenCalled();
});

it("shows the student workspace and reveals hints locally without running or saving work", async () => {
  render(<TaskPreviewDialog task={task} hints={{ items, loading: false, failed: false }} onClose={vi.fn()} />);
  const dialog = within(screen.getByRole("dialog", { name: "Podgląd zadania" }));
  expect(dialog.getByRole("heading", { name: "Pętle" })).toBeTruthy();
  expect(dialog.getByText("Łatwy").closest(".student-chips")).toBeTruthy();
  expect(dialog.getByText("Standardowe")).toBeTruthy();
  expect(dialog.getByText("Szacowany czas: ~15 min")).toBeTruthy();
  expect(dialog.getByRole("heading", { name: "Wynik uruchomienia" })).toBeTruthy();
  expect(dialog.getByRole("heading", { name: "Testy automatyczne" })).toBeTruthy();
  const code = await dialog.findByRole("textbox", { name: "Kod startowy w podglądzie" }) as HTMLTextAreaElement;
  expect(code.readOnly).toBe(true); expect(code.value).toBe(task.starter_code);
  for (const name of ["Zapisz wersję roboczą", "Wyślij rozwiązanie", "Uruchom kod", "Sprawdź rozwiązanie"]) {
    const button = dialog.getByRole("button", { name }) as HTMLButtonElement;
    expect(button.disabled).toBe(true);
    fireEvent.click(button);
  }
  expect(dialog.getByText("Wykorzystane podpowiedzi: 0 z 2")).toBeTruthy();
  expect(dialog.queryByText(items[0].content)).toBeNull();
  fireEvent.click(dialog.getByRole("button", { name: "Pokaż podpowiedź" }));
  expect(dialog.getByText(items[0].content)).toBeTruthy();
  expect(dialog.getByText("Wykorzystane podpowiedzi: 1 z 2")).toBeTruthy();
  expect(dialog.queryByText(items[1].content)).toBeNull();
  fireEvent.click(dialog.getByRole("button", { name: "Pokaż kolejną podpowiedź" }));
  expect(dialog.getByText(items[1].content)).toBeTruthy();
  expect(dialog.getByText("Wszystkie podpowiedzi zostały wyświetlone.")).toBeTruthy();
  expect(apiFetch).not.toHaveBeenCalled();
});

it("shows a hint read failure without pretending the task has no hints", () => {
  render(<TaskPreviewDialog task={task} hints={{ items: [], loading: false, failed: true }} onClose={vi.fn()} />);
  expect(screen.getByRole("alert").textContent).toContain("odśwież ich listę");
  expect(screen.queryByText("Do tego zadania nie dodano podpowiedzi.")).toBeNull();
});
