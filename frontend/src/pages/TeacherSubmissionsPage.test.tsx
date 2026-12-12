import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { Link, MemoryRouter, Route, Routes } from "react-router-dom";
import TeacherSubmissionsPage from "./TeacherSubmissionsPage";
import { apiFetch } from "../api/client";

vi.mock("../api/client", () => ({ apiFetch: vi.fn() }));
vi.mock("../theme/ThemeProvider", () => ({ useTheme: () => ({ theme: "light" }) }));
vi.mock("../components/PythonCodeEditor", () => ({ default: (p: { value: string; readOnly: boolean }) =>
  <textarea aria-label="Kod rozwiązania" value={p.value} readOnly={p.readOnly} /> }));
const student = { id: 3, login: "anna", status: "ACTIVE" };
const v1 = { id: 10, version: 1, submitted_at: "2026-11-03T10:00:00Z", passed_tests: 0, failed_tests: 1, total_tests: 1, all_passed: false };
const v2 = { ...v1, id: 11, version: 2, passed_tests: 1, failed_tests: 0, all_passed: true };
let empty = false;
let failure = 0;
let runtime = "time_limit_exceeded";
let structuralConfig: Record<string, unknown> = {};
beforeEach(() => {
  empty = false; failure = 0; runtime = "time_limit_exceeded";
  structuralConfig = {};
  vi.mocked(apiFetch).mockReset().mockImplementation(async path => {
    if (failure) return Response.json({}, { status: failure });
    if (path.includes("/students/")) return Response.json({ student, items: empty ? [] : [v2, v1], total: empty ? 0 : 2, limit: 25, offset: 0, can_view_student_notes: false });
    if (path.includes("submissions?")) return Response.json({ items: empty ? [] : [{ student, submission_count: 2, latest_submission: v2 }], total: empty ? 0 : 1, limit: 25, offset: 0 });
    if (path.endsWith("/task")) return Response.json({ id: 7, title: "Pętle", instructions: "Wypisz liczby od 1 do 10, używając pętli for." });
    if (path.startsWith("/teacher/submissions/")) {
      const version = path.endsWith("11") ? v2 : v1;
      return Response.json({ ...version, task_id: 7, total_hints: 3, student, source_code: `print(${version.version})`,
        used_hints: [{ hint_id: 9, reveal_order: 1, revealed_at: v1.submitted_at }],
        test_results: [{ number: 1, definition: { name: "Tajny test", test_type: "INPUT_OUTPUT", is_hidden: true,
          config: { input_data: "sekret", expected_output: "ok" } }, execution_details_available: true,
          result: { status: version.all_passed ? "passed" : "failed", details: { actual_output: "ok", execution: { status: runtime, stderr: "NameError: name missing" } } } },
          { number: 2, definition: { name: "Publiczny test", test_type: "STRUCTURAL", is_hidden: false, config: structuralConfig }, result: { status: "passed" }, execution_details_available: false }] });
    }
    return Response.json({ id: 7, title: "Pętle", instructions: "Wypisz liczby od 1 do 10, używając pętli for." });
  });
});
afterEach(cleanup);
function mount(detail = false) {
  render(<MemoryRouter initialEntries={[detail ? "/teacher/tasks/7/students/3/submissions" : "/teacher/tasks/7/submissions"]}>
    <Routes><Route path="/teacher/tasks/:taskId/submissions" element={<TeacherSubmissionsPage />} />
      <Route path="/teacher/tasks/:taskId/students/:studentId/submissions" element={<TeacherSubmissionsPage />} /></Routes></MemoryRouter>);
}

it("renders Markdown in the task description and instructions while reviewing work", async () => {
  const original = vi.mocked(apiFetch).getMockImplementation()!;
  vi.mocked(apiFetch).mockImplementation((path, options) => path.endsWith("/task")
    ? Promise.resolve(Response.json({ id: 7, title: "Pętle", description: "## Cel zadania", instructions: "Zastosuj **pętlę**.\n\n```python\nprint(123)\n```" }))
    : original(path, options));
  mount(true);
  expect(await screen.findByRole("heading", { name: "Cel zadania" })).toBeTruthy();
  expect(screen.getByText("pętlę").tagName).toBe("STRONG");
  expect(screen.getByText("print(123)").closest("pre")).toBeTruthy();
});

