import Notice from "./Notice";
import { lazy, Suspense } from "react";
import type { ReactNode } from "react";
import { Link } from "react-router-dom";
import type { StudentTaskDetail, RunResult, CheckResult } from "../api/studentTasks";
import type { SubmissionSummary, SubmissionFeedback } from "../api/solutions";
import TaskBadges from "./TaskBadges";
import TaskMaterials from "./TaskMaterials";
import ExecutionResult, { ExecutionSummary } from "./ExecutionResult";
import SolutionCheckResult, { SolutionCheckSummary } from "./SolutionCheckResult";
import StudentSubmissionReview, { StudentSubmissionStatus } from "./StudentSubmissionReview";
import "../styles/student-task.css";

const PythonCodeEditor = lazy(() => import("./PythonCodeEditor"));
export type TaskViewTask = Pick<StudentTaskDetail, "title" | "topic" | "description" | "instructions" | "theory" | "estimated_time_minutes"> & Partial<Pick<StudentTaskDetail, "difficulty" | "task_type">>;

type Props = {
  task: TaskViewTask; studentCode: string; setStudentCode: (code: string) => void;
  hints: ReactNode; children?: ReactNode; preview?: boolean; ready?: boolean; draftStatus?: string;
  codeLabel?: string; stdin?: string; onStdinChange?: (value: string) => void;
  onSave?: () => void; onSubmit?: () => void; onRun?: () => void; onCheck?: () => void;
  running?: boolean; checking?: boolean; submitting?: boolean;
  result?: RunResult | null; runError?: string; checkResult?: CheckResult | null;
  checkError?: string; checkIsStale?: boolean;
  latest?: SubmissionSummary | null; feedback?: SubmissionFeedback | null;
};

// Presentation only: live student work and teacher previews share every panel.
export default function StudentTaskView({ task, studentCode, setStudentCode, hints, children,
  preview = false, ready = true, draftStatus = "", codeLabel = "Twój kod Python", stdin = "", onStdinChange,
  onSave, onSubmit, onRun, onCheck, running = false, checking = false, submitting = false,
  result = null, runError = "", checkResult = null, checkError = "", checkIsStale = false,
  latest = null, feedback = null,
}: Props) {
  return <div className="student-task-detail" data-run-status={result?.status}>
    <header className="student-task-header">
      <div className="student-task-identity">
        <nav className="student-task-breadcrumb" aria-label="Ścieżka zadania">{preview ? <span className="student-catalog-label">Zadania</span> : <Link to="/student/tasks">Zadania</Link>}<span>/ {task.topic}</span></nav>
        <h1>{task.title}</h1><TaskBadges task={task} />
        <p className="student-task-time">{task.estimated_time_minutes == null ? "Czas nieokreślony" : `Szacowany czas: ~${task.estimated_time_minutes} min`}</p>
      </div>
      <div className="student-task-actions"><button className="admin-button" disabled={!ready || preview} onClick={onSave}><span className="student-detail-icon" data-icon="save" aria-hidden="true" />Zapisz wersję roboczą</button><button className="admin-button primary" disabled={!ready || submitting || checking || preview} onClick={onSubmit}><span className="student-detail-icon" data-icon="send" aria-hidden="true" />{submitting ? "Wysyłanie…" : "Wyślij rozwiązanie"}</button></div>
    </header>
    {children}
    <div className="student-task-workspace">
      <div className="student-task-materials">
        <TaskMaterials description={task.description} instructions={task.instructions} theory={task.theory} />
        {hints}
        <StudentSubmissionReview latest={latest} feedback={feedback} />
      </div>
      <section className="student-coding-area" aria-label="Kod ucznia">
        <div className="student-code-panel">
          <div className="student-code-toolbar"><div><span className="student-detail-icon" data-icon="file" aria-hidden="true" /><span>solution.py</span><span className="student-code-language">Python</span></div><span>Twój kod</span></div>
          {ready ? <Suspense fallback={<p className="admin-state" role="status">Ładowanie edytora kodu…</p>}><PythonCodeEditor value={studentCode} onChange={setStudentCode} readOnly={!ready || preview} height={360} ariaLabel={codeLabel} /></Suspense> : <Notice variant={draftStatus.startsWith("Nie udało się") ? "error" : "info"}>{draftStatus}</Notice>}
        </div>
        {ready && !preview && <Notice variant={draftStatus.startsWith("Nie udało się") ? "error" : draftStatus.startsWith("Zapisywanie") ? "saving" : draftStatus === "Niezapisane zmiany" ? "warning" : "success"}>{draftStatus}</Notice>}
        <div className="student-run-controls">
          <section className="admin-card student-input-card" aria-label="Dane wejściowe"><label htmlFor="student-stdin">Dane wejściowe</label><textarea id="student-stdin" value={stdin} readOnly={preview} onChange={event => onStdinChange?.(event.target.value)} placeholder="Tutaj podasz dane wejściowe programu" /></section>
          <div className="student-execution-actions">
            <button className="admin-button primary" disabled={running || !ready || preview} onClick={onRun}><span className="student-detail-icon" data-icon="play" aria-hidden="true" />{running ? "Uruchamianie…" : "Uruchom kod"}</button>
            <button className="admin-button primary" disabled={checking || submitting || !ready || preview} onClick={onCheck}>{checking ? "Sprawdzanie…" : "Sprawdź rozwiązanie"}</button>
          </div>
        </div>
        {runError && <Notice variant="error">{runError}</Notice>}
        <section className="student-output-panel" aria-labelledby="student-output-title" aria-busy={running}>
          <header className="student-output-header"><h2 id="student-output-title" aria-label="Wynik uruchomienia">Wynik</h2>{result && <ExecutionSummary result={result} />}</header>
          <div className="student-output-content" aria-live="polite">
            {result ? <ExecutionResult result={result} /> : running ? <Notice variant="saving">Oczekiwanie na wynik…</Notice> : <p className="student-placeholder-copy">{runError ? "Możesz ponownie uruchomić kod." : "Uruchom kod, aby zobaczyć wynik programu."}</p>}
          </div>
        </section>
        <section className="admin-card student-material-card solution-check-card" aria-labelledby="student-tests-title" aria-busy={checking}>
          <header className="solution-check-header">
            <div><h2 id="student-tests-title">Testy automatyczne</h2><p>{checking ? "Trwa sprawdzanie rozwiązania" : checkResult ? "Wynik ostatniego sprawdzenia" : "Sprawdź kod na testach zadania"}</p></div>
            {checkResult && <SolutionCheckSummary result={checkResult} />}
          </header>
          {checkResult && checkIsStale && <Notice variant="warning">Kod został zmieniony od ostatniego sprawdzenia.</Notice>}
          {checkError && <Notice variant="error">{checkError}</Notice>}
          <div aria-live="polite">{checking ? <Notice variant="saving">Oczekiwanie na wyniki testów…</Notice> : checkResult ? <SolutionCheckResult result={checkResult} /> : <p className="student-placeholder-copy">Sprawdź rozwiązanie, aby zobaczyć wyniki testów.</p>}</div>
          {!latest && <footer className="solution-check-footer">
            <p>{checkResult?.total ? "Kliknij publiczny test, aby zobaczyć szczegóły." : "Testy zadania działają niezależnie od Twoich danych stdin."}</p>
          </footer>}
          <StudentSubmissionStatus latest={latest} />
        </section>
      </section>
    </div>
  </div>;
}
