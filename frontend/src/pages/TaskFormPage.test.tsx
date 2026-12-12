import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import TaskFormPage from "./TaskFormPage";
import { apiFetch } from "../api/client";
const readiness = vi.hoisted(() => ({ count: 1 as number | null }));
vi.mock("../components/teacher/TaskTests", async () => {
  const { useEffect } = await import("react");
  return { default: ({ onReadinessChange }: { onReadinessChange: (count: number | null) => void }) => {
    useEffect(() => onReadinessChange(readiness.count), [onReadinessChange]);
    return <section aria-label="Przypadki testowe" />;
  } };
});
vi.mock("../components/teacher/TaskHints", () => ({ default: () => <section aria-label="Podpowiedzi"><button disabled>Dodaj podpowiedź</button></section> }));
const auth = vi.hoisted(() => ({ retrySession: vi.fn() }));
const theme = vi.hoisted(() => ({ value: "light" }));
vi.mock("../auth/AuthProvider", () => ({ useAuth: () => auth }));
vi.mock("../theme/ThemeProvider", () => ({ useTheme: () => ({ theme: theme.value }) }));
vi.mock("@monaco-editor/react", () => ({
  loader: { config: vi.fn() },
  default: (props: { value: string; onChange: (value: string) => void; theme: string; options: { readOnly: boolean; ariaLabel: string } }) =>
    <textarea aria-label={props.options.ariaLabel} data-theme={props.theme} readOnly={props.options.readOnly}
      value={props.value} onChange={event => props.onChange(event.target.value)} />,
}));
vi.mock("monaco-editor/editor/editor.worker?worker", () => ({ default: class {} }));
vi.mock("monaco-editor/languages/definitions/python/register", () => ({}));
vi.mock("monaco-editor/editor/editor.api", () => ({}));
vi.mock("../api/client", () => ({ apiFetch: vi.fn() }));
const task = { theory: "", instructions: "", starter_code: "", id: 7, title: "Pętle", topic: "Python", description: "Opis", difficulty: "EASY", task_type: "STANDARD", status: "DRAFT", estimated_time_minutes: 15 };
function formView(edit = false) { return <MemoryRouter initialEntries={[edit ? "/teacher/tasks/7/edit" : "/teacher/tasks/new"]}><Routes>
  <Route path="/teacher/tasks/new" element={<TaskFormPage />} /><Route path="/teacher/tasks/:taskId/edit" element={<TaskFormPage />} />
  <Route path="/teacher/tasks" element={<p>Lista zadań</p>} /></Routes></MemoryRouter>; }
function open(edit = false) { return render(formView(edit)); }
function fill() {
  for (const [label, value] of [["Tytuł", " Nowe zadanie "], ["Temat", " Python "], ["Poziom trudności", "EASY"], ["Typ zadania", "STANDARD"]])
    fireEvent.change(screen.getByLabelText(label), { target: { value } });
}
beforeEach(() => { readiness.count = 1; theme.value = "light"; vi.resetAllMocks(); vi.mocked(apiFetch).mockImplementation(async () => Response.json(task)); });
afterEach(cleanup);

it.each(["PENDING_TEACHER_REVIEW", "PENDING_ADMIN_REVIEW", "PUBLISHED"])("locks published or pending content for %s", async status => {
  vi.mocked(apiFetch).mockImplementation(async path => Response.json(path.startsWith("/publication/")
    ? { history: [{ id: 1, stage: "TEACHER", decision: "CHANGES_REQUESTED", reviewer_login: "reviewer", publication_round: 1, comment: "Popraw opis", created_at: "2026-11-13T10:00:00Z" }] }
    : { ...task, status, publication_round: 1 }));
  open(true); await screen.findByLabelText("Tytuł");
  expect(screen.getByLabelText("Tytuł").closest("fieldset")?.disabled).toBe(true);
  expect((screen.getByRole("button", { name: "Zapisz zmiany" }) as HTMLButtonElement).disabled).toBe(true);
  expect(await screen.findByText("Popraw opis")).toBeTruthy();
  const history = screen.getByRole("region", { name: "Historia recenzji zadania" });
  expect(history.closest("aside")?.getAttribute("aria-label")).toBe("Ustawienia zadania");
  expect(screen.queryByRole("heading", { name: "Proces publikacji" })).toBeNull();
  if (status === "PUBLISHED") expect(screen.getByRole("button", { name: "Wycofaj do edycji" })).toBeTruthy();
});

