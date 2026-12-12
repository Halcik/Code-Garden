import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { Link, MemoryRouter, Route, Routes } from "react-router-dom";
import { getSolutionDraft } from "../api/solutions";
import { apiFetch } from "../api/client";
import { getHintSummary, getStudentHint } from "../api/studentHints";
import StudentTaskPage from "./StudentTaskPage";
import { friendlyMessages, fallbackMessage } from "../utils/pythonError";
import StudentTasksPage from "./StudentTasksPage";
import { taskUnderRevisionMessage } from "../api/studentTaskAccess";
import { ProtectedRoute } from "../auth/RouteGuards";

const auth = vi.hoisted(() => ({ retrySession: vi.fn(), role: "STUDENT" }));
const theme = vi.hoisted(() => ({ value: "light" }));
const monacoRender = vi.hoisted(() => vi.fn());
vi.mock("../auth/AuthProvider", () => ({ useAuth: () => ({ retrySession: auth.retrySession, loading: false, sessionError: "", user: { role: auth.role, status: "ACTIVE", teacher_approval: "APPROVED" } }) }));
vi.mock("../theme/ThemeProvider", () => ({ useTheme: () => ({ theme: theme.value }) }));
vi.mock("../api/client", () => ({ apiFetch: vi.fn() }));
vi.mock("../api/studentHints", () => ({ getHintSummary: vi.fn(async () => ({ total: 0 })), getStudentHint: vi.fn() }));
vi.mock("@monaco-editor/react", () => ({
  loader: { config: vi.fn() },
  default: (props: { value: string; onChange: (value: string) => void; theme: string; options: { readOnly: boolean; ariaLabel: string } }) => {
    monacoRender(props);
    return <textarea aria-label={props.options.ariaLabel} data-theme={props.theme} readOnly={props.options.readOnly} value={props.value} onChange={event => props.onChange(event.target.value)} />;
  },
}));
vi.mock("monaco-editor/editor/editor.worker?worker", () => ({ default: class {} }));
vi.mock("monaco-editor/languages/definitions/python/register", () => ({}));
vi.mock("monaco-editor/editor/editor.api", () => ({}));

vi.mock("../api/solutions", () => ({
  getSolutionDraft: vi.fn(async (id: number) => ({ source_code: id === 8 ? "print(8)" : task.starter_code, revision: 0, last_check: null, check_is_current: false, latest_submission: null })),
  saveSolutionDraft: vi.fn(async (_id: number, source_code: string) => ({ source_code, revision: 1, last_check: null, check_is_current: false, latest_submission: null })),
  submitSolution: vi.fn(),
}));
const task = { id: 7, title: "Walidacja hasła", topic: "Napisy", description: "Opis zadania\nDrugi akapit", instructions: "Napisz funkcję validate_password(password).", theory: "Użyj isdigit() i any().", difficulty: "MEDIUM", task_type: "FUNCTION", estimated_time_minutes: 20, starter_code: "def validate_password(password):\n    pass\n" };
function view(path = "/student/tasks/7") {
  return <MemoryRouter initialEntries={[path]}><Link to="/student/tasks/8">Inne zadanie</Link><Routes>
    <Route element={<ProtectedRoute role="STUDENT" />}><Route path="/student/tasks/:taskId" element={<StudentTaskPage />} /></Route>
    <Route path="/student/tasks" element={<p>Katalog ucznia</p>} />
    <Route path="/teacher" element={<p>Panel nauczyciela</p>} />
    <Route path="/admin" element={<p>Panel administratora</p>} />
  </Routes></MemoryRouter>;
}
function mount() { return render(view()); }
function code() { return screen.getByRole("textbox", { name: "Twój kod Python" }) as HTMLTextAreaElement; }
function deferred() {
  let resolve!: (response: Response) => void;
  let reject!: (reason: unknown) => void;
  const promise = new Promise<Response>((done, fail) => { resolve = done; reject = fail; });
  return { promise, resolve, reject };
}
beforeEach(() => {
  vi.mocked(getSolutionDraft).mockImplementation(async id => ({ source_code: id === 8 ? "print(8)" : task.starter_code, revision: 0, last_check: null, check_is_current: false, latest_submission: null, checked_hash: null, checked_at: null }));
  vi.clearAllMocks(); theme.value = "light"; auth.role = "STUDENT";
  vi.mocked(getHintSummary).mockResolvedValue({ total: 0 });
  vi.mocked(getStudentHint).mockReset();
  vi.mocked(apiFetch).mockReset().mockImplementation(async () => Response.json(task));
});
afterEach(cleanup);