it.each([
  ["FUNCTION_EXISTS", "oblicz", "Kod powinien zawierać funkcję: oblicz"],
  ["CLASS_EXISTS", "Uczen", "Kod powinien zawierać klasę: Uczen"],
  ["CALLS_FUNCTION", "print", "Kod powinien wywoływać funkcję: print"],
  ["VARIABLE_EXISTS", "wynik", "Kod powinien definiować zmienną: wynik"],
  ["VARIABLE_USED", "wynik", "Kod powinien odczytywać zmienną: wynik"],
  ["USES_FOR", null, "Kod powinien zawierać pętlę for"],
  ["USES_WHILE", null, "Kod powinien zawierać pętlę while"],
  ["USES_IF", null, "Kod powinien zawierać instrukcję if"],
])("shows the stored structural requirement for %s alongside the status", async (rule, name, description) => {
  structuralConfig = { rule_type: rule, expected_value: name };
  mount(true);
  expect(await screen.findByText(description, { selector: ".submission-rule-description" })).toBeTruthy();
  expect(screen.queryByText("Sprawdzana reguła")).toBeNull();
  expect(screen.queryByText("Szczegóły wykonania nie zostały zapisane w tej historycznej wersji.")).toBeNull();
});

it("lists submitted students, counts, latest scores and opens their versions", async () => {
  mount();
  expect(await screen.findByText("anna")).toBeTruthy();
  expect(screen.getByText("2")).toBeTruthy();
  expect(screen.getByText("1 / 1 testów")).toBeTruthy();
  fireEvent.click(screen.getByRole("link", { name: "Zobacz rozwiązania" }));
  expect(await screen.findByRole("button", { name: /Wersja 2/ })).toBeTruthy();
});
it("shows empty task and empty student states", async () => {
  empty = true; mount();
  expect(await screen.findByText("Żaden uczeń nie wysłał jeszcze rozwiązania tego zadania.")).toBeTruthy();
  cleanup(); mount(true);
  expect(await screen.findByText("Ten uczeń nie ma wysłanych rozwiązań tego zadania.")).toBeTruthy();
});
it("switches immutable code snapshots and exposes hidden and public results and hint identities", async () => {
  mount(true);
  const editor = await screen.findByLabelText("Kod rozwiązania") as HTMLTextAreaElement;
  expect(editor.value).toBe("print(2)"); expect(editor.readOnly).toBe(true);
  expect(screen.getByRole("heading", { name: "Polecenie" })).toBeTruthy();
  expect(screen.getByText("Wypisz liczby od 1 do 10, używając pętli for.")).toBeTruthy();
  expect(screen.queryByText("Historia formalnie wysłanych wersji · Tylko do odczytu")).toBeNull();
  expect(screen.getByText("Tajny test")).toBeTruthy(); expect(screen.getByText("Ukryty")).toBeTruthy();
  expect(screen.getByText("Publiczny")).toBeTruthy();
  expect(screen.queryByRole("heading", { name: "Wykorzystane podpowiedzi" })).toBeNull();
  expect(screen.getByText("Podpowiedzi").nextElementSibling?.textContent).toBe("1 z 3");
  expect(screen.getByText("Oczekiwane wyjście: ok")).toBeTruthy();
  expect(screen.getByText("Przekroczono limit czasu.")).toBeTruthy();
  expect(screen.queryByText("NameError: name missing")).toBeNull();
  expect(screen.getByText("Zaliczone").nextElementSibling?.textContent).toBe("1 z 1");
  fireEvent.click(screen.getByRole("button", { name: /Wersja 1/ }));
  expect((await screen.findByLabelText("Kod rozwiązania") as HTMLTextAreaElement).value).toBe("print(1)");
  expect(screen.queryByText("Wszystkie zaliczone")).toBeNull();
  expect(screen.getByText("Zaliczone").nextElementSibling?.textContent).toBe("0 z 1");
  expect(screen.queryByText("Niezaliczone")).toBeNull();
  expect(vi.mocked(apiFetch).mock.calls.every(([, options]) => !options?.method)).toBe(true);
});
it.each([403, 404])("handles %s without showing a submission", async status => {
  failure = status; mount(true);
  expect(await screen.findByRole("alert")).toBeTruthy();
  expect(screen.queryByLabelText("Kod rozwiązania")).toBeNull();
});
it("handles detail errors while keeping version navigation available", async () => {
  mount(true); await screen.findByLabelText("Kod rozwiązania");
  const original = vi.mocked(apiFetch).getMockImplementation()!;
  vi.mocked(apiFetch).mockImplementation((path, options) => path === "/teacher/submissions/10" ? Promise.resolve(Response.json({}, { status: 404 })) : original(path, options));
  fireEvent.click(screen.getByRole("button", { name: /Wersja 1/ }));
  expect(await screen.findByText("Nie znaleziono rozwiązania lub nie masz do niego dostępu.")).toBeTruthy();
  expect(screen.queryByLabelText("Kod rozwiązania")).toBeNull();
  expect(screen.getByRole("button", { name: /Wersja 2/ })).toBeTruthy();
});

