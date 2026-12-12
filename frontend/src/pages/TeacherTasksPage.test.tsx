import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { MemoryRouter, Route, Routes, useLocation } from "react-router-dom";
import { apiFetch } from "../api/client";
import type { Task } from "../api/tasks";
import TeacherTasksPage from "./TeacherTasksPage";

const auth = vi.hoisted(() => ({ user: { id: 1 }, retrySession: vi.fn() }));
vi.mock("../auth/AuthProvider", () => ({ useAuth: () => auth }));
vi.mock("../api/client", () => ({ apiFetch: vi.fn() }));

const task: Task = { python_version: "3.13", time_limit_seconds: 2, memory_limit_mb: 256,
  id: 7, title: "Suma liczb dodatnich", theory: null, instructions: null, starter_code: null, description: "Oblicz sumę.", topic: "Pętle",
  difficulty: "EASY", task_type: "STANDARD", status: "DRAFT", estimated_time_minutes: 15,
  is_archived: false, author_id: 1, created_at: "2026-10-16T10:00:00Z", updated_at: "2026-10-16T10:00:00Z",
};

function params(path: string) { return new URL(path, "http://localhost").searchParams; }
function response(path: string, total = 51, items = [task]) {
  const query = params(path);
  return Response.json({ items, total, limit: Number(query.get("limit")), offset: Number(query.get("offset")) });
}
function openActions(title = task.title) {
  fireEvent.click(screen.getByRole("button", { name: `Więcej akcji: ${title}` }));
  return screen.getByRole("group", { name: `Akcje zadania: ${title}` });
}

function listRequests() {
  return vi.mocked(apiFetch).mock.calls.map(([path]) => params(path)).filter(query => query.get("limit") === "25");
}
function Location() { return <output aria-label="Adres">{useLocation().pathname}</output>; }
function renderPage() {
  return render(<MemoryRouter initialEntries={["/teacher/tasks"]}><Location /><Routes>
    <Route path="/teacher/tasks" element={<TeacherTasksPage />} />
    <Route path="/teacher/tasks/new" element={<p>Nowe zadanie</p>} />
    <Route path="/teacher/tasks/:taskId/edit" element={<p>Edycja zadania</p>} />
  </Routes></MemoryRouter>);
}

beforeEach(() => {
  vi.resetAllMocks();
  vi.mocked(apiFetch).mockImplementation(async path => response(path));
});
afterEach(() => { cleanup(); vi.useRealTimers(); });

it.each([7, 8, 10])("copies own or public task %s into a new editor and offers no copy for private foreign tasks", async id => {
  const rows: Task[] = [task, { ...task, id: 8, title: "Publiczne", author_id: 99, status: "PUBLISHED" },
    { ...task, id: 9, title: "Cudze prywatne", author_id: 99, status: "READY", has_assignments: true },
    { ...task, id: 10, title: "Archiwalne", is_archived: true }];
  vi.mocked(apiFetch).mockImplementation(async (path, options) => options?.method === "POST"
    ? Response.json({ ...task, id: 77, status: "DRAFT" }, { status: 201 }) : response(path, rows.length, rows));
  renderPage(); await screen.findByRole("table");
  expect(screen.queryByRole("button", { name: "Utwórz kopię: Cudze prywatne" })).toBeNull();
  openActions(rows.find(row => row.id === id)!.title);
  fireEvent.click(screen.getByRole("button", { name: `Utwórz kopię: ${rows.find(row => row.id === id)!.title}` }));
  expect(await screen.findByText("Edycja zadania")).toBeTruthy();
  expect(screen.getByLabelText("Adres").textContent).toBe("/teacher/tasks/77/edit");
  expect(vi.mocked(apiFetch).mock.calls.filter(([, options]) => options?.method === "POST").map(([path]) => path)).toEqual([`/teacher/tasks/${id}/copy`]);
});