it("explains a publication pause instead of opening the editor", async () => {
  vi.mocked(apiFetch).mockResolvedValue(Response.json({ detail: { code: "task_under_revision" } }, { status: 409 }));
  mount();
  expect(await screen.findByText(taskUnderRevisionMessage)).toBeTruthy();
  expect(screen.queryByRole("textbox", { name: "Twój kod Python" })).toBeNull();
});

it("renders Markdown in the description, instructions and theory", async () => {
  vi.mocked(apiFetch).mockResolvedValue(Response.json({ ...task,
    description: "## Opis Markdown\n\nTo **ważne**.",
    instructions: "- Użyj `len()`\n- Wypisz wynik\n\n```python\nprint(42)\n```",
    theory: "### Teoria Markdown\n\nPamiętaj o **wcięciach**.",
  }));
  mount();
  expect(await screen.findByRole("heading", { name: "Opis Markdown" })).toBeTruthy();
  expect(screen.getByText("ważne").tagName).toBe("STRONG");
  expect(screen.getByText("len()").tagName).toBe("CODE");
  expect(screen.getByText("print(42)").closest("pre")).toBeTruthy();
  expect(screen.getByRole("heading", { name: "Teoria Markdown" })).toBeTruthy();
  expect(screen.getByText("wcięciach").tagName).toBe("STRONG");
});

it("opens the real detail screen from the catalog and returns to the catalog", async () => {
  vi.mocked(apiFetch).mockImplementation(async path => path.startsWith("/student/tasks?")
    ? Response.json({ items: path.includes("view=assigned") ? [] : [task], total: path.includes("view=assigned") ? 0 : 1, limit: 24, offset: 0 }) : Response.json(task));
  render(<MemoryRouter initialEntries={["/student/tasks"]}><Routes>
    <Route path="/student/tasks" element={<StudentTasksPage />} />
    <Route path="/student/tasks/:taskId" element={<StudentTaskPage />} />
  </Routes></MemoryRouter>);
  fireEvent.click(await screen.findByRole("link", { name: task.title }));
  await screen.findByRole("textbox", { name: "Twój kod Python" });
  expect(code().value).toBe(task.starter_code);
  expect(screen.getByRole("heading", { name: task.title })).toBeTruthy();
  fireEvent.click(screen.getByRole("link", { name: "Zadania" }));
  expect(await screen.findByRole("link", { name: task.title })).toBeTruthy();
  expect(screen.queryByRole("textbox", { name: "Twój kod Python" })).toBeNull();
  expect(vi.mocked(apiFetch).mock.calls.map(([path]) => path).every(path => path.startsWith("/student/tasks"))).toBe(true);
});

it("loads detail through the student API, shows all material and initializes an editable Python editor", async () => {
  const pending = deferred();
  vi.mocked(apiFetch).mockReturnValueOnce(pending.promise);
  mount();
  expect(screen.getByRole("status").textContent).toBe("Ładowanie zadania…");
  expect(screen.queryByRole("textbox")).toBeNull();
  await act(async () => { pending.resolve(Response.json(task)); });
  expect(await screen.findByRole("heading", { name: task.title })).toBeTruthy();
  expect((await screen.findByRole("textbox", { name: "Twój kod Python" }) as HTMLTextAreaElement).value).toBe(task.starter_code);
  expect(code().readOnly).toBe(false);
  expect(screen.getByText("Opis zadania Drugi akapit").textContent).toBe(task.description);
  expect(screen.getByText(task.instructions)).toBeTruthy();
  expect(screen.getByText(task.theory)).toBeTruthy();
  for (const value of ["Napisy", "Średni", "Funkcyjne", "Szacowany czas: ~20 min"]) expect(screen.getAllByText(value).length).toBeGreaterThan(0);
  expect(apiFetch).toHaveBeenCalledOnce();
  expect(apiFetch).toHaveBeenCalledWith("/student/tasks/7", expect.objectContaining({ signal: expect.any(AbortSignal) }));
  expect(screen.queryByText("READY")).toBeNull();
  expect(screen.getByRole("heading", { name: "Testy automatyczne" })).toBeTruthy();
  expect(screen.getByText("Sprawdź rozwiązanie, aby zobaczyć wyniki testów.")).toBeTruthy();
  expect(screen.getByLabelText("Kategoria zadania: Napisy").textContent).toBe("Napisy");
  expect(screen.getByLabelText("Kategoria zadania: Napisy").textContent).not.toBe(task.title);
  expect(screen.getByRole("region", { name: "Wynik uruchomienia" })).toBeTruthy();
});