function longHistoryServer(canViewNotes = false) {
  const versions = Array.from({ length: 123 }, (_, index) => ({ ...v1, version: 123-index,
    id: 1000+123-index, reviewer_teacher_id: null }));
  let currentStudent = student;
  return async (path: string) => {
    if (path.endsWith("/task")) return Response.json({ id: 7, title: "Pętle", instructions: "Polecenie" });
    if (path.endsWith("/note")) return Response.json({ student_id: currentStudent.id, content: "Notatka o uczniu", updated_at: null });
    if (path.includes("/students/")) {
      currentStudent = { ...student, id: Number(path.match(/\/students\/(\d+)/)?.[1]) };
      const offset = Number(new URL(path, "http://localhost").searchParams.get("offset"));
      return Response.json({ student: currentStudent, items: versions.slice(offset, offset+25), total: versions.length, limit: 25, offset, can_view_student_notes: canViewNotes });
    }
    if (path.startsWith("/teacher/submissions/")) {
      const version = versions.find(item => path.endsWith(`/${item.id}`))!;
      return Response.json({ ...version, task_id: 7, student: currentStudent, source_code: `print(${version.version})`,
        total_hints: 0, used_hints: [], test_results: [] });
    }
    return Response.json({ id: 7, title: "Pętle", instructions: "Polecenie" });
  };
}

it("pages through 123 versions and loads only the selected page", async () => {
  vi.mocked(apiFetch).mockImplementation(longHistoryServer());
  mount(true);
  expect(await screen.findByRole("button", { name: /^Wersja 123/ })).toBeTruthy();
  expect((await screen.findByLabelText("Kod rozwiązania") as HTMLTextAreaElement).value).toBe("print(123)");
  expect(screen.getAllByRole("button", { name: /^Wersja \d+/ })).toHaveLength(25);
  expect((screen.getByRole("button", { name: "Nowsze wersje" }) as HTMLButtonElement).disabled).toBe(true);
  for (const first of [98, 73, 48, 23]) {
    fireEvent.click(screen.getByRole("button", { name: "Starsze wersje" }));
    await screen.findByRole("button", { name: new RegExp(`^Wersja ${first}`) });
  }
  expect((await screen.findByLabelText("Kod rozwiązania") as HTMLTextAreaElement).value).toBe("print(23)");
  const navigation = within(screen.getByRole("navigation", { name: "Strony historii rozwiązań" }));
  expect(navigation.getByText("101–123 z 123")).toBeTruthy();
  expect(screen.getAllByRole("button", { name: /^Wersja \d+/ })).toHaveLength(23);
  expect((navigation.getByRole("button", { name: "Starsze wersje" }) as HTMLButtonElement).disabled).toBe(true);
  fireEvent.click(navigation.getByRole("button", { name: "Nowsze wersje" }));
  await screen.findByRole("button", { name: /^Wersja 48/ });
  const requests = vi.mocked(apiFetch).mock.calls.filter(([url]) => url.includes("/students/"));
  expect(requests.map(([url]) => Number(new URL(url, "http://localhost").searchParams.get("offset")))).toEqual([0, 25, 50, 75, 100, 75]);
  expect(requests.every(([url]) => new URL(url, "http://localhost").searchParams.get("limit") === "25")).toBe(true);
});