it("shows positive server totals on every task tab and omits zero counts", async () => {
  const counts = { ALL: 125, OWN: 40, ASSIGNED: 0, DRAFT: 2, PUBLIC: 90, IN_REVIEW: 3, ARCHIVED: 0 };
  vi.mocked(apiFetch).mockImplementation(async path => Response.json({
    items: [task], total: params(path).get("own_only") === "true" ? 40 : 125,
    limit: Number(params(path).get("limit")), offset: 0, tab_counts: counts,
  }));
  renderPage(); await screen.findByRole("table");
  const tabs = within(screen.getByRole("group", { name: "Status zadań" }));
  for (const name of ["Wszystkie 125", "Moje zadania 40", "Wersje robocze 2", "Publiczne 90", "W recenzji 3"])
    expect(tabs.getByRole("button", { name })).toBeTruthy();
  expect(tabs.getByRole("button", { name: "Przypisane" }).querySelector(".teacher-tab-count")).toBeNull();
  expect(tabs.getByRole("button", { name: "Zarchiwizowane" }).querySelector(".teacher-tab-count")).toBeNull();
  fireEvent.click(tabs.getByRole("button", { name: "Moje zadania 40" }));
  expect(await tabs.findByRole("button", { name: "Wszystkie 125" })).toBeTruthy();
  expect(tabs.getByRole("button", { name: "Publiczne 90" })).toBeTruthy();
});

it("filters my tasks awaiting either publication review without navigating to other teachers' tasks", async () => {
  renderPage(); await screen.findByRole("table");
  expect(screen.queryByRole("link", { name: "Do recenzji" })).toBeNull();
  fireEvent.click(screen.getByRole("button", { name: "W recenzji" }));
  await waitFor(() => expect(listRequests().at(-1)?.get("in_review")).toBe("true"));
  expect(listRequests().at(-1)?.get("view")).toBe("all");
  expect(listRequests().at(-1)?.get("own_only")).toBe("true");
  expect(screen.getByLabelText("Adres").textContent).toBe("/teacher/tasks");
  expect(screen.getByRole("button", { name: "W recenzji" }).getAttribute("aria-pressed")).toBe("true");
  fireEvent.click(screen.getByRole("button", { name: "Wszystkie" }));
  await waitFor(() => expect(listRequests().at(-1)?.get("in_review")).toBeNull());
});

it("submits an own ready task for publication", async () => {
  vi.mocked(apiFetch).mockImplementation(async (path, options) => options?.method === "POST"
    ? Response.json({ ...task, status: "PENDING_TEACHER_REVIEW" }) : response(path, 1, [{ ...task, status: "READY" }]));
  renderPage(); await screen.findByRole("table");
  fireEvent.click(screen.getByRole("button", { name: `Więcej akcji: ${task.title}` }));
  fireEvent.click(screen.getByRole("button", { name: "Zgłoś do publikacji" }));
  expect(await screen.findByText("Zadanie zgłoszono do publikacji.")).toBeTruthy();
  expect(vi.mocked(apiFetch).mock.calls.some(([url, options]) => url === "/teacher/tasks/7/publication" && options?.method === "POST")).toBe(true);
});

it.each(["PENDING_TEACHER_REVIEW", "CHANGES_REQUESTED_BY_TEACHER", "PENDING_ADMIN_REVIEW", "CHANGES_REQUESTED_BY_ADMIN", "PUBLISHED"] as const)("shows the publication status %s", async status => {
  vi.mocked(apiFetch).mockImplementation(async path => response(path, 1, [{ ...task, status }]));
  renderPage(); await screen.findByRole("table");
  const { STATUSES } = await import("../api/tasks");
  expect(screen.getAllByText(STATUSES[status]).length).toBeGreaterThan(0);
});

it("loads the public catalogue from the backend and allows assigning published tasks", async () => {
  vi.mocked(apiFetch).mockImplementation(async path => response(path, 1, [{ ...task, status: "PUBLISHED", author_id: 99 }]));
  renderPage(); await screen.findByRole("table"); fireEvent.click(screen.getByRole("button", { name: "Publiczne" }));
  await waitFor(() => expect(listRequests().at(-1)?.get("view")).toBe("catalog"));
  await screen.findByRole("table");
  openActions();
  expect((screen.getByRole("button", { name: `Przypisz zadanie: ${task.title}` }) as HTMLButtonElement).disabled).toBe(false);
});