it("keeps student edits through rerenders and both theme changes without writes", async () => {
  const { rerender } = mount();
  await screen.findByRole("textbox", { name: "Twój kod Python" });
  fireEvent.change(code(), { target: { value: "print('moja praca')" } });
  expect(task.starter_code).toBe("def validate_password(password):\n    pass\n");
  rerender(view());
  expect(code().value).toBe("print('moja praca')");
  expect(code().dataset.theme).toBe("light");
  theme.value = "dark"; rerender(view());
  expect(code().dataset.theme).toBe("vs-dark");
  expect(code().value).toBe("print('moja praca')");
  theme.value = "light"; rerender(view());
  expect(code().dataset.theme).toBe("light");
  expect(code().value).toBe("print('moja praca')");
  expect(apiFetch).toHaveBeenCalledOnce();
});

it("preserves edited code when revealing hints and changing theme", async () => {
  vi.mocked(getHintSummary).mockResolvedValue({ total: 1 });
  vi.mocked(getStudentHint).mockResolvedValue({ number: 1, title: "Kierunek", content: "Sprawdź długość hasła." });
  const { rerender } = mount();
  await screen.findByRole("textbox", { name: "Twój kod Python" });
  fireEvent.change(code(), { target: { value: "moja praca" } });
  fireEvent.click(await screen.findByRole("button", { name: "Pokaż podpowiedź" }));
  await screen.findByText("Sprawdź długość hasła.");
  expect(code().value).toBe("moja praca");
  theme.value = "dark"; rerender(view());
  expect(code().value).toBe("moja praca");
  expect(code().dataset.theme).toBe("vs-dark");
  expect(screen.getByText("Wykorzystane podpowiedzi: 1 z 1")).toBeTruthy();
  expect(getStudentHint).toHaveBeenCalledOnce();
  expect(apiFetch).toHaveBeenCalledOnce();
});

it("clears the old code while navigating and initializes the next task's starter once", async () => {
  const pending = deferred();
  vi.mocked(apiFetch).mockResolvedValueOnce(Response.json(task)).mockReturnValueOnce(pending.promise);
  mount(); await screen.findByRole("textbox", { name: "Twój kod Python" });
  fireEvent.change(code(), { target: { value: "moja praca dla 7" } });
  const firstSignal = vi.mocked(apiFetch).mock.calls[0][1]?.signal;
  fireEvent.click(screen.getByRole("link", { name: "Inne zadanie" }));
  expect(firstSignal?.aborted).toBe(true);
  expect(screen.queryByRole("textbox")).toBeNull();
  expect(screen.queryByText(task.title)).toBeNull();
  expect(screen.getByRole("status").textContent).toBe("Ładowanie zadania…");
  await act(async () => { pending.resolve(Response.json({ ...task, id: 8, title: "Drugie zadanie", starter_code: "print(8)" })); });
  await screen.findByRole("heading", { name: "Drugie zadanie" });
  expect(code().value).toBe("print(8)");
  expect(vi.mocked(apiFetch).mock.calls.map(([path]) => path)).toEqual(["/student/tasks/7", "/student/tasks/8"]);
});

it.each([null, ""])("handles %s starter code as an empty editable buffer and absent optional material", async starter_code => {
  vi.mocked(getSolutionDraft).mockResolvedValueOnce({ source_code: starter_code ?? "", revision: 0, last_check: null, check_is_current: false, latest_submission: null, checked_hash: null, checked_at: null });
  vi.mocked(apiFetch).mockResolvedValueOnce(Response.json({ ...task, starter_code, theory: null, instructions: null, description: "", estimated_time_minutes: null }));
  mount(); await screen.findByRole("textbox", { name: "Twój kod Python" });
  expect(code().value).toBe("");
  expect(screen.getByText("Do tego zadania nie dodano teorii.")).toBeTruthy();
  expect(screen.getByText("Brak opisu zadania.")).toBeTruthy();
  expect(screen.getByText("Czas nieokreślony")).toBeTruthy();
  fireEvent.change(code(), { target: { value: "print(1)" } });
  expect(code().value).toBe("print(1)");
});

