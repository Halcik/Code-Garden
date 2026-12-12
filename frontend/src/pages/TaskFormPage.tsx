import Notice from "../components/Notice";
import { AuthorPublicationHistory } from "./PublicationReviewsPage";
import TaskMarkdownHelp from "../components/teacher/TaskMarkdownHelp";
import CopyTaskButton from "../components/teacher/CopyTaskButton";
import TaskOrigin from "../components/teacher/TaskOrigin";
import type { TaskOriginData } from "../components/teacher/TaskOrigin";
import TaskPreviewDialog from "../components/teacher/TaskPreviewDialog";
import { submitPublication, withdrawPublication } from "../api/publication";
import TaskHints from "../components/teacher/TaskHints";
import type { HintPreviewState } from "../components/teacher/TaskHints";
import TaskAssignments from "../components/teacher/TaskAssignments";
import TaskTests from "../components/teacher/TaskTests";
import { lazy, Suspense, useEffect, useRef, useState } from "react";
import type { FormEvent } from "react";
import { Link, useLocation, useNavigate, useParams } from "react-router-dom";
import { getExecutionEnvironments, createTask, getTask, updateTask, archiveTask, restoreTask, DIFFICULTIES, STATUSES, TASK_TYPES, TasksApiError } from "../api/tasks";
import type { TaskInput } from "../api/tasks";
import type { TestInput } from "../api/taskTests";
import type { HintInput } from "../api/taskHints";
import { useAuth } from "../auth/AuthProvider";

const PythonCodeEditor = lazy(() => import("../components/PythonCodeEditor"));
import EditorIcon from "../components/teacher/EditorIcon";
import { ReviewRule, TaskSettingsPlaceholders } from "../components/teacher/TaskEditorPlaceholders";
import "../styles/task-editor.css";

