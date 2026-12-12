import { afterEach, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { MemoryRouter, Navigate, Route, Routes } from "react-router-dom";
import StudentTasksPage, { StudentLayout } from "./StudentTasksPage";
import StudentHistoryPage from "./StudentHistoryPage";

const auth = vi.hoisted(() => ({ user: { login: "uczen" }, retrySession: vi.fn() }));
vi.mock("../auth/AuthProvider", () => ({ useAuth: () => auth }));
vi.mock("../theme/ThemeProvider", () => ({ useTheme: () => ({ theme: "light" }) }));
vi.mock("../components/ThemeSwitch", () => ({ default: () => null }));
vi.mock("../api/client", () => ({ apiFetch: vi.fn(async () => Response.json({ items: [], total: 0, limit: 24, offset: 0, overdue_count: 0 })) }));
afterEach(cleanup);

function mount(path = "/student/tasks") {
  return render(<MemoryRouter initialEntries={[path]}><Routes>
    <Route path="/student" element={<StudentLayout />}>
      <Route path="tasks" element={<StudentTasksPage />} />
      <Route path="tasks/history" element={<StudentHistoryPage />} />
      <Route path="history" element={<Navigate to="/student/tasks/history" replace />} />
    </Route>
  </Routes></MemoryRouter>);
}

it("opens history inside tasks and returns to the task list", async () => {
  mount();
  const sections = screen.getByRole("group", { name: "Widok zadań" });
  expect(within(sections).getByRole("button", { name: /^Wszystkie/ }).getAttribute("aria-pressed")).toBe("true");
  fireEvent.click(within(sections).getByRole("link", { name: "Historia rozwiązań" }));
  expect(await screen.findByText("Brak oddanych rozwiązań.")).toBeTruthy();
  expect(screen.queryByRole("region", { name: "Katalog zadań" })).toBeNull();
  expect(screen.getByRole("link", { name: "Historia rozwiązań" }).getAttribute("aria-current")).toBe("page");
  expect(screen.getAllByRole("group", { name: "Widok zadań" })).toHaveLength(1);
  fireEvent.click(screen.getByRole("link", { name: "Wszystkie" }));
  expect(await screen.findByRole("region", { name: "Katalog zadań" })).toBeTruthy();
});

it("opens a progress filter from the history bar", async () => {
  mount("/student/tasks/history");
  await screen.findByText("Brak oddanych rozwiązań.");
  fireEvent.click(screen.getByRole("link", { name: "W toku" }));
  expect(await screen.findByRole("region", { name: "Katalog zadań" })).toBeTruthy();
  expect(screen.getByRole("button", { name: "W toku" }).getAttribute("aria-pressed")).toBe("true");
});

it.each(["/student/tasks/history", "/student/history"])("keeps tasks active in the sidebar for %s", async path => {
  mount(path);
  expect(await screen.findByText("Brak oddanych rozwiązań.")).toBeTruthy();
  const sidebar = screen.getByRole("navigation", { name: "Panel ucznia" });
  expect(within(sidebar).queryByRole("link", { name: "Historia rozwiązań" })).toBeNull();
  expect(within(sidebar).getByRole("link", { name: "Zadania" }).getAttribute("aria-current")).toBe("page");
  expect(screen.getByRole("link", { name: "Historia rozwiązań" }).getAttribute("href")).toBe("/student/tasks/history");
});