it("shows instructions even when the catalog description is empty and treats content as plain text", async () => {
  vi.mocked(apiFetch).mockResolvedValueOnce(Response.json({ ...task, description: "", instructions: '<script>alert("hello")</script>' }));
  mount(); await screen.findByRole("textbox", { name: "Twój kod Python" });
  expect(screen.getByText('<script>alert("hello")</script>')).toBeTruthy();
  expect(document.querySelector("script")).toBeNull();
  expect(screen.queryByText("Brak opisu zadania.")).toBeNull();
});

it("shows unavailable tasks without an editor and provides a way back to the catalog", async () => {
  vi.mocked(apiFetch).mockResolvedValueOnce(new Response(null, { status: 404 }));
  mount();
  expect((await screen.findByRole("alert")).textContent).toContain("Nie znaleziono zadania lub jest ono niedostępne.");
  expect(screen.getByRole("heading", { name: "Zadanie niedostępne" })).toBeTruthy();
  expect(screen.queryByRole("textbox")).toBeNull();
  expect(screen.queryByRole("button", { name: "Spróbuj ponownie" })).toBeNull();
  fireEvent.click(screen.getByRole("link", { name: "Wróć do katalogu zadań" }));
  expect(screen.getByText("Katalog ucznia")).toBeTruthy();
  expect(auth.retrySession).not.toHaveBeenCalled();
});

it.each([401, 403])("refreshes the session on %s without exposing task content", async status => {
  vi.mocked(apiFetch).mockResolvedValueOnce(new Response(null, { status }));
  mount(); await screen.findByRole("alert");
  expect(auth.retrySession).toHaveBeenCalledOnce();
  expect(screen.queryByRole("textbox")).toBeNull();
  expect(screen.queryByText(task.instructions)).toBeNull();
});

it.each(["server", "network"])("can retry a %s failure and load starter code", async failure => {
  if (failure === "server") vi.mocked(apiFetch).mockResolvedValueOnce(new Response(null, { status: 500 }));
  else vi.mocked(apiFetch).mockRejectedValueOnce(new Error("Brak połączenia"));
  mount(); await screen.findByRole("alert");
  fireEvent.click(screen.getByRole("button", { name: "Spróbuj ponownie" }));
  await screen.findByRole("textbox", { name: "Twój kod Python" });
  expect(code().value).toBe(task.starter_code);
  expect(screen.queryByRole("alert")).toBeNull();
  expect(vi.mocked(apiFetch).mock.calls.map(([path]) => path)).toEqual(["/student/tasks/7", "/student/tasks/7"]);
  expect(auth.retrySession).not.toHaveBeenCalled();
});

it.each(["success", "401", "network"])("ignores a stale %s response when switching tasks", async outcome => {
  const stale = deferred();
  vi.mocked(apiFetch).mockReturnValueOnce(stale.promise).mockResolvedValueOnce(Response.json({ ...task, id: 8, title: "Drugie zadanie", starter_code: "print(8)" }));
  mount();
  const signal = vi.mocked(apiFetch).mock.calls[0][1]?.signal;
  fireEvent.click(screen.getByRole("link", { name: "Inne zadanie" }));
  await screen.findByRole("textbox", { name: "Twój kod Python" });
  fireEvent.change(code(), { target: { value: "edytowany kod 8" } });
  await act(async () => {
    if (outcome === "network") stale.reject(new Error("Stary błąd"));
    else stale.resolve(outcome === "success" ? Response.json(task) : new Response(null, { status: 401 }));
  });
  expect(signal?.aborted).toBe(true);
  expect(code().value).toBe("edytowany kod 8");
  expect(screen.getByRole("heading", { name: "Drugie zadanie" })).toBeTruthy();
  expect(screen.queryByRole("alert")).toBeNull();
  expect(auth.retrySession).not.toHaveBeenCalled();
});