it("submits saved READY content and prevents publishing unsaved changes", async () => {
  vi.mocked(apiFetch).mockResolvedValue(Response.json({ ...task, status: "READY", instructions: "Polecenie" }));
  open(true); await screen.findByLabelText("Tytuł");
  await screen.findByText("✓ Przypadki testowe: 1");
  expect(screen.getByRole("button", { name: "Zgłoś do publikacji" }).closest("section")?.getAttribute("aria-label")).toBe("Publikacja");
  expect(screen.getByRole("button", { name: "Zgłoś do publikacji" }).closest("aside")?.getAttribute("aria-label")).toBe("Ustawienia zadania");
  fireEvent.change(screen.getByLabelText("Tytuł"), { target: { value: "Nowa treść" } });
  expect((screen.getByRole("button", { name: "Zgłoś do publikacji" }) as HTMLButtonElement).disabled).toBe(true);
  fireEvent.change(screen.getByLabelText("Tytuł"), { target: { value: task.title } });
  vi.mocked(apiFetch).mockImplementation(async (path, options) => Response.json(path.startsWith("/publication/") ? { history: [] } : { ...task, status: options?.method === "POST" ? "PENDING_TEACHER_REVIEW" : "READY" }));
  fireEvent.click(screen.getByRole("button", { name: "Zgłoś do publikacji" }));
  await waitFor(() => expect(vi.mocked(apiFetch).mock.calls.some(([url, options]) => url === "/teacher/tasks/7/publication" && options?.method === "POST")).toBe(true));
});

it.each([0, null])("blocks publication when test count is %s", async count => {
  readiness.count = count;
  vi.mocked(apiFetch).mockResolvedValue(Response.json({ ...task, status: "READY", instructions: "Polecenie" }));
  open(true);
  await screen.findByText(count === 0 ? "Brak testów — dodaj co najmniej jeden test przed publikacją" : "Nie potwierdzono liczby testów");
  const button = await screen.findByRole("button", { name: "Zgłoś do publikacji" });
  expect((button as HTMLButtonElement).disabled).toBe(true);
  fireEvent.click(button);
  expect(vi.mocked(apiFetch).mock.calls.some(([url]) => url.endsWith("/publication"))).toBe(false);
});

it("withdraws publication from the right panel and makes the task editable again", async () => {
  let published = true;
  vi.mocked(apiFetch).mockImplementation(async (path, options) => {
    if (path.endsWith("/withdraw-publication") && options?.method === "POST") published = false;
    return Response.json(path.startsWith("/publication/") ? { history: [] } : {
      ...task, status: published ? "PUBLISHED" : "READY", instructions: "Polecenie", publication_round: 1,
    });
  });
  open(true);
  const button = await screen.findByRole("button", { name: "Wycofaj do edycji" });
  expect(button.closest("section")?.getAttribute("aria-label")).toBe("Publikacja");
  expect(button.closest("aside")?.getAttribute("aria-label")).toBe("Ustawienia zadania");
  fireEvent.click(button);
  await screen.findByRole("button", { name: "Zgłoś do publikacji" });
  expect(screen.getByLabelText("Tytuł").closest("fieldset")?.disabled).toBe(false);
  expect(screen.getByRole("region", { name: "Historia recenzji zadania" }).closest("aside")).toBeTruthy();
});

it("opens assignments in a centred dialog from the header and restores focus when closing", async () => {
  vi.mocked(apiFetch).mockImplementation(async path => Response.json(path.includes("/assignments") || path === "/teacher/groups" ? [] : task));
  open(true);
  await screen.findByLabelText("Tytuł");
  expect(screen.queryByRole("dialog")).toBeNull();
  const button = screen.getByRole("button", { name: "Przypisz zadanie" });
  button.focus(); fireEvent.click(button);
  const dialog = await screen.findByRole("dialog", { name: "Przypisz zadanie" });
  expect(dialog.className).toContain("group-assignment-dialog");
  expect(screen.getByText("Przypisywać można zapisane, gotowe i niezarchiwizowane zadania.")).toBeTruthy();
  fireEvent.click(screen.getByRole("button", { name: "Zamknij przypisywanie" }));
  expect(screen.queryByRole("dialog")).toBeNull();
  expect(document.activeElement).toBe(button);
});