const emptyForm = { python_version: "3.13", time_limit_seconds: "2", memory_limit_mb: "256", title: "", topic: "", description: "", theory: "", instructions: "", starter_code: "", difficulty: "", task_type: "", status: "DRAFT", estimated_time_minutes: "" };
type Form = typeof emptyForm;
export default function TaskFormPage() {
  const { taskId } = useParams();
  const navigate = useNavigate();
  const location = useLocation();
  const { retrySession } = useAuth();
  const [form, setForm] = useState<Form>(emptyForm);
  const [environments, setEnvironments] = useState<string[]>([]);
  const [environmentError, setEnvironmentError] = useState("");
  const [original, setOriginal] = useState<TaskInput | null>(null);
  const [origin, setOrigin] = useState<TaskOriginData | null>(null);
  const [loading, setLoading] = useState(Boolean(taskId));
  const [loadError, setLoadError] = useState("");
  const [error, setError] = useState("");
  const [success, setSuccess] = useState("");
  const [saving, setSaving] = useState(false);
  const [archived, setArchived] = useState(false);
  const [publicationStarted, setPublicationStarted] = useState(false);
  const [archiving, setArchiving] = useState(false);
  const [assigning, setAssigning] = useState(false);
  const [previewing, setPreviewing] = useState(false);
  const [previewHints, setPreviewHints] = useState<HintPreviewState>({ items: [], loading: Boolean(taskId), failed: false });
  const [attempt, setAttempt] = useState(0);
  const [draftTests, setDraftTests] = useState<TestInput[]>([]);
  const [testCount, setTestCount] = useState<number | null>(null);
  const [draftHints, setDraftHints] = useState<HintInput[]>([]);
  const [editingTest, setEditingTest] = useState(false);
  const [editingHint, setEditingHint] = useState(false);
  const locked = useRef(false);
  const generation = useRef(0);
  const publicationLocked = ["PENDING_TEACHER_REVIEW", "PENDING_ADMIN_REVIEW", "PUBLISHED"].includes(form.status);
  const readOnly = archived || publicationLocked;
  const publicationReady = Boolean(form.instructions.trim()) && testCount !== null && testCount > 0 && !editingTest;
  const hasUnsavedChanges = original !== null && Object.entries(original).some(([key, value]) =>
    String(value ?? "") !== String(form[key as keyof Form] ?? ""));
  const showUnsavedChanges = !readOnly && (hasUnsavedChanges || editingTest || editingHint || (!taskId && (Object.entries(emptyForm).some(([key, value]) => value !== form[key as keyof Form]) || draftTests.length > 0 || draftHints.length > 0)));
  function message(reason: unknown) {
    if (reason instanceof TasksApiError && [401, 403].includes(reason.status)) retrySession();
    return reason instanceof Error ? reason.message : "Sprawdź połączenie i spróbuj ponownie.";
  }
  useEffect(() => {
    const controller = new AbortController();
    setEnvironmentError("");
    getExecutionEnvironments(controller.signal).then(versions => { if (!controller.signal.aborted) setEnvironments(versions); }).catch(reason => {
      if (!controller.signal.aborted) setEnvironmentError(message(reason));
    });
    return () => controller.abort();
  }, [attempt, retrySession]);
  useEffect(() => {
    const controller = new AbortController();
    generation.current += 1;
    setError(""); setLoadError(""); setSuccess(""); setOriginal(null); setForm(emptyForm); setArchived(false);
    setOrigin(null);
    setAssigning(false);
    setPreviewing(false);
    setPreviewHints({ items: [], loading: Boolean(taskId), failed: false });
    setDraftTests([]); setDraftHints([]); setEditingTest(false); setEditingHint(false);
    if (!taskId) { setLoading(false); return () => controller.abort(); }
    setLoading(true);
    getTask(taskId, controller.signal).then(task => {
      if (controller.signal.aborted) return;
      setArchived(task.is_archived);
      setOrigin(task);
      setPublicationStarted((task.publication_round ?? 0) > 0);
      const data: TaskInput = { python_version: task.python_version ?? "3.13", time_limit_seconds: task.time_limit_seconds ?? 2, memory_limit_mb: task.memory_limit_mb ?? 256, title: task.title, topic: task.topic, description: task.description, theory: task.theory ?? "", instructions: task.instructions ?? "", starter_code: task.starter_code ?? "", difficulty: task.difficulty,
        task_type: task.task_type, status: task.status, estimated_time_minutes: task.estimated_time_minutes };
      setOriginal(data); setForm({ ...data, time_limit_seconds: String(data.time_limit_seconds), memory_limit_mb: String(data.memory_limit_mb), theory: data.theory ?? "", instructions: data.instructions ?? "", starter_code: data.starter_code ?? "", estimated_time_minutes: data.estimated_time_minutes?.toString() ?? "" });
    }).catch(reason => { if (!controller.signal.aborted) setLoadError(message(reason)); })
      .finally(() => { if (!controller.signal.aborted) setLoading(false); });
    return () => { controller.abort(); generation.current += 1; };
  }, [taskId, attempt, retrySession]);
  function change(key: keyof Form, value: string) { setForm(previous => ({ ...previous, [key]: value })); setSuccess(""); setError(""); }
  async function submit(event: FormEvent) {
    event.preventDefault();
    if (locked.current || readOnly) return;
    setError(""); setSuccess("");
    if (!taskId && (editingTest || editingHint)) {
      setError("Zapisz lub anuluj otwarty formularz testu albo podpowiedzi przed utworzeniem zadania."); return;
    }
    const cpu = Number(form.time_limit_seconds), memory = Number(form.memory_limit_mb);
    if (!Number.isFinite(cpu) || cpu <= 0 || cpu > 15 || !Number.isInteger(memory) || memory <= 0 || memory > 512) {
      setError("Limit czasu: ponad 0 do 15 s. Limit pamięci: od 1 do 512 MB."); return;
    }
    const minutes = form.estimated_time_minutes === "" ? null : Number(form.estimated_time_minutes);
    if (form.status === "READY" && !form.instructions.trim()) {
      setError("Gotowe zadanie musi zawierać polecenie."); return;
    }
    if (!form.title.trim() || !form.topic.trim() || !form.difficulty || !form.task_type ||
      (minutes !== null && (!Number.isInteger(minutes) || minutes <= 0 || minutes > 2147483647))) {
      setError("Uzupełnij tytuł, temat, poziom i typ zadania. Czas musi być dodatnią liczbą całkowitą."); return;
    }
    const data: TaskInput = { ...form, time_limit_seconds: cpu, memory_limit_mb: memory, title: form.title.trim(), topic: form.topic.trim(), description: form.description.trim(),
      difficulty: form.difficulty as TaskInput["difficulty"], task_type: form.task_type as TaskInput["task_type"],
      status: form.status as TaskInput["status"], estimated_time_minutes: minutes };
    const patch = Object.fromEntries(Object.entries(data).filter(([key, value]) => value !== original?.[key as keyof TaskInput]));
    if (taskId && !Object.keys(patch).length) { setSuccess("Brak zmian do zapisania."); return; }
    locked.current = true; setSaving(true);
    const current = generation.current;
    try {
      if (taskId) await updateTask(taskId, patch);
      else await createTask({ ...data, tests: draftTests, hints: draftHints });
      if (current !== generation.current) return;
      if (!taskId) navigate("/teacher/tasks", { state: { taskSaved: true } });
      else { setOriginal(data); setForm({ ...data, time_limit_seconds: String(data.time_limit_seconds), memory_limit_mb: String(data.memory_limit_mb), theory: data.theory ?? "", instructions: data.instructions ?? "", starter_code: data.starter_code ?? "", estimated_time_minutes: minutes?.toString() ?? "" }); setSuccess("Zmiany zostały zapisane."); }
    } catch (reason) { if (current === generation.current) setError(message(reason)); }
    finally { locked.current = false; setSaving(false); }
  }
  async function restore() {
    if (!taskId || locked.current) return;
    locked.current = true; setSaving(true); setError("");
    const current = generation.current;
    try {
      await restoreTask(taskId);
      if (current === generation.current) setAttempt(value => value + 1);
    } catch (reason) { if (current === generation.current) setError(message(reason)); }
    finally { locked.current = false; setSaving(false); }
  }
  async function archive() {
    if (!taskId || archived || locked.current) return;
    locked.current = true; setSaving(true); setArchiving(true); setError(""); setSuccess("");
    const current = generation.current;
    try {
      await archiveTask(Number(taskId));
      if (current === generation.current) {
        setArchived(true);
        setSuccess("Zadanie zostało zarchiwizowane.");
      }
    } catch (reason) { if (current === generation.current) setError(message(reason)); }
    finally { locked.current = false; setSaving(false); setArchiving(false); }
  }
  async function changePublication() {
    if (!taskId || archived || locked.current || hasUnsavedChanges) return;
    if (form.status !== "PUBLISHED" && !publicationReady) return;
    locked.current = true; setSaving(true); setError("");
    const current = generation.current;
    try {
      if (form.status === "PUBLISHED") await withdrawPublication(Number(taskId)); else await submitPublication(Number(taskId));
      if (current === generation.current) setAttempt(n => n + 1);
    } catch (reason) { if (current === generation.current) setError(message(reason)); }
    finally { locked.current = false; setSaving(false); }
  }
  const select = (key: "difficulty" | "task_type" | "status", label: string, values: Record<string, string>) =>
    <label>{label}<select required value={form[key]} onChange={event => change(key, event.target.value)}>
      <option value="" disabled>Wybierz…</option>{Object.entries(values).map(([value, text]) => <option key={value} value={value}>{text}</option>)}
    </select></label>;
  return <div className="task-editor">
    <div className="editor-header">
      <div className="editor-heading">
        <nav className="editor-breadcrumb" aria-label="Ścieżka zadania"><Link to="/teacher/tasks" aria-label="Wróć do listy zadań">Zadania</Link><span>/ {taskId ? STATUSES[form.status as keyof typeof STATUSES] : "Nowe zadanie"}</span></nav>
        <div className="editor-title-row"><h1>{taskId ? original?.title || "Edycja zadania" : "Utwórz zadanie"}</h1><span className={`user-badge ${!archived && form.status === "READY" ? "status-active" : "task-draft"}`}>{archived ? "Zarchiwizowane" : STATUSES[form.status as keyof typeof STATUSES]}</span></div>
        <p className="editor-save-note">{taskId ? "Edytuj dane zadania" : "Nowa wersja robocza · Uzupełnij informacje i zapisz zadanie"}</p>
        {taskId && <Link className="teacher-open-link" to={`/teacher/tasks/${taskId}/submissions`}>Rozwiązania uczniów</Link>}
        {origin && <TaskOrigin task={origin} />}
      </div>
      <div className="editor-header-actions"><button type="button" className="admin-button" disabled={loading || saving || Boolean(loadError)} onClick={() => setPreviewing(true)}><EditorIcon name="Eye" />Podgląd</button>
        {taskId && <CopyTaskButton taskId={Number(taskId)} disabled={loading || saving || Boolean(loadError) || hasUnsavedChanges || editingTest || editingHint}
          disabledReason={hasUnsavedChanges || editingTest || editingHint ? "Najpierw zapisz zmiany i zakończ edycję testu lub podpowiedzi, aby skopiować aktualną treść." : undefined} />}
        <button type="button" className="admin-button primary" disabled={!taskId || loading || saving || Boolean(loadError)} title={!taskId ? "Najpierw zapisz zadanie" : undefined} onClick={() => setAssigning(true)}><EditorIcon name="Send" />Przypisz zadanie</button>
        {archived ? <button className="admin-button primary" type="button" disabled={saving} onClick={restore}>{saving ? "Przywracanie…" : "Przywróć"}</button>
          : <button className="admin-button primary" form="task-basics-form" disabled={saving || readOnly || loading || Boolean(loadError)} type="submit"><EditorIcon name="Save" />{saving ? "Zapisywanie…" : taskId ? "Zapisz zmiany" : "Utwórz zadanie"}</button>}
      </div>
    </div>
    {loading ? <p role="status" className="admin-card admin-state">Ładowanie zadania…</p>
      : loadError ? <Notice variant="error"><p>{loadError}</p><button className="admin-button" onClick={() => setAttempt(value => value + 1)}>Spróbuj ponownie</button></Notice>
      : <>
        {saving && <Notice variant="saving">Zapisywanie zmian…</Notice>}
        {!saving && showUnsavedChanges && <Notice variant="warning">Niezapisane zmiany. Zapisz formularz zadania i zakończ edycję testu lub podpowiedzi.</Notice>}
        {error && <Notice variant="error">{error}</Notice>}{success && <Notice variant="success">{success}</Notice>}
        {location.state?.taskCopied && <Notice variant="success">Utworzono niezależną kopię jako wersję roboczą. Możesz ją teraz dostosować.</Notice>}
        {archived && <Notice variant="info" live={false}>Tylko do odczytu. Przywróć zadanie, aby ponownie je edytować.</Notice>}
        <div className="editor-columns">
          <div className="editor-main-column">
            <form id="task-basics-form" className="admin-card editor-card" onSubmit={submit} noValidate aria-busy={saving}>
              <div className="editor-section-heading"><div><h2>Podstawowe informacje</h2><p>Informacje widoczne dla ucznia przed otwarciem zadania</p></div></div>
              <fieldset disabled={saving || readOnly}>
                <label>Tytuł<input required maxLength={200} placeholder="Wpisz tytuł zadania" value={form.title} onChange={event => change("title", event.target.value)} /></label>
                <ReviewRule />
                <div className="editor-basics-grid">
                  <label>Temat<input required maxLength={100} placeholder="Wpisz temat" value={form.topic} onChange={event => change("topic", event.target.value)} /></label>
                  {select("difficulty", "Poziom trudności", DIFFICULTIES)}{select("task_type", "Typ zadania", TASK_TYPES)}
                  <label>Przewidywany czas (minuty)<input type="number" min={1} max={2147483647} step={1} placeholder="np. 20" value={form.estimated_time_minutes} onChange={event => change("estimated_time_minutes", event.target.value)} /></label>
                </div>
                <label>Krótki opis<textarea aria-describedby="task-education-markdown-help" rows={3} placeholder="Dodaj krótki opis zadania" value={form.description} onChange={event => change("description", event.target.value)} /></label>
                <div className="editor-basics-footer">{select("status", "Status", Object.fromEntries(Object.entries(STATUSES).filter(([key]) => ["DRAFT", "READY", form.status].includes(key))))}<Link className="admin-button" to="/teacher/tasks">Anuluj</Link></div>
              </fieldset>
            </form>
            <section className="admin-card editor-card" aria-label="Treści edukacyjne">
              <div className="editor-section-heading"><div><h2>Treści edukacyjne</h2><p>Teoria i szczegółowe wymagania zadania</p></div></div>
              <fieldset disabled={saving || readOnly}>
                <label>Krótka teoria<textarea aria-describedby="task-education-markdown-help" form="task-basics-form" rows={4} value={form.theory} onChange={event => change("theory", event.target.value)} /></label>
                <label>Treść zadania<textarea aria-describedby="task-education-markdown-help" form="task-basics-form" rows={5} placeholder="Dodaj polecenie i szczegółowe wymagania zadania" value={form.instructions} onChange={event => change("instructions", event.target.value)} /></label>
                <TaskMarkdownHelp id="task-education-markdown-help" />
              </fieldset>
            </section>
            <section className="admin-card editor-card" aria-label="Kod startowy">
              <div className="editor-section-heading"><div><h2>Kod startowy</h2><p>Początkowa zawartość edytora ucznia · Python</p></div></div>
              <Suspense fallback={<p role="status">Ładowanie edytora kodu…</p>}>
                <PythonCodeEditor value={form.starter_code} onChange={value => change("starter_code", value)} readOnly={saving || readOnly} />
              </Suspense>
            </section>
            <TaskTests key={taskId || "new"} taskId={taskId} readOnly={saving || readOnly} onDraftChange={setDraftTests} onEditingChange={setEditingTest} onReadinessChange={setTestCount} />
            <TaskHints key={`hints-${taskId || "new"}`} taskId={taskId} readOnly={saving || readOnly} onDraftChange={setDraftHints} onEditingChange={setEditingHint} onPreviewChange={setPreviewHints} />
          </div>
          <aside className="editor-settings-column" aria-label="Ustawienia zadania"><TaskSettingsPlaceholders instructions={form.instructions} testCount={testCount} execution={<section className="admin-card editor-card" aria-label="Ustawienia wykonania">
            <h2>Ustawienia wykonania</h2>
            {environmentError && <Notice variant="error">{environmentError}<button type="button" onClick={() => setAttempt(value => value + 1)}>Spróbuj ponownie</button></Notice>}
            <fieldset disabled={saving || readOnly}>
              <label>Środowisko<select form="task-basics-form" value={form.python_version} onChange={event => change("python_version", event.target.value)}>
                {!environments.includes(form.python_version) && <option value={form.python_version}>Python {form.python_version}</option>}
                {environments.map(version => <option key={version} value={version}>Python {version}</option>)}
              </select></label>
              <label>Limit czasu (s)<input form="task-basics-form" type="number" min="0.01" max="15" step="0.01" value={form.time_limit_seconds} onChange={event => change("time_limit_seconds", event.target.value)} /></label>
              <label>Limit pamięci (MB)<input form="task-basics-form" type="number" min="1" max="512" step="1" value={form.memory_limit_mb} onChange={event => change("memory_limit_mb", event.target.value)} /></label>
            </fieldset>
          </section>} publicationAvailable={Boolean(taskId)} publicationActions={taskId && <>
            <p>{STATUSES[form.status as keyof typeof STATUSES]}</p>
            {publicationLocked && <p>Treść jest tylko do odczytu.{form.status === "PUBLISHED" && " Wycofaj zadanie do edycji przed wprowadzeniem zmian."}</p>}
            {hasUnsavedChanges && !publicationLocked && <Notice variant="warning" live={false}>Zapisz zmiany przed zgłoszeniem do publikacji.</Notice>}
            {!archived && !["PENDING_TEACHER_REVIEW", "PENDING_ADMIN_REVIEW"].includes(form.status) && <button className="admin-button primary" type="button" disabled={saving || hasUnsavedChanges || (form.status !== "PUBLISHED" && !publicationReady) || !["READY", "CHANGES_REQUESTED_BY_TEACHER", "CHANGES_REQUESTED_BY_ADMIN", "PUBLISHED"].includes(form.status)} onClick={changePublication}>
              <EditorIcon name="Send" />{form.status === "PUBLISHED" ? "Wycofaj do edycji" : "Zgłoś do publikacji"}
            </button>}
          </>} publicationHistory={taskId && publicationStarted ? <AuthorPublicationHistory taskId={taskId} revision={attempt} /> : undefined} onArchive={taskId && !archived ? archive : undefined} busy={saving} archiving={archiving} /></aside>
        </div>
        {taskId && assigning && <TaskAssignments key={`assignments-${taskId}`} taskId={taskId} available={!saving && !archived && ["READY", "PUBLISHED"].includes(original?.status ?? "")} onClose={() => setAssigning(false)} />}
        {previewing && <TaskPreviewDialog task={form} hints={previewHints} onClose={() => setPreviewing(false)} />}
      </>}
  </div>;
}