it("aborts a pending detail request on unmount", async () => {
  const pending = deferred();
  vi.mocked(apiFetch).mockReturnValueOnce(pending.promise);
  const { unmount } = mount();
  const signal = vi.mocked(apiFetch).mock.calls[0][1]?.signal;
  unmount();
  expect(signal?.aborted).toBe(true);
  await act(async () => { pending.reject(new Error("Cancelled")); });
  expect(auth.retrySession).not.toHaveBeenCalled();
});

it("enables persistent work controls after loading the draft", async () => {
  mount();
  await screen.findByRole("textbox", { name: "Twój kod Python" });
  expect((screen.getByRole("button", { name: "Zapisz wersję roboczą" }) as HTMLButtonElement).disabled).toBe(false);
  expect((screen.getByRole("button", { name: "Wyślij rozwiązanie" }) as HTMLButtonElement).disabled).toBe(false);
});

it("runs current code and stdin, blocks duplicate clicks and permits retry after infrastructure error", async () => {
  mount(); await screen.findByRole("textbox", { name: "Twój kod Python" });
  fireEvent.change(code(), { target: { value: "print(input())" } });
  fireEvent.change(screen.getByRole("textbox", { name: "Dane wejściowe" }), { target: { value: "hello" } });
  const pending = deferred(); vi.mocked(apiFetch).mockReturnValueOnce(pending.promise);
  fireEvent.click(screen.getByRole("button", { name: "Uruchom kod" }));
  expect((screen.getByRole("button", { name: "Uruchamianie…" }) as HTMLButtonElement).disabled).toBe(true);
  fireEvent.click(screen.getByRole("button", { name: "Uruchamianie…" }));
  expect(vi.mocked(apiFetch).mock.calls.filter(([path]) => path.endsWith("/run"))).toHaveLength(1);
  expect(screen.getByText("Oczekiwanie na wynik…")).toBeTruthy();
  expect(apiFetch).toHaveBeenLastCalledWith("/student/tasks/7/run", expect.objectContaining({ body: JSON.stringify({ source_code: "print(input())", stdin: "hello" }) }));
  await act(async () => pending.resolve(Response.json({}, { status: 503 })));
  expect(await screen.findByRole("alert")).toBeTruthy();
  expect((screen.getByRole("button", { name: "Uruchom kod" }) as HTMLButtonElement).disabled).toBe(false);
  fireEvent.click(screen.getByRole("button", { name: "Uruchom kod" }));
  await act(async () => {});
  expect(screen.queryByRole("button", { name: "Uruchamianie…" })).toBeNull();
});

it("shows stdout as plain text with whitespace, clears it on rerun and handles empty output", async () => {
  mount(); await screen.findByRole("textbox", { name: "Twój kod Python" });
  expect(screen.getByText("Uruchom kod, aby zobaczyć wynik programu.")).toBeTruthy();
  const stdout = "hello\n  <script>example</script>\n";
  vi.mocked(apiFetch).mockResolvedValueOnce(Response.json({ status: "completed", stdout, stderr: null, exit_code: 0, time: 0.01, memory: 8192 }));
  fireEvent.click(screen.getByRole("button", { name: "Uruchom kod" }));
  await screen.findByText("hello <script>example</script>");
  const output = screen.getByRole("region", { name: "Wynik uruchomienia" });
  expect(output.querySelector("pre")?.textContent).toBe(stdout);
  expect(output.querySelector("script")).toBeNull();
  const pending = deferred(); vi.mocked(apiFetch).mockReturnValueOnce(pending.promise);
  fireEvent.click(screen.getByRole("button", { name: "Uruchom kod" }));
  expect(output.querySelector("pre")).toBeNull();
  expect(screen.getByText("Oczekiwanie na wynik…")).toBeTruthy();
  await act(async () => pending.resolve(Response.json({ status: "completed", stdout: null, stderr: null, exit_code: 0, time: 0.01, memory: 8192 })));
  expect(await screen.findByText("Program nie wypisał nic na standardowe wyjście.")).toBeTruthy();
});