it("requires saving a new task before opening assignments", () => {
  open();
  expect((screen.getByRole("button", { name: "Przypisz zadanie" }) as HTMLButtonElement).disabled).toBe(true);
});

it("shows original attribution and requires saving changes before copying", async () => {
  vi.mocked(apiFetch).mockImplementation(async () => Response.json({ ...task, source_task_id: 3,
    source_author_id: 99, source_author_login: "PierwotnyAutor" }));
  open(true); await screen.findByLabelText("Tytuł");
  expect(screen.getByText("Adaptacja zadania #3. Pierwotny autor: PierwotnyAutor.")).toBeTruthy();
  expect((screen.getByRole("button", { name: "Utwórz kopię" }) as HTMLButtonElement).disabled).toBe(false);
  fireEvent.change(screen.getByLabelText("Treść zadania"), { target: { value: "Niezapisane zmiany" } });
  const copy = screen.getByRole("button", { name: "Utwórz kopię" }) as HTMLButtonElement;
  expect(copy.disabled).toBe(true); expect(copy.title).toContain("Najpierw zapisz zmiany");
});

it.each([false, true])("previews unsaved form content and returns to editing without a request (edit=%s)", async editing => {
  open(editing);
  if (editing) await screen.findByLabelText("Tytuł");
  else fill();
  const content = {
    title: "Niezapisany tytuł", description: "## Cel zadania\n\nTo **ważne**.",
    instructions: "- Użyj `len()`\n- Wypisz wynik\n\n```python\nprint(42)\n```",
    theory: "### Teoria Markdown\n\nPamiętaj o **wcięciach**.",
  };
  for (const [label, value] of [["Tytuł", content.title], ["Krótki opis", content.description], ["Treść zadania", content.instructions], ["Krótka teoria", content.theory]])
    fireEvent.change(screen.getByLabelText(label), { target: { value } });
  const source = "for i in range(3):\n    print(i)";
  fireEvent.change(await screen.findByLabelText("Kod startowy Python"), { target: { value: source } });
  const before = vi.mocked(apiFetch).mock.calls.length;
  const preview = screen.getByRole("button", { name: "Podgląd" });
  preview.focus(); fireEvent.click(preview);
  const dialog = screen.getByRole("dialog", { name: "Podgląd zadania" });
  expect(within(dialog).getByRole("heading", { name: content.title })).toBeTruthy();
  expect(within(dialog).getByRole("heading", { name: "Cel zadania" })).toBeTruthy();
  expect(within(dialog).getByText("ważne").tagName).toBe("STRONG");
  expect(within(dialog).getByText("len()").tagName).toBe("CODE");
  expect(within(dialog).getByText("print(42)").closest("pre")).toBeTruthy();
  expect(within(dialog).getByRole("heading", { name: "Teoria Markdown" })).toBeTruthy();
  expect(within(dialog).getByRole("heading", { name: "Testy automatyczne" })).toBeTruthy();
  expect(within(dialog).getByRole("heading", { name: "Wynik uruchomienia" })).toBeTruthy();
  expect(within(dialog).getByRole("region", { name: "Podpowiedzi" })).toBeTruthy();
  expect((within(dialog).getByRole("textbox", { name: "Dane wejściowe" }) as HTMLTextAreaElement).readOnly).toBe(true);
  for (const name of ["Zapisz wersję roboczą", "Wyślij rozwiązanie", "Uruchom kod", "Sprawdź rozwiązanie"])
    expect((within(dialog).getByRole("button", { name }) as HTMLButtonElement).disabled).toBe(true);
  const code = await within(dialog).findByRole("textbox", { name: "Kod startowy w podglądzie" }) as HTMLTextAreaElement;
  expect(code.readOnly).toBe(true); expect(code.value).toBe(source);
  expect(document.body.style.overflow).toBe("hidden");
  expect(vi.mocked(apiFetch).mock.calls.length).toBe(before);
  fireEvent.click(within(dialog).getByRole("button", { name: "Zamknij podgląd" }));
  expect(screen.queryByRole("dialog")).toBeNull();
  expect(document.activeElement).toBe(preview);
  expect((screen.getByLabelText("Treść zadania") as HTMLTextAreaElement).value).toBe(content.instructions);
  expect((screen.getByLabelText("Kod startowy Python") as HTMLTextAreaElement).value).toBe(source);
  fireEvent.change(screen.getByLabelText("Tytuł"), { target: { value: "Kolejna zmiana" } });
  fireEvent.click(preview);
  expect(within(screen.getByRole("dialog")).getByRole("heading", { name: "Kolejna zmiana" })).toBeTruthy();
  fireEvent(screen.getByRole("dialog"), new Event("cancel", { bubbles: true, cancelable: true }));
  expect(screen.queryByRole("dialog")).toBeNull();
  expect(vi.mocked(apiFetch).mock.calls.length).toBe(before);
});

