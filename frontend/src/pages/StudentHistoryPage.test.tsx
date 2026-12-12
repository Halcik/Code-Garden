import { afterEach, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import StudentHistoryPage from "./StudentHistoryPage";
import { apiFetch } from "../api/client";
import { MemoryRouter } from "react-router-dom";

vi.mock("../api/client", () => ({ apiFetch: vi.fn() }));
afterEach(() => { cleanup(); vi.resetAllMocks(); });

const submission = { id: 8, task_id: 3, title: "Wycofane zadanie", version: 1,
  submitted_at: "2026-12-01T10:00:00Z", passed_tests: 0, failed_tests: 0, total_tests: 0,
  all_passed: false, review: { status: "ACCEPTED", feedback: "Dobra praca", reviewed_at: null } };

it("reads historical code and feedback without offering work actions", async () => {
  vi.mocked(apiFetch).mockImplementation(async path => Response.json(path.includes("?offset=")
    ? { items: [submission], total: 25, limit: 24, offset: 0 }
    : { ...submission, source_code: "print('history')", test_results: [], used_hints: [{ hint_id: 9, reveal_order: 1, revealed_at: submission.submitted_at }] }));
  render(<MemoryRouter initialEntries={["/student/tasks/history"]}><StudentHistoryPage /></MemoryRouter>);
  const table = await screen.findByRole("table");
  expect(within(table).getAllByRole("columnheader").map(cell => cell.textContent)).toEqual(["Zadanie", "Wersja", "Data oddania", "Testy", "Ocena", "Szczegóły"]);
  expect(within(table).getByText("Wycofane zadanie")).toBeTruthy();
  expect(within(table).getByText("#1")).toBeTruthy();
  expect(within(table).getByText("Zaakceptowane")).toBeTruthy();
  fireEvent.click(await screen.findByRole("button", { name: "Wycofane zadanie — wersja 1" }));
  expect(await screen.findByText("print('history')")).toBeTruthy();
  expect(screen.getByText("Dobra praca")).toBeTruthy();
  expect(screen.getByText("Wykorzystane podpowiedzi: 1")).toBeTruthy();
  expect(screen.queryByRole("textbox")).toBeNull();
  for (const name of ["Uruchom kod", "Sprawdź rozwiązanie", "Wyślij rozwiązanie", "Zapisz wersję roboczą"])
    expect(screen.queryByRole("button", { name })).toBeNull();
  fireEvent.click(screen.getByRole("button", { name: "Następna" }));
  await waitFor(() => expect(vi.mocked(apiFetch).mock.calls.some(([path]) => path === "/student/submissions?offset=24")).toBe(true));
  expect(screen.queryByText("print('history')")).toBeNull();
  expect(vi.mocked(apiFetch).mock.calls.every(([, options]) => !options?.method || options.method === "GET")).toBe(true);
});

it("shows a retry after a failed history request", async () => {
  vi.mocked(apiFetch).mockResolvedValueOnce(new Response(null, { status: 500 }));
  render(<MemoryRouter initialEntries={["/student/tasks/history"]}><StudentHistoryPage /></MemoryRouter>);
  expect(await screen.findByRole("alert")).toBeTruthy();
  vi.mocked(apiFetch).mockResolvedValueOnce(Response.json({ items: [], total: 0, limit: 24, offset: 0 }));
  fireEvent.click(screen.getByRole("button", { name: "Spróbuj ponownie" }));
  expect(await screen.findByText("Brak oddanych rozwiązań.")).toBeTruthy();
});