it("starts a different student's history at the newest page", async () => {
  vi.mocked(apiFetch).mockImplementation(longHistoryServer());
  render(<MemoryRouter initialEntries={["/teacher/tasks/7/students/3/submissions"]}>
    <Link to="/teacher/tasks/7/students/4/submissions">Inny uczeń</Link>
    <Routes><Route path="/teacher/tasks/:taskId/students/:studentId/submissions" element={<TeacherSubmissionsPage />} /></Routes>
  </MemoryRouter>);
  await screen.findByRole("button", { name: /^Wersja 123/ });
  fireEvent.click(screen.getByRole("button", { name: "Starsze wersje" }));
  await screen.findByRole("button", { name: /^Wersja 98/ });
  fireEvent.click(screen.getByRole("link", { name: "Inny uczeń" }));
  await screen.findByRole("button", { name: /^Wersja 123/ });
  const requests = vi.mocked(apiFetch).mock.calls.filter(([url]) => url.includes("/students/4/submissions"));
  expect(requests).toHaveLength(1);
  expect(new URL(requests[0][0], "http://localhost").searchParams.get("offset")).toBe("0");
});

it("keeps student notes and unsaved edits across unclaimed history pages and versions", async () => {
  const server = longHistoryServer(true);
  let releasePage!: () => void;
  const pendingPage = new Promise<void>(resolve => { releasePage = resolve; });
  vi.mocked(apiFetch).mockImplementation(async path => {
    if (path.includes("/students/3/submissions?") && new URL(path, "http://localhost").searchParams.get("offset") === "25") {
      await pendingPage;
    }
    return server(path);
  });
  mount(true);
  const note = await screen.findByLabelText("Twoja notatka") as HTMLTextAreaElement;
  await screen.findByDisplayValue("Notatka o uczniu");
  fireEvent.change(note, { target: { value: "Niezapisana notatka" } });
  fireEvent.click(screen.getByRole("button", { name: /^Wersja 122/ }));
  await screen.findByDisplayValue("print(122)");
  expect(note.value).toBe("Niezapisana notatka");
  fireEvent.click(screen.getByRole("button", { name: "Starsze wersje" }));
  await screen.findByText("Ładowanie historii rozwiązań…");
  expect(screen.getByLabelText("Twoja notatka")).toBe(note);
  expect(note.value).toBe("Niezapisana notatka");
  expect((screen.getByRole("button", { name: "Starsze wersje" }) as HTMLButtonElement).disabled).toBe(true);
  fireEvent.change(note, { target: { value: "Dopisane podczas ładowania" } });
  await act(async () => { releasePage(); });
  await screen.findByRole("button", { name: /^Wersja 98/ });
  expect(screen.getByLabelText("Twoja notatka")).toBe(note);
  expect(note.value).toBe("Dopisane podczas ładowania");
  expect(vi.mocked(apiFetch).mock.calls.filter(([url]) => url.endsWith("/note"))).toHaveLength(1);
});

it("does not request notes when the API denies permission even with a reviewed version", async () => {
  const server = longHistoryServer(false);
  vi.mocked(apiFetch).mockImplementation(async path => {
    const response = await server(path);
    if (path.includes("/students/") && !path.endsWith("/note")) {
      const data = await response.json();
      return Response.json({ ...data, items: data.items.map((version: typeof v1) => ({ ...version, reviewer_teacher_id: 99 })) });
    }
    return response;
  });
  mount(true); await screen.findByDisplayValue("print(123)");
  expect(screen.queryByLabelText("Twoja notatka")).toBeNull();
  expect(vi.mocked(apiFetch).mock.calls.some(([url]) => url.endsWith("/note"))).toBe(false);
});

it("shows an authorized student's notes even when this task has no submissions", async () => {
  const server = longHistoryServer(true);
  vi.mocked(apiFetch).mockImplementation(async path => {
    const response = await server(path);
    if (path.includes("/students/") && !path.endsWith("/note")) {
      const data = await response.json();
      return Response.json({ ...data, items: [], total: 0 });
    }
    return response;
  });
  mount(true);
  await screen.findByText("Ten uczeń nie ma wysłanych rozwiązań tego zadania.");
  expect(await screen.findByDisplayValue("Notatka o uczniu")).toBeTruthy();
});