it("previews an incomplete new task without requiring validation", () => {
  open();
  fireEvent.click(screen.getByRole("button", { name: "Podgląd" }));
  const preview = within(screen.getByRole("dialog"));
  expect(preview.getByRole("heading", { name: "Zadanie bez tytułu" })).toBeTruthy();
  expect(preview.getByText("Brak opisu zadania.")).toBeTruthy();
  expect(preview.getByText("Do tego zadania nie dodano teorii.")).toBeTruthy();
  expect(apiFetch).not.toHaveBeenCalled();
});

it("keeps preview available for published tasks after loading", async () => {
  vi.mocked(apiFetch).mockImplementation(async path => Response.json(path.startsWith("/publication/")
    ? { history: [] } : { ...task, status: "PUBLISHED", instructions: "## Zapisane polecenie" }));
  open(true);
  expect((screen.getByRole("button", { name: "Podgląd" }) as HTMLButtonElement).disabled).toBe(true);
  await screen.findByLabelText("Tytuł");
  fireEvent.click(screen.getByRole("button", { name: "Podgląd" }));
  expect(within(screen.getByRole("dialog")).getByRole("heading", { name: "Zapisane polecenie" })).toBeTruthy();
});
it("creates a task, trims fields and returns to the list", async () => {
  open(); expect((screen.getByLabelText("Tytuł") as HTMLInputElement).value).toBe(""); fill();
  fireEvent.click(screen.getByRole("button", { name: "Utwórz zadanie" }));
  expect(await screen.findByText("Lista zadań")).toBeTruthy();
  const [path, options] = vi.mocked(apiFetch).mock.calls[0];
  expect(path).toBe("/teacher/tasks"); expect(options?.method).toBe("POST");
  expect(JSON.parse(options!.body as string)).toEqual({ python_version: "3.13", time_limit_seconds: 2, memory_limit_mb: 256, title: "Nowe zadanie", topic: "Python", description: "", theory: "", instructions: "", starter_code: "", difficulty: "EASY", task_type: "STANDARD", status: "DRAFT", estimated_time_minutes: null, tests: [], hints: [] });
});

