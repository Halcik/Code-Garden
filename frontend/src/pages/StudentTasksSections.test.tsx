import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, within, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import StudentTasksPage from "./StudentTasksPage";
import { apiFetch } from "../api/client";
import { taskUnderRevisionMessage } from "../api/studentTaskAccess";

vi.mock("../api/client", () => ({ apiFetch: vi.fn() }));
const retrySession = vi.fn();
vi.mock("../auth/AuthProvider", () => ({ useAuth: () => ({ retrySession }) }));
const task = { id: 7, title: "Z katalogu", description: "Opis", topic: "Python", difficulty: "EASY", task_type: "STANDARD", estimated_time_minutes: 15 };
function mount() { return render(<MemoryRouter><StudentTasksPage /></MemoryRouter>); }
beforeEach(() => {
  vi.resetAllMocks();
  vi.mocked(apiFetch).mockImplementation(async path => {
    const assigned = new URL(path, "http://localhost").searchParams.get("view") === "assigned";
    return Response.json({ items: [{ ...task, id: assigned ? 8 : 7, title: assigned ? "Od nauczyciela" : "Z katalogu" }], total: 1, limit: 24, offset: 0 });
  });
});
afterEach(cleanup);

it.each([false, true])("shows descriptions only for available assignments (available: %s)", async available => {
  vi.mocked(apiFetch).mockImplementation(async path => {
    const assigned = path.includes("view=assigned");
    const items = assigned ? [{ ...task, is_available: available }] : [];
    return Response.json({ items, total: items.length, limit: 24, offset: 0 });
  });
  mount();
  const section = within(screen.getByRole("region", { name: "Przypisane zadania" }));
  expect(await section.findByRole("link", { name: task.title })).toBeTruthy();
  expect(section.queryByText(taskUnderRevisionMessage) !== null).toBe(!available);
  expect(section.queryByText(task.description) !== null).toBe(available);
});

it.each([0, 3])("shows the overdue tab count only when positive: %s", async count => {
  vi.mocked(apiFetch).mockImplementation(async path => Response.json({ items: path.includes("view=catalog") ? [task] : [], total: path.includes("view=catalog") ? 1 : 0, limit: 24, offset: 0, overdue_count: count }));
  mount();
  await screen.findByRole("link", { name: "Z katalogu" });
  const button = await screen.findByRole("button", { name: count ? "Po terminie 3" : "Po terminie" });
  expect(button.querySelector(".student-view-count")?.textContent ?? null).toBe(count ? "3" : null);
});

it("filters overdue assignments without filtering the catalogue", async () => {
  mount();
  await screen.findByRole("link", { name: "Z katalogu" });
  fireEvent.click(await screen.findByRole("button", { name: "Po terminie" }));
  await waitFor(() => expect(vi.mocked(apiFetch).mock.calls.some(([path]) => path.includes("overdue=true") && path.includes("view=assigned"))).toBe(true));
  expect(vi.mocked(apiFetch).mock.calls.filter(([path]) => path.includes("view=catalog")).every(([path]) => !path.includes("overdue=true"))).toBe(true);
  expect(await screen.findByRole("link", { name: "Z katalogu" })).toBeTruthy();
});