it.each([...Object.keys(friendlyMessages), "CustomProblem"])("shows %s with explanation and full original error alongside stdout", async type => {
  mount(); await screen.findByRole("textbox", { name: "Twój kod Python" });
  const stderr = `Traceback (most recent call last):\n  File "script.py", line 7, in <module>\n    bad()\n${type}: problem <script>alert(1)</script>\n`;
  vi.mocked(apiFetch).mockResolvedValueOnce(Response.json({ status: "execution_error", stdout: "before error\n", stderr, time: 0, memory: 0, exit_code: 1 }));
  fireEvent.click(screen.getByRole("button", { name: "Uruchom kod" }));
  expect(await screen.findByText(`Błąd: ${type}`)).toBeTruthy();
  expect(screen.getByText("Błąd w linii: 7")).toBeTruthy();
  expect(screen.getByText(friendlyMessages[type] ?? fallbackMessage)).toBeTruthy();
  const output = screen.getByRole("region", { name: "Wynik uruchomienia" });
  expect([...output.querySelectorAll("pre")].map(pre => pre.textContent)).toEqual(["before error\n", stderr]);
  expect(output.querySelector("script")).toBeNull();
  expect(screen.getByText("Czas: 0 s")).toBeTruthy();
  expect(screen.getByText("Pamięć: 0 KB")).toBeTruthy();
});

it.each(["Ostrzeżenie: dodatkowa informacja\n  <script>example</script>\n", "ValueError: świadomie wypisany tekst\n"])("keeps completed stderr diagnostic without classifying it as a failure: %s", async stderr => {
  mount(); await screen.findByRole("textbox", { name: "Twój kod Python" });
  vi.mocked(apiFetch).mockResolvedValueOnce(Response.json({ status: "completed", stdout: "ok\n", stderr, exit_code: 0 }));
  fireEvent.click(screen.getByRole("button", { name: "Uruchom kod" }));
  expect(await screen.findByText("Zakończono poprawnie")).toBeTruthy();
  expect(screen.getByLabelText("Wyjście programu").textContent).toBe("ok\n");
  expect(screen.getByLabelText("Diagnostyka programu").textContent).toBe(stderr);
  expect(screen.queryByRole("region", { name: "Błąd programu" })).toBeNull();
  expect(screen.queryByText("Wyjaśnienie")).toBeNull();
  expect(screen.queryByText(fallbackMessage)).toBeNull();
  expect(screen.queryByText(friendlyMessages.ValueError)).toBeNull();
  expect(screen.queryByText(/Błąd w linii:/)).toBeNull();
  const output = screen.getByRole("region", { name: "Wynik uruchomienia" });
  expect(output.querySelector("script")).toBeNull();
  expect(output.querySelector(".execution-stderr-label")).toBeNull();
});

it("shows an error without a line number", async () => {
  mount(); await screen.findByRole("textbox", { name: "Twój kod Python" });
  vi.mocked(apiFetch).mockResolvedValueOnce(Response.json({ status: "execution_error", stderr: "ValueError: bad" }));
  fireEvent.click(screen.getByRole("button", { name: "Uruchom kod" }));
  await screen.findByText("Błąd: ValueError");
  expect(screen.queryByText(/Błąd w linii:/)).toBeNull();
});

it("presents a program timeout as a result and keeps partial stdout", async () => {
  mount(); await screen.findByRole("textbox", { name: "Twój kod Python" });
  vi.mocked(apiFetch).mockResolvedValueOnce(Response.json({ status: "time_limit_exceeded", stdout: "partial", stderr: "diagnostyka przed zatrzymaniem" }));
  fireEvent.click(screen.getByRole("button", { name: "Uruchom kod" }));
  expect(await screen.findByText(/Program przekroczył dozwolony czas/)).toBeTruthy();
  expect(screen.getByText("partial")).toBeTruthy();
  expect(screen.getByLabelText("Diagnostyka programu").textContent).toBe("diagnostyka przed zatrzymaniem");
  expect(screen.queryByRole("region", { name: "Błąd programu" })).toBeNull();
  expect(screen.queryByRole("alert")).toBeNull();
});