it.each([false, true])("preserves raw Markdown when creating or editing a task (edit=%s)", async editing => {
  const originalMarkdown = "## Stary opis\n\n**Ważne**";
  vi.mocked(apiFetch).mockImplementation(async () => Response.json({ ...task, description: originalMarkdown,
    instructions: "- Stary punkt", theory: "Kod `len()`" }));
  open(editing);
  if (editing) {
    await screen.findByLabelText("Tytuł");
    expect((screen.getByLabelText("Krótki opis") as HTMLTextAreaElement).value).toBe(originalMarkdown);
    expect((screen.getByLabelText("Treść zadania") as HTMLTextAreaElement).value).toBe("- Stary punkt");
    expect((screen.getByLabelText("Krótka teoria") as HTMLTextAreaElement).value).toBe("Kod `len()`");
  } else fill();
  const markdown = {
    description: "## Opis\n\n**Ważne**: użyj `len()`.",
    instructions: "- Pierwszy punkt\n- Drugi punkt\n\n```python\nfor i in range(3):\n    print(i)\n```",
    theory: "### Teoria\n\n1. Wczytaj dane\n2. Oblicz wynik",
  };
  for (const [label, value] of [["Krótki opis", markdown.description], ["Treść zadania", markdown.instructions], ["Krótka teoria", markdown.theory]])
    fireEvent.change(screen.getByLabelText(label), { target: { value } });
  fireEvent.click(screen.getByRole("button", { name: editing ? "Zapisz zmiany" : "Utwórz zadanie" }));
  if (editing) await screen.findByText("Zmiany zostały zapisane.");
  else await screen.findByText("Lista zadań");
  const save = vi.mocked(apiFetch).mock.calls.find(([, options]) => options?.method === (editing ? "PATCH" : "POST"));
  expect(save).toBeTruthy();
  expect(JSON.parse(save![1]!.body as string)).toMatchObject(markdown);
});
it("validates required fields, whitespace and positive integer time", () => {
  open(); fireEvent.click(screen.getByRole("button", { name: "Utwórz zadanie" }));
  expect(screen.getByRole("alert")).toBeTruthy(); expect(apiFetch).not.toHaveBeenCalled(); fill();
  fireEvent.change(screen.getByLabelText("Przewidywany czas (minuty)"), { target: { value: "0" } });
  fireEvent.click(screen.getByRole("button", { name: "Utwórz zadanie" })); expect(apiFetch).not.toHaveBeenCalled();
});
it("loads an existing task and patches only changes including clearing time", async () => {
  open(true); expect(screen.getByRole("status").textContent).toContain("Ładowanie");
  await screen.findByLabelText("Tytuł");
  expect((screen.getByLabelText("Tytuł") as HTMLInputElement).value).toBe("Pętle");
  fireEvent.change(screen.getByLabelText("Tytuł"), { target: { value: "Nowy tytuł" } });
  fireEvent.change(screen.getByLabelText("Przewidywany czas (minuty)"), { target: { value: "" } });
  fireEvent.click(screen.getByRole("button", { name: "Zapisz zmiany" }));
  expect((await screen.findByText("Zmiany zostały zapisane.")).closest("[role=status]")).toBeTruthy();
  expect(JSON.parse(vi.mocked(apiFetch).mock.calls[1][1]!.body as string)).toEqual({ title: "Nowy tytuł", estimated_time_minutes: null });
});
it("blocks duplicate submissions and allows retry after save error", async () => {
  let resolve!: (response: Response) => void;
  vi.mocked(apiFetch).mockImplementationOnce(() => new Promise(done => { resolve = done; }));
  open(); fill(); fireEvent.click(screen.getByRole("button", { name: "Utwórz zadanie" }));
  const button = screen.getByRole("button", { name: "Zapisywanie…" }) as HTMLButtonElement;
  expect(button.disabled).toBe(true); fireEvent.click(button); expect(apiFetch).toHaveBeenCalledTimes(1);
  await act(async () => resolve(Response.json({}, { status: 500 })));
  expect(await screen.findByRole("alert")).toBeTruthy();
  fireEvent.click(screen.getByRole("button", { name: "Utwórz zadanie" })); expect(await screen.findByText("Lista zadań")).toBeTruthy();
});
it.each([401, 403, 404, 500])("handles load failure %s and retry", async status => {
  vi.mocked(apiFetch).mockResolvedValueOnce(Response.json({}, { status })); open(true);
  expect(await screen.findByRole("alert")).toBeTruthy(); expect(screen.queryByLabelText("Tytuł")).toBeNull();
  expect((screen.getByRole("button", { name: "Podgląd" }) as HTMLButtonElement).disabled).toBe(true);
  if ([401, 403].includes(status)) expect(auth.retrySession).toHaveBeenCalledOnce();
  fireEvent.click(screen.getByRole("button", { name: "Spróbuj ponownie" })); await screen.findByLabelText("Tytuł");
});
it("skips unchanged PATCH and cancels to the list", async () => {
  open(true); await screen.findByLabelText("Tytuł"); fireEvent.click(screen.getByRole("button", { name: "Zapisz zmiany" }));
  await waitFor(() => expect(screen.getByRole("status").textContent).toBe("Brak zmian do zapisania."));
  expect(apiFetch).toHaveBeenCalledTimes(1); fireEvent.click(screen.getByRole("link", { name: "Anuluj" })); expect(await screen.findByText("Lista zadań")).toBeTruthy();
});