it("combines my tasks and public tasks, counts both and filters by ownership", async () => {
  const publicTask: Task = { ...task, id: 8, title: "Publiczne zadanie innego nauczyciela", author_id: 99, status: "PUBLISHED" };
  vi.mocked(apiFetch).mockImplementation(async path => {
    const query = params(path);
    const onlyMine = query.get("own_only") === "true" || query.get("view") === "own";
    return response(path, onlyMine ? 1 : 2, onlyMine ? [task] : [task, publicTask]);
  });
  renderPage(); await screen.findByRole("table");
  expect(listRequests().at(-1)?.get("view")).toBe("all");
  const publicLink = screen.getByRole("link", { name: publicTask.title });
  expect(publicLink.getAttribute("href")).toBe("/teacher/catalog/8");
  expect(screen.getByRole("link", { name: task.title }).getAttribute("href")).toBe("/teacher/tasks/7/edit");
  expect(screen.getByRole("button", { name: `Więcej akcji: ${publicTask.title}` })).toBeTruthy();
  const metric = within(screen.getByRole("region", { name: "Statystyki zadań" })).getByRole("heading", { name: "Wszystkie zadania" }).closest("article")!;
  expect(await within(metric).findByText("2")).toBeTruthy();
  expect(await within(metric).findByText("W tym moje: 1")).toBeTruthy();
  expect(screen.queryByLabelText("Autor")).toBeNull();
  fireEvent.click(screen.getByRole("button", { name: "Moje zadania" }));
  await waitFor(() => expect(listRequests().at(-1)?.get("own_only")).toBe("true"));
  await waitFor(() => expect(screen.queryByRole("link", { name: publicTask.title })).toBeNull());
  expect(within(metric).getByText("2")).toBeTruthy();
  expect(screen.getByRole("button", { name: "Moje zadania" }).getAttribute("aria-pressed")).toBe("true");
  expect(screen.getByRole("button", { name: "Wszystkie" }).getAttribute("aria-pressed")).toBe("false");
  fireEvent.click(screen.getByRole("button", { name: "Wszystkie" }));
  expect(await screen.findByRole("link", { name: publicTask.title })).toBeTruthy();
  expect(screen.getByRole("button", { name: "Moje zadania" }).getAttribute("aria-pressed")).toBe("false");
});

it("opens assignments from the row action menu", async () => {
  vi.mocked(apiFetch).mockImplementation(async path => path === "/teacher/groups" || path.endsWith("/assignments") || path.startsWith("/teacher/assignment-students")
    ? Response.json([]) : response(path, 1, [{ ...task, status: "READY" }]));
  renderPage();
  const table = await screen.findByRole("table");
  const headings = within(table).getAllByRole("columnheader").map(heading => heading.textContent);
  expect(headings).toEqual(["Zadanie", "Temat i poziom", "Typ", "Stan", "Aktualizacja", "Akcje"]);
  openActions();
  const button = screen.getByRole("button", { name: `Przypisz zadanie: ${task.title}` });
  expect(button.closest(".teacher-action-menu")).toBeTruthy();
  fireEvent.click(button);
  expect(await screen.findByRole("dialog", { name: "Przypisz zadanie" })).toBeTruthy();
  expect(vi.mocked(apiFetch).mock.calls.some(([path]) => path === "/teacher/tasks/7/assignments")).toBe(true);
  fireEvent.click(screen.getByRole("button", { name: "Zamknij przypisywanie" }));
  expect(screen.queryByRole("dialog")).toBeNull();
});