it.each([503, 504, 500])("handles HTTP %s with a safe message and enables another run", async status => {
  mount(); await screen.findByRole("textbox", { name: "Twój kod Python" });
  vi.mocked(apiFetch).mockResolvedValueOnce(Response.json({ detail: "SECRET BACKEND TRACE" }, { status }));
  fireEvent.click(screen.getByRole("button", { name: "Uruchom kod" }));
  const alert = await screen.findByRole("alert");
  if (status === 504) expect(alert.textContent).toContain("czas oczekiwania na odpowiedź usługi");
  if (status === 503) expect(alert.textContent).toContain("niedostępna");
  expect(screen.queryByText(/SECRET/)).toBeNull();
  expect((screen.getByRole("button", { name: "Uruchom kod" }) as HTMLButtonElement).disabled).toBe(false);
  vi.mocked(apiFetch).mockResolvedValueOnce(Response.json({ status: "completed", stdout: "recovered" }));
  fireEvent.click(screen.getByRole("button", { name: "Uruchom kod" }));
  expect(await screen.findByText("recovered")).toBeTruthy();
  expect(screen.queryByRole("alert")).toBeNull();
});

const checked = {
  passed: 1, total: 2, all_passed: false, results: [
    { number: 1, position: 2, test_type: "INPUT_OUTPUT", is_public: true, status: "passed", details: { name: "Dodawanie", config: { input_data: "2 3", expected_output: "5" }, actual_output: "5\n" } },
    { number: 2, position: 7, test_type: "FUNCTION", is_public: false, status: "failed" },
  ],
};

it("checks current code without local stdin, blocks duplicate requests, renders ordered results and replaces them on retry", async () => {
  mount(); await screen.findByRole("textbox", { name: "Twój kod Python" });
  fireEvent.change(code(), { target: { value: "print(5)" } });
  fireEvent.change(screen.getByRole("textbox", { name: "Dane wejściowe" }), { target: { value: "LOCAL INPUT" } });
  const pending = deferred(); vi.mocked(apiFetch).mockReturnValueOnce(pending.promise);
  fireEvent.click(screen.getByRole("button", { name: "Sprawdź rozwiązanie" }));
  const button = screen.getByRole("button", { name: "Sprawdzanie…" }) as HTMLButtonElement;
  expect(button.disabled).toBe(true);
  fireEvent.click(button);
  await waitFor(() => expect(vi.mocked(apiFetch).mock.calls.filter(([path]) => path.endsWith("/check"))).toHaveLength(1));
  expect(apiFetch).toHaveBeenLastCalledWith("/student/tasks/7/check", expect.objectContaining({ body: JSON.stringify({ source_code: "print(5)", revision: 1 }) }));
  expect(screen.getByText("Oczekiwanie na wyniki testów…")).toBeTruthy();
  await act(async () => pending.resolve(Response.json(checked)));
  expect(await screen.findByLabelText("1 / 2 testów zaliczonych")).toBeTruthy();
  const region = screen.getByRole("region", { name: "Testy automatyczne" });
  expect([...region.querySelectorAll("li h3")].map(node => node.textContent)).toEqual(["Test publiczny · Dodawanie", "Ukryty test 2"]);
  expect([...region.querySelectorAll("li .solution-test-badge")].map(node => node.textContent)).toEqual(["Zaliczony", "Niezaliczony"]);
  const publicDetails = region.querySelector("details")!;
  expect(publicDetails.open).toBe(false);
  fireEvent.click(screen.getByLabelText("Szczegóły testu 1"));
  expect(publicDetails.open).toBe(true);
  expect(screen.getByText("Uzyskany wynik:")).toBeTruthy();
  expect(region.querySelectorAll("details")).toHaveLength(1);
  expect(region.textContent).toContain("2 3");
  expect(screen.queryByText("Wszystkie testy zostały zaliczone.")).toBeNull();
  const next = deferred(); vi.mocked(apiFetch).mockReturnValueOnce(next.promise);
  fireEvent.click(screen.getByRole("button", { name: "Sprawdź rozwiązanie" }));
  expect(screen.queryByLabelText("1 / 2 testów zaliczonych")).toBeNull();
  await act(async () => next.resolve(Response.json({ ...checked, passed: 2, all_passed: true, results: checked.results.map(test => ({ ...test, status: "passed" })) })));
  expect(await screen.findByText("Wszystkie testy zostały zaliczone.")).toBeTruthy();
  expect(screen.getByLabelText("2 / 2 testów zaliczonych")).toBeTruthy();
  expect((screen.getByRole("button", { name: "Sprawdź rozwiązanie" }) as HTMLButtonElement).disabled).toBe(false);
});