it.each(["light", "dark"])("shows all Figma editor placeholders in %s mode without saving their data", async mode => {
  theme.value = mode;
  open(); fill();
  expect(screen.getByRole("region", { name: "Przypadki testowe" })).toBeTruthy();
  expect(screen.getByRole("region", { name: "Podpowiedzi" })).toBeTruthy();
  expect(screen.getByRole("region", { name: "Gotowość zadania" })).toBeTruthy();
  expect(screen.getByRole("region", { name: "Publikacja — placeholder" })).toBeTruthy();
  expect((screen.getByLabelText("Krótka teoria") as HTMLTextAreaElement).disabled).toBe(false);
  expect((screen.getByLabelText("Treść zadania") as HTMLTextAreaElement).disabled).toBe(false);
  expect(screen.queryByRole("button", { name: "Archiwizuj zadanie" })).toBeNull();
  expect((screen.getByRole("button", { name: "Podgląd" }) as HTMLButtonElement).disabled).toBe(false);
  for (const name of ["Dodaj podpowiedź", "Wyślij do recenzji publicznej"])
    expect((screen.getByRole("button", { name }) as HTMLButtonElement).disabled).toBe(true);
  expect(apiFetch).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole("button", { name: "Utwórz zadanie" }));
  await screen.findByText("Lista zadań");
  const payload = JSON.parse(vi.mocked(apiFetch).mock.calls[0][1]!.body as string);
  expect(Object.keys(payload).sort()).toEqual(["description", "difficulty", "estimated_time_minutes", "hints", "instructions", "memory_limit_mb", "python_version", "starter_code", "status", "task_type", "tests", "theory", "time_limit_seconds", "title", "topic"]);
});

it("opens archived tasks read-only and restores before enabling editing", async () => {
  let archived = true;
  vi.mocked(apiFetch).mockImplementation(async (_path, options) => {
    if (options?.method === "PATCH") archived = false;
    return Response.json({ ...task, is_archived: archived });
  });
  open(true); await screen.findByLabelText("Tytuł");
  const field = screen.getByLabelText("Tytuł") as HTMLInputElement;
  expect(field.closest("fieldset")?.disabled).toBe(true);
  expect(screen.getByText("Tylko do odczytu. Przywróć zadanie, aby ponownie je edytować.")).toBeTruthy();
  expect(screen.queryByRole("button", { name: "Zapisz zmiany" })).toBeNull();
  fireEvent.submit(field.closest("form")!);
  expect(vi.mocked(apiFetch).mock.calls.filter(([, options]) => options?.method === "PATCH")).toHaveLength(0);
  fireEvent.click(screen.getByRole("button", { name: "Przywróć" }));
  await screen.findByRole("button", { name: "Zapisz zmiany" });
  await screen.findByLabelText("Tytuł");
  expect(screen.getByLabelText("Tytuł").closest("fieldset")?.disabled).toBe(false);
  expect(apiFetch).toHaveBeenCalledWith("/teacher/tasks/7/restore", expect.objectContaining({ method: "PATCH" }));
});

it.each(["light", "dark"])("archives an existing task in %s mode and switches to read-only", async mode => {
  theme.value = mode;
  let finish!: (response: Response) => void;
  vi.mocked(apiFetch).mockImplementation(async (_path, options) => options?.method === "PATCH"
    ? new Promise(done => { finish = done; }) : Response.json({ ...task, is_archived: false }));
  open(true); await screen.findByLabelText("Tytuł");
  fireEvent.click(screen.getByRole("button", { name: "Archiwizuj zadanie" }));
  const pending = screen.getByRole("button", { name: "Archiwizowanie…" }) as HTMLButtonElement;
  expect(pending.disabled).toBe(true); fireEvent.click(pending);
  expect(vi.mocked(apiFetch).mock.calls.filter(([, options]) => options?.method === "PATCH")).toHaveLength(1);
  expect(apiFetch).toHaveBeenCalledWith("/teacher/tasks/7/archive", expect.objectContaining({ method: "PATCH" }));
  await act(async () => finish(Response.json({ ...task, is_archived: true })));
  expect((await screen.findByRole("status")).textContent).toBe("Zadanie zostało zarchiwizowane.");
  expect(screen.queryByRole("button", { name: "Archiwizuj zadanie" })).toBeNull();
  expect(screen.getByRole("button", { name: "Przywróć" })).toBeTruthy();
  expect(screen.getByLabelText("Tytuł").closest("fieldset")?.disabled).toBe(true);
});