it.each([false, true])("manages direct and group sources of a withdrawn foreign task (archived: %s)", async archived => {
  const withdrawn: Task = { ...task, author_id: 99, status: "READY", is_archived: archived, has_assignments: true };
  let rows = [
    { id: 11, task_id: 7, student_id: 3, student_login: "uczen", assigned_by_teacher_id: 1,
      group_id: null as number | null, group_name: null as string | null, created_at: task.created_at, deadline: null },
    { id: 12, task_id: 7, student_id: 3, student_login: "uczen", assigned_by_teacher_id: 1,
      group_id: 4, group_name: "Python", created_at: task.created_at, deadline: null },
  ];
  vi.mocked(apiFetch).mockImplementation(async (path, options) => {
    if (path === "/teacher/groups") return Response.json([{ id: 4, name: "Python", student_count: 1 }]);
    if (options?.method === "DELETE") {
      rows = rows.filter(row => !path.endsWith(`/assignments/${row.id}`));
      return new Response(null, { status: 204 });
    }
    if (path.endsWith("/assignments")) return Response.json(rows);
    return response(path, rows.length ? 1 : 0, rows.length ? [withdrawn] : []);
  });
  renderPage();
  await screen.findByRole("table");
  fireEvent.click(screen.getByRole("button", { name: "Przypisane" }));
  await screen.findByRole("table");
  openActions();
  const manage = await screen.findByRole("button", { name: `Zarządzaj przypisaniami: ${task.title}` });
  expect((manage as HTMLButtonElement).disabled).toBe(false);
  expect(screen.getByText("Tylko zarządzanie przypisaniami")).toBeTruthy();
  expect(screen.queryByRole("link", { name: task.title })).toBeNull();
  expect(screen.queryByRole("button", { name: "Przywróć" })).toBeNull();
  expect(screen.getByRole("button", { name: `Więcej akcji: ${task.title}` }).getAttribute("aria-expanded")).toBe("true");
  fireEvent.click(manage);
  const dialog = within(await screen.findByRole("dialog", { name: "Przypisania zadania" }));
  await dialog.findByText("Bezpośrednio");
  expect(dialog.getByText("Python", { selector: "td" })).toBeTruthy();
  expect(dialog.getByLabelText("Szukaj ucznia w swoich grupach").closest("fieldset")?.disabled).toBe(true);
  for (let index = 0; index < 2; index++) {
    fireEvent.click(dialog.getAllByRole("button", { name: /Cofnij przypisanie/ })[0]);
    fireEvent.click(dialog.getByRole("button", { name: "Potwierdź cofnięcie" }));
    await waitFor(() => expect(rows).toHaveLength(1 - index));
    await waitFor(() => expect(dialog.queryByRole("group", { name: "Potwierdź cofnięcie przypisania" })).toBeNull());
  }
  fireEvent.click(dialog.getByRole("button", { name: "Zamknij" }));
  await waitFor(() => expect(screen.queryByText(task.title)).toBeNull());
  expect(vi.mocked(apiFetch).mock.calls.some(([path]) => path.startsWith("/teacher/assignment-students"))).toBe(false);
});

it.each([["DRAFT", false], ["READY", true]])("disables assigning a %s task archived=%s", async (status, archived) => {
  vi.mocked(apiFetch).mockImplementation(async path => response(path, 1, [{ ...task, status: status as Task["status"], is_archived: archived }]));
  renderPage(); await screen.findByRole("table");
  openActions();
  expect((screen.getByRole("button", { name: `Przypisz zadanie: ${task.title}` }) as HTMLButtonElement).disabled).toBe(true);
});

it("filters assigned tasks, resets pagination and clears the filter through other tabs", async () => {
  renderPage();
  await screen.findByRole("table");
  fireEvent.change(screen.getByLabelText("Poziom trudności"), { target: { value: "EASY" } });
  await screen.findByRole("table");
  fireEvent.click(screen.getByRole("button", { name: "Następna" }));
  await screen.findByRole("table");
  const assigned = screen.getByRole("button", { name: "Przypisane" });
  expect((assigned as HTMLButtonElement).disabled).toBe(false);
  fireEvent.click(assigned);
  await screen.findByRole("table");
  expect(Object.fromEntries(listRequests().at(-1)!)).toMatchObject({ assigned: "true", offset: "0", difficulty: "EASY" });
  expect(assigned.getAttribute("aria-pressed")).toBe("true");
  expect(screen.getByRole("button", { name: "Wszystkie" }).getAttribute("aria-pressed")).toBe("false");
  fireEvent.click(screen.getByRole("button", { name: "Wszystkie" }));
  await screen.findByRole("table");
  expect(listRequests().at(-1)?.has("assigned")).toBe(false);
  fireEvent.click(assigned);
  await screen.findByRole("table");
  fireEvent.click(screen.getByRole("button", { name: "Zarchiwizowane" }));
  await screen.findByRole("table");
  expect(listRequests().at(-1)?.has("assigned")).toBe(false);
  expect(listRequests().at(-1)?.get("archived")).toBe("true");
});

it("shows a filtered empty state when no tasks have assignments", async () => {
  vi.mocked(apiFetch).mockImplementation(async path => response(path, params(path).get("assigned") === "true" ? 0 : 1,
    params(path).get("assigned") === "true" ? [] : [task]));
  renderPage(); await screen.findByRole("table");
  fireEvent.click(screen.getByRole("button", { name: "Przypisane" }));
  expect(await screen.findByText("Brak pasujących zadań")).toBeTruthy();
  fireEvent.click(screen.getByRole("button", { name: "Wyczyść filtry" }));
  expect(await screen.findByRole("table")).toBeTruthy();
  expect(listRequests().at(-1)?.has("assigned")).toBe(false);
});