it.each([503, 504])("presents check infrastructure HTTP %s separately and allows retry", async status => {
  mount(); await screen.findByRole("textbox", { name: "Twój kod Python" });
  vi.mocked(apiFetch).mockResolvedValueOnce(Response.json({ detail: "SECRET BACKEND TRACE" }, { status }));
  fireEvent.click(screen.getByRole("button", { name: "Sprawdź rozwiązanie" }));
  expect((await screen.findByRole("alert")).textContent).toContain(status === 503 ? "niedostępna" : "czas oczekiwania");
  expect(screen.queryByText(/SECRET/)).toBeNull();
  expect(screen.queryByText(/0 \/ 2/)).toBeNull();
  expect((screen.getByRole("button", { name: "Sprawdź rozwiązanie" }) as HTMLButtonElement).disabled).toBe(false);
  vi.mocked(apiFetch).mockResolvedValueOnce(Response.json(checked));
  fireEvent.click(screen.getByRole("button", { name: "Sprawdź rozwiązanie" }));
  expect(await screen.findByLabelText("1 / 2 testów zaliczonych")).toBeTruthy();
  expect(screen.queryByRole("alert")).toBeNull();
});

it.each(["execution_error", "time_limit_exceeded"])("reuses execution diagnostics for public %s but never displays hidden diagnostics", async status => {
  mount(); await screen.findByRole("textbox", { name: "Twój kod Python" });
  const execution = { status, stderr: 'Traceback (most recent call last):\n  File "solution.py", line 3, in f\nZeroDivisionError: division by zero', stdout: "", time: 0, memory: 0, exit_code: 1 };
  vi.mocked(apiFetch).mockResolvedValueOnce(Response.json({ passed: 0, total: 2, all_passed: false, results: [
    { ...checked.results[0], status: "failed", details: { ...checked.results[0].details, execution } },
    // Defense in depth: even an unexpectedly populated hidden details object is ignored.
    { ...checked.results[1], details: { name: "SECRET", config: { arguments: ["SECRET"] }, execution: { ...execution, stderr: "SECRET TRACE" } } },
  ] }));
  fireEvent.click(screen.getByRole("button", { name: "Sprawdź rozwiązanie" }));
  expect(await screen.findByLabelText("0 / 2 testów zaliczonych")).toBeTruthy();
  fireEvent.click(screen.getByLabelText("Szczegóły testu 1"));
  if (status === "execution_error") {
    expect(screen.getByText(friendlyMessages.ZeroDivisionError)).toBeTruthy();
    expect(screen.getByText("Błąd w linii: 3")).toBeTruthy();
  } else expect(screen.getByText(/Program przekroczył dozwolony czas/)).toBeTruthy();
  expect(screen.queryByText(/SECRET/)).toBeNull();
});

it("shows public function values, structural names and safe zero-test state", async () => {
  mount(); await screen.findByRole("textbox", { name: "Twój kod Python" });
  vi.mocked(apiFetch).mockResolvedValueOnce(Response.json({ passed: 2, total: 2, all_passed: true, results: [
    { number: 1, position: 1, test_type: "FUNCTION", is_public: true, status: "passed", details: { name: "Wartość funkcji", config: { function_name: "f", arguments: [1, 2], expected_result: null }, actual_result: null, has_actual_result: true } },
    { number: 2, position: 2, test_type: "STRUCTURAL", is_public: true, status: "passed", details: { name: "Kod zawiera pętlę for", config: { rule_type: "USES_FOR" } } },
  ] }));
  fireEvent.click(screen.getByRole("button", { name: "Sprawdź rozwiązanie" }));
  fireEvent.click(await screen.findByLabelText("Szczegóły testu 1"));
  expect(screen.getByText("Uzyskana wartość:")).toBeTruthy();
  expect(screen.getAllByText("null")).toHaveLength(2);
  expect(screen.getByText(/Kod zawiera pętlę for/)).toBeTruthy();
  vi.mocked(apiFetch).mockResolvedValueOnce(Response.json({ passed: 0, total: 0, all_passed: false, results: [] }));
  fireEvent.click(screen.getByRole("button", { name: "Sprawdź rozwiązanie" }));
  expect(await screen.findByText("Do zadania nie dodano jeszcze testów.")).toBeTruthy();
  expect(screen.queryByText("Wszystkie testy zostały zaliczone.")).toBeNull();
});