it("keeps editing available and allows retry when archiving fails", async () => {
  vi.mocked(apiFetch).mockImplementation(async (_path, options) => options?.method === "PATCH"
    ? Response.json({}, { status: 500 }) : Response.json({ ...task, is_archived: false }));
  open(true); await screen.findByLabelText("Tytuł");
  fireEvent.click(screen.getByRole("button", { name: "Archiwizuj zadanie" }));
  expect(await screen.findByRole("alert")).toBeTruthy();
  expect((screen.getByRole("button", { name: "Archiwizuj zadanie" }) as HTMLButtonElement).disabled).toBe(false);
  expect(screen.getByLabelText("Tytuł").closest("fieldset")?.disabled).toBe(false);
});

it.each(["light", "dark"])("loads and saves learning content and exact Python whitespace in %s mode", async mode => {
  theme.value = mode;
  const code = "    print('hello')\n\n";
  vi.mocked(apiFetch).mockImplementation(async () => Response.json({ ...task, theory: "Theory", instructions: "Context", starter_code: code }));
  open(true);
  await screen.findByDisplayValue("Theory");
  const editor = await screen.findByLabelText("Kod startowy Python") as HTMLTextAreaElement;
  expect(editor.value).toBe(code);
  expect(editor.dataset.theme).toBe(mode === "dark" ? "vs-dark" : "light");
  fireEvent.change(screen.getByLabelText("Krótka teoria"), { target: { value: "New theory" } });
  fireEvent.change(screen.getByLabelText("Treść zadania"), { target: { value: "New instructions" } });
  fireEvent.change(editor, { target: { value: code + "# end\n" } });
  fireEvent.click(screen.getByRole("button", { name: "Zapisz zmiany" }));
  await screen.findByText("Zmiany zostały zapisane.", { selector: "[role=status] .app-notice__content" });
  expect(JSON.parse(vi.mocked(apiFetch).mock.calls[1][1]!.body as string)).toEqual({
    theory: "New theory", instructions: "New instructions", starter_code: code + "# end\n",
  });
});

it("keeps the archived code editor read-only", async () => {
  vi.mocked(apiFetch).mockResolvedValue(Response.json({ ...task, is_archived: true, starter_code: "print(1)" }));
  open(true);
  const editor = await screen.findByLabelText("Kod startowy Python") as HTMLTextAreaElement;
  expect(editor.readOnly).toBe(true);
  fireEvent.change(editor, { target: { value: "changed" } });
  expect(editor.value).toBe("print(1)");
});

it("requires instructions for READY while allowing an empty draft", () => {
  open(); fill();
  fireEvent.change(screen.getByLabelText("Krótki opis"), { target: { value: "Sam opis nie jest poleceniem" } });
  fireEvent.change(screen.getByLabelText("Status"), { target: { value: "READY" } });
  fireEvent.click(screen.getByRole("button", { name: "Utwórz zadanie" }));
  expect(screen.getByRole("alert").textContent).toContain("polecenie");
  expect(apiFetch).not.toHaveBeenCalled();
});

it("keeps summary and instructions in separate sections and saves them independently", async () => {
  open(); fill();
  const summary = screen.getByLabelText("Krótki opis");
  const instructions = screen.getByLabelText("Treść zadania");
  expect(summary.closest("form")?.id).toBe("task-basics-form");
  expect(instructions.closest("section")?.getAttribute("aria-label")).toBe("Treści edukacyjne");
  fireEvent.change(summary, { target: { value: "Short summary" } });
  fireEvent.change(instructions, { target: { value: "Detailed instructions" } });
  fireEvent.click(screen.getByRole("button", { name: "Utwórz zadanie" }));
  await screen.findByText("Lista zadań");
  expect(JSON.parse(vi.mocked(apiFetch).mock.calls[0][1]!.body as string)).toMatchObject({
    description: "Short summary", instructions: "Detailed instructions",
  });
});