it("shows the actual number of assigned tasks instead of a placeholder", async () => {
  vi.mocked(apiFetch).mockImplementation(async path => response(path, params(path).get("assigned") === "true" ? 3 : 51));
  renderPage();
  const metric = screen.getByRole("heading", { name: "Przypisane" }).closest("article")!;
  expect(await within(metric).findByText("3")).toBeTruthy();
  expect(within(metric).getByText("Zadania przypisane uczniom")).toBeTruthy();
  expect(within(metric).queryByText(/Placeholder/)).toBeNull();
});

it("shows loading until the list arrives", async () => {
  let resolve!: (value: Response) => void;
  vi.mocked(apiFetch).mockImplementation(path => params(path).get("limit") === "1"
    ? Promise.resolve(response(path)) : new Promise(done => { resolve = done; }));
  renderPage();
  expect(within(screen.getByRole("region", { name: "Lista zadań" })).getByRole("status").textContent).toBe("Ładowanie zadań…");
  await act(async () => { resolve(response("/teacher/tasks?limit=25&offset=0")); });
  expect(await screen.findByRole("table")).toBeTruthy();
});

it("shows the empty state for a teacher without tasks and zero counters", async () => {
  vi.mocked(apiFetch).mockImplementation(async path => response(path, 0, []));
  renderPage();
  expect(await screen.findByText("Nie masz jeszcze żadnych zadań")).toBeTruthy();
  expect(screen.queryByRole("table")).toBeNull();
  expect(screen.getByRole("link", { name: "Utwórz zadanie" })).toBeTruthy();
  await waitFor(() => expect(screen.getAllByText("0")).toHaveLength(4));
});

it("distinguishes no matching results and lets the teacher clear filters", async () => {
  vi.mocked(apiFetch).mockImplementation(async path => params(path).get("status") === "READY"
    ? response(path, 0, []) : response(path));
  renderPage();
  await screen.findByRole("table");
  fireEvent.change(screen.getByLabelText("Status"), { target: { value: "READY" } });
  expect(await screen.findByText("Brak pasujących zadań")).toBeTruthy();
  expect(screen.queryByText("Nie masz jeszcze żadnych zadań")).toBeNull();
  fireEvent.click(screen.getByRole("button", { name: "Wyczyść filtry" }));
  expect(await screen.findByRole("table")).toBeTruthy();
  expect((screen.getByLabelText("Status") as HTMLSelectElement).value).toBe("");
});

it.each([
  ["Status", "READY", "status", "READY"],
  ["Poziom trudności", "HARD", "difficulty", "HARD"],
  ["Sortowanie", "title:asc", "sort_by", "title"],
])("resets pagination when changing %s", async (label, value, key, expected) => {
  renderPage();
  await screen.findByRole("table");
  expect((screen.getByRole("button", { name: "Poprzednia" }) as HTMLButtonElement).disabled).toBe(true);
  fireEvent.click(screen.getByRole("button", { name: "Następna" }));
  await waitFor(() => expect(listRequests().at(-1)?.get("offset")).toBe("25"));
  await screen.findByRole("table");
  fireEvent.change(screen.getByLabelText(label), { target: { value } });
  await waitFor(() => {
    const query = listRequests().at(-1)!;
    expect(query.get(key)).toBe(expected);
    expect(query.get("offset")).toBe("0");
    if (key === "sort_by") expect(query.get("sort_order")).toBe("asc");
  });
});

it("debounces search and topic, trims values, preserves filters and resets offset", async () => {
  renderPage();
  await screen.findByRole("table");
  fireEvent.change(screen.getByLabelText("Status"), { target: { value: "DRAFT" } });
  await screen.findByRole("table");
  fireEvent.click(screen.getByRole("button", { name: "Następna" }));
  await screen.findByRole("table");
  vi.useFakeTimers();
  const count = listRequests().length;
  fireEvent.change(screen.getByLabelText("Szukaj zadania"), { target: { value: "su" } });
  await act(async () => { await vi.advanceTimersByTimeAsync(200); });
  fireEvent.change(screen.getByLabelText("Szukaj zadania"), { target: { value: " suma " } });
  fireEvent.change(screen.getByLabelText("Temat"), { target: { value: " Pętle " } });
  await act(async () => { await vi.advanceTimersByTimeAsync(299); });
  expect(listRequests()).toHaveLength(count);
  await act(async () => { await vi.advanceTimersByTimeAsync(1); });
  expect(listRequests()).toHaveLength(count + 1);
  const query = listRequests().at(-1)!;
  expect(query.get("q")).toBe("suma");
  expect(query.get("topic")).toBe("Pętle");
  expect(query.get("status")).toBe("DRAFT");
  expect(query.get("offset")).toBe("0");
});