it.each([false, true])("uses assigned overdue work rather than catalogue counts (assigned READY: %s)", async assignedReady => {
  vi.mocked(apiFetch).mockImplementation(async path => {
    const params = new URL(path, "http://localhost").searchParams;
    const assigned = params.get("view") === "assigned";
    const items = assigned
      ? assignedReady ? [{ ...task, id: 8, title: "Przypisane READY", is_overdue: true, deadline: "2020-01-01T12:00:00Z" }] : []
      : [{ ...task, title: "Nieprzypisane PUBLISHED" }];
    // Deliberately different catalogue count: it must not drive the badge.
    return Response.json({ items, total: items.length, limit: 24, offset: 0,
      overdue_count: assigned ? Number(assignedReady) : 9 });
  });
  mount();
  const button = await screen.findByRole("button", { name: assignedReady ? "Po terminie 1" : "Po terminie" });
  expect(button.querySelector(".student-view-count")?.textContent ?? null).toBe(assignedReady ? "1" : null);
  fireEvent.click(button);
  await waitFor(() => expect(vi.mocked(apiFetch).mock.calls.some(([path]) => path.includes("view=assigned") && path.includes("overdue=true"))).toBe(true));
  const assigned = within(screen.getByRole("region", { name: "Przypisane zadania" }));
  if (assignedReady) expect(await assigned.findByRole("link", { name: "Przypisane READY" })).toBeTruthy();
  else expect(await assigned.findByText("Brak zadań po terminie")).toBeTruthy();
  expect(assigned.queryByRole("link", { name: "Nieprzypisane PUBLISHED" })).toBeNull();
  expect(await within(screen.getByRole("region", { name: "Katalog zadań" })).findByRole("link", { name: "Nieprzypisane PUBLISHED" })).toBeTruthy();
  expect(await screen.findByRole("button", { name: assignedReady ? "Po terminie 1" : "Po terminie" })).toBeTruthy();
});

it("shows the deadline and independent overdue marker only on assigned cards", async () => {
  vi.mocked(apiFetch).mockImplementation(async path => Response.json({
    items: [{ ...task, deadline: path.includes("view=assigned") ? "2020-01-01T12:00:00Z" : null, is_overdue: path.includes("view=assigned"), progress_status: "IN_PROGRESS" }], total: 1, limit: 24, offset: 0,
  }));
  mount();
  const assigned = within(screen.getByRole("region", { name: "Przypisane zadania" }));
  expect(await assigned.findByText(/Termin:/)).toBeTruthy();
  expect(assigned.getByText(/po terminie/)).toBeTruthy();
  expect(assigned.getByText("W toku")).toBeTruthy();
  expect(within(screen.getByRole("region", { name: "Katalog zadań" })).queryByText(/Termin:/)).toBeNull();
});

it("shows assigned and catalogue cards together without a separate source switch", async () => {
  mount();
  const assigned = within(screen.getByRole("region", { name: "Przypisane zadania" }));
  const catalog = within(screen.getByRole("region", { name: "Katalog zadań" }));
  expect(await assigned.findByRole("link", { name: "Od nauczyciela" })).toBeTruthy();
  expect(await catalog.findByRole("link", { name: "Z katalogu" })).toBeTruthy();
  expect(screen.queryByRole("group", { name: "Źródło zadań" })).toBeNull();
  expect(screen.queryByRole("button", { name: "Z katalogu" })).toBeNull();
  expect(screen.getByRole("button", { name: /^Wszystkie/ })).toBeTruthy();
});

it("keeps the catalogue usable when the assigned section is empty", async () => {
  vi.mocked(apiFetch).mockImplementation(async path => Response.json({
    items: path.includes("view=assigned") ? [] : [task], total: path.includes("view=assigned") ? 0 : 1, limit: 24, offset: 0,
  }));
  mount();
  expect(await screen.findByText("Brak przypisanych zadań")).toBeTruthy();
  expect(await screen.findByRole("link", { name: "Z katalogu" })).toBeTruthy();
});

it("retries assigned tasks independently from the catalogue", async () => {
  let fail = true;
  vi.mocked(apiFetch).mockImplementation(async path => {
    if (path.includes("view=assigned") && fail) return Response.json({}, { status: 500 });
    return Response.json({ items: [task], total: 1, limit: 24, offset: 0 });
  });
  mount();
  const assigned = within(screen.getByRole("region", { name: "Przypisane zadania" }));
  await assigned.findByRole("alert");
  expect(await within(screen.getByRole("region", { name: "Katalog zadań" })).findByRole("link", { name: "Z katalogu" })).toBeTruthy();
  fail = false;
  fireEvent.click(assigned.getByRole("button", { name: "Odśwież przypisane zadania" }));
  expect(await assigned.findByRole("link", { name: "Z katalogu" })).toBeTruthy();
  expect(vi.mocked(apiFetch).mock.calls.filter(([path]) => path.includes("view=catalog"))).toHaveLength(1);
});