it("switches Monaco theme without resetting unsaved content or reloading the task", async () => {
  const view = open(true);
  const editor = await screen.findByLabelText("Kod startowy Python") as HTMLTextAreaElement;
  fireEvent.change(editor, { target: { value: "    print('unsaved')\n" } });
  fireEvent.change(screen.getByLabelText("Treść zadania"), { target: { value: "Unsaved instructions" } });
  theme.value = "dark";
  view.rerender(formView(true));
  expect(editor.dataset.theme).toBe("vs-dark");
  expect(editor.value).toBe("    print('unsaved')\n");
  expect((screen.getByLabelText("Treść zadania") as HTMLTextAreaElement).value).toBe("Unsaved instructions");
  theme.value = "light";
  view.rerender(formView(true));
  expect(editor.dataset.theme).toBe("light");
  expect(editor.value).toBe("    print('unsaved')\n");
  expect(apiFetch).toHaveBeenCalledTimes(1);
});

it("locks content while saving and preserves it after a failed PATCH for retry", async () => {
  let finish!: (response: Response) => void;
  vi.mocked(apiFetch)
    .mockResolvedValueOnce(Response.json(task))
    .mockImplementationOnce(() => new Promise(resolve => { finish = resolve; }))
    .mockImplementation(async () => Response.json(task));
  open(true);
  const editor = await screen.findByLabelText("Kod startowy Python") as HTMLTextAreaElement;
  for (const [label, value] of [["Krótki opis", "New summary"], ["Krótka teoria", "New theory"],
    ["Treść zadania", "New instructions"], ["Kod startowy Python", "    pass\n"]]) {
    fireEvent.change(screen.getByLabelText(label), { target: { value } });
  }
  fireEvent.click(screen.getByRole("button", { name: "Zapisz zmiany" }));
  expect(editor.readOnly).toBe(true);
  expect(screen.getByLabelText("Treść zadania").closest("fieldset")?.disabled).toBe(true);
  await act(async () => finish(Response.json({}, { status: 500 })));
  await screen.findByRole("alert");
  expect(editor.readOnly).toBe(false);
  expect(editor.value).toBe("    pass\n");
  expect((screen.getByLabelText("Treść zadania") as HTMLTextAreaElement).value).toBe("New instructions");
  fireEvent.click(screen.getByRole("button", { name: "Zapisz zmiany" }));
  await screen.findByText("Zmiany zostały zapisane.", { selector: "[role=status] .app-notice__content" });
  expect(vi.mocked(apiFetch).mock.calls[2][1]?.body).toBe(vi.mocked(apiFetch).mock.calls[1][1]?.body);
  expect(JSON.parse(vi.mocked(apiFetch).mock.calls[2][1]!.body as string)).toEqual({
    description: "New summary", theory: "New theory", instructions: "New instructions", starter_code: "    pass\n",
  });
});

vi.mock("../api/tasks", async importOriginal => ({
  ...await importOriginal<typeof import("../api/tasks")>(),
  getExecutionEnvironments: async () => ["3.11", "3.12", "3.13", "3.14"],
}));

it("persists execution settings and restores saved values", async () => {
  vi.mocked(apiFetch).mockImplementation(async () => Response.json({ ...task, python_version: "3.12", time_limit_seconds: 4.5, memory_limit_mb: 128 }));
  open(true); await screen.findByLabelText("Środowisko");
  expect((screen.getByLabelText("Środowisko") as HTMLSelectElement).value).toBe("3.12");
  expect((screen.getByLabelText("Limit czasu (s)") as HTMLInputElement).value).toBe("4.5");
  expect((screen.getByLabelText("Limit pamięci (MB)") as HTMLInputElement).value).toBe("128");
  for (const version of ["3.11", "3.12", "3.13", "3.14"]) expect(screen.getByRole("option", { name: `Python ${version}` })).toBeTruthy();
  fireEvent.change(screen.getByLabelText("Środowisko"), { target: { value: "3.14" } });
  fireEvent.change(screen.getByLabelText("Limit czasu (s)"), { target: { value: "3" } });
  fireEvent.change(screen.getByLabelText("Limit pamięci (MB)"), { target: { value: "256" } });
  fireEvent.click(screen.getByRole("button", { name: "Zapisz zmiany" }));
  await screen.findByText("Zmiany zostały zapisane.");
  expect(JSON.parse(vi.mocked(apiFetch).mock.lastCall![1]!.body as string)).toEqual({ python_version: "3.14", time_limit_seconds: 3, memory_limit_mb: 256 });
});