it("shows an API error and recovers after retry", async () => {
  let fail = true;
  vi.mocked(apiFetch).mockImplementation(async path => {
    if (fail && params(path).get("limit") === "25") return Response.json({}, { status: 500 });
    return response(path);
  });
  renderPage();
  const alert = await screen.findByRole("alert");
  expect(alert.textContent).toContain("Nie udało się pobrać zadań");
  expect(auth.retrySession).not.toHaveBeenCalled();
  fail = false;
  fireEvent.click(within(alert).getByRole("button", { name: "Spróbuj ponownie" }));
  expect(await screen.findByRole("table")).toBeTruthy();
  expect(screen.queryByRole("alert")).toBeNull();
});

it.each([
  [401, "Sesja wygasła. Zaloguj się ponownie."],
  [403, "Nie masz dostępu do zadań nauczyciela."],
])("refreshes the session and displays the appropriate message for %s", async (status, message) => {
  vi.mocked(apiFetch).mockImplementation(async path => params(path).get("limit") === "25"
    ? Response.json({}, { status }) : response(path));
  renderPage();
  expect((await screen.findByRole("alert")).textContent).toContain(message);
  expect(auth.retrySession).toHaveBeenCalledOnce();
});

it.each([
  ["Utwórz zadanie", "/teacher/tasks/new", "Nowe zadanie"],
  ["Suma liczb dodatnich", "/teacher/tasks/7/edit", "Edycja zadania"],
])("navigates to the form through %s", async (name, path, message) => {
  renderPage();
  await screen.findByRole("table");
  fireEvent.click(screen.getByRole("link", { name }));
  expect(screen.getByLabelText("Adres").textContent).toBe(path);
  expect(screen.getByText(message)).toBeTruthy();

});

it("keeps total and draft counters unchanged when filtering the list", async () => {
  vi.mocked(apiFetch).mockImplementation(async path => {
    const query = params(path);
    return response(path, query.get("in_publication") === "true" ? 2 : query.get("assigned") === "true" ? 3 : query.get("limit") === "1" ? query.get("status") === "DRAFT" ? 8 : 51 : 1);
  });
  renderPage();
  await screen.findByRole("table");
  const metrics = screen.getByRole("region", { name: "Statystyki zadań" });
  await waitFor(() => {
    expect(within(metrics).getByText("51")).toBeTruthy();
    expect(within(metrics).getByText("8")).toBeTruthy();
  });
  fireEvent.change(screen.getByLabelText("Status"), { target: { value: "READY" } });
  await screen.findByRole("table");
  expect(within(metrics).getByText("51")).toBeTruthy();
  expect(within(metrics).getByText("8")).toBeTruthy();
  expect(vi.mocked(apiFetch).mock.calls.filter(([path]) => params(path).get("limit") === "1")).toHaveLength(5);
});

it("archives from the row menu and refreshes the list and metrics", async () => {
  let archived = false;
  vi.mocked(apiFetch).mockImplementation(async (path, options) => {
    if (options?.method === "PATCH") { archived = true; return Response.json({ ...task, is_archived: true }); }
    const query = params(path);
    return response(path, query.get("archived") === "true" ? archived ? 1 : 0 : 1, [{ ...task, is_archived: archived }]);
  });
  renderPage(); await screen.findByRole("table");
  expect(screen.queryByRole("button", { name: "Archiwizuj" })).toBeNull();
  fireEvent.click(screen.getByRole("button", { name: `Więcej akcji: ${task.title}` }));
  fireEvent.click(screen.getByRole("button", { name: "Archiwizuj" }));
  await screen.findByText("Tylko do odczytu");
  openActions();
  expect(screen.getByRole("button", { name: "Przywróć" })).toBeTruthy();
  expect(screen.getByRole("link", { name: `Otwórz zadanie: ${task.title}` })).toBeTruthy();
  expect(apiFetch).toHaveBeenCalledWith("/teacher/tasks/7/archive", expect.objectContaining({ method: "PATCH" }));
  expect(screen.getByRole("button", { name: "Wszystkie" }).getAttribute("aria-pressed")).toBe("true");
  await screen.findByText("W tym moje: 1");
});

it("filters archives, restores and removes the row from archives, then shows it in all tasks", async () => {
  let archived = true;
  vi.mocked(apiFetch).mockImplementation(async (path, options) => {
    if (options?.method === "PATCH") { archived = false; return Response.json({ ...task, is_archived: false }); }
    const matching = params(path).get("archived") !== "true" || archived;
    return response(path, matching ? 1 : 0, matching ? [{ ...task, is_archived: archived }] : []);
  });
  renderPage(); await screen.findByRole("table");
  fireEvent.click(screen.getByRole("button", { name: "Zarchiwizowane" }));
  await waitFor(() => expect(listRequests().at(-1)?.get("archived")).toBe("true"));
  await screen.findByRole("table");
  openActions();
  fireEvent.click(screen.getByRole("button", { name: "Przywróć" }));
  await screen.findByText("Brak pasujących zadań");
  expect(apiFetch).toHaveBeenCalledWith("/teacher/tasks/7/restore", expect.objectContaining({ method: "PATCH" }));
  fireEvent.click(screen.getByRole("button", { name: "Wszystkie" }));
  await screen.findByRole("table");
  expect(listRequests().at(-1)?.has("archived")).toBe(false);
  openActions();
  expect(screen.getByRole("link", { name: `Otwórz zadanie: ${task.title}` })).toBeTruthy();
});

it("blocks duplicate archive requests and preserves the row after failure for retry", async () => {
  let finish!: (value: Response) => void;
  vi.mocked(apiFetch).mockImplementation((path, options) => options?.method === "PATCH"
    ? new Promise(done => { finish = done; }) : Promise.resolve(response(path)));
  renderPage(); await screen.findByRole("table");
  fireEvent.click(screen.getByRole("button", { name: `Więcej akcji: ${task.title}` }));
  fireEvent.click(screen.getByRole("button", { name: "Archiwizuj" }));
  expect((screen.getByRole("button", { name: `Więcej akcji: ${task.title}` }) as HTMLButtonElement).disabled).toBe(true);
  expect(vi.mocked(apiFetch).mock.calls.filter(([, options]) => options?.method === "PATCH")).toHaveLength(1);
  await act(async () => finish(Response.json({}, { status: 500 })));
  expect(await screen.findByRole("alert")).toBeTruthy();
  expect(screen.getByRole("link", { name: task.title })).toBeTruthy();
  fireEvent.click(screen.getByRole("button", { name: `Więcej akcji: ${task.title}` }));
  expect(screen.getByRole("button", { name: "Archiwizuj" })).toBeTruthy();
});

it("keeps the draft metric and tab consistent when a draft is archived", async () => {
  let archived = false;
  vi.mocked(apiFetch).mockImplementation(async (path, options) => {
    if (options?.method === "PATCH") { archived = true; return Response.json({ ...task, is_archived: true }); }
    const query = params(path);
    const matching = (query.get("archived") !== "false" || !archived) && (query.get("archived") !== "true" || archived);
    return response(path, matching ? 1 : 0, matching ? [{ ...task, is_archived: archived }] : []);
  });
  renderPage(); await screen.findByRole("table");
  const metric = screen.getByRole("heading", { name: "Wersje robocze" }).closest("article")!;
  await waitFor(() => expect(within(metric).getByText("1")).toBeTruthy());
  fireEvent.click(screen.getByRole("button", { name: "Wersje robocze" }));
  await screen.findByRole("table");
  fireEvent.click(screen.getByRole("button", { name: `Więcej akcji: ${task.title}` }));
  fireEvent.click(screen.getByRole("button", { name: "Archiwizuj" }));
  await screen.findByText("Brak pasujących zadań");
  await waitFor(() => expect(within(metric).getByText("0")).toBeTruthy());
  const draftCounts = vi.mocked(apiFetch).mock.calls.map(([path]) => params(path))
    .filter(query => query.get("limit") === "1" && query.get("status") === "DRAFT");
  expect(draftCounts.length).toBeGreaterThan(0);
  expect(draftCounts.every(query => query.get("archived") === "false")).toBe(true);
  fireEvent.click(screen.getByRole("button", { name: "Wszystkie" }));
  await screen.findByRole("table");
  expect(screen.getByText("Tylko do odczytu")).toBeTruthy();
  await screen.findByText("W tym moje: 1");
});
