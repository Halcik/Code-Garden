import Notice from "../components/Notice";
import { useEffect, useRef, useState } from "react";
import { Link, useParams } from "react-router-dom";
import { checkStudentSolution, getStudentTask, runStudentCode } from "../api/studentTasks";
import type { CheckResult, RunResult, StudentTaskDetail } from "../api/studentTasks";
import { TasksApiError } from "../api/tasks";
import { useAuth } from "../auth/AuthProvider";
import StudentTaskView from "../components/StudentTaskView";
import StudentTaskHints from "../components/StudentTaskHints";
import { useSolutionDraft } from "../components/useSolutionDraft";
import { submitSolution } from "../api/solutions";
import type { SubmissionSummary, SubmissionFeedback } from "../api/solutions";
import SubmitConfirmation from "../components/SubmitConfirmation";

function TaskWorkspace({ task }: { task: StudentTaskDetail }) {
  // The task owns the starter; only this mounted workspace owns the student's edits.
  const work = useSolutionDraft(task.id);
  const studentCode = work.code;
  const setStudentCode = work.edit;
  const [checkedCode, setCheckedCode] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const submitPending = useRef(false);
  const [confirming, setConfirming] = useState(false);
  const [submitMessage, setSubmitMessage] = useState("");
  const [submitError, setSubmitError] = useState("");
  const [latest, setLatest] = useState<SubmissionSummary | null>(null);
  const [feedback, setFeedback] = useState<SubmissionFeedback | null>(null);
  const [stdin, setStdin] = useState("");
  const [running, setRunning] = useState(false);
  const runPending = useRef(false);
  const [runError, setRunError] = useState("");
  const [result, setResult] = useState<RunResult | null>(null);
  const { retrySession } = useAuth();
  const [checking, setChecking] = useState(false);
  const checkPending = useRef(false);
  const [checkError, setCheckError] = useState("");
  const [checkResult, setCheckResult] = useState<CheckResult | null>(null);
  const hydrated = useRef(false);
  useEffect(() => {
    if (work.draft && !hydrated.current) {
      hydrated.current = true;
      setCheckResult(work.draft.last_check);
      setCheckedCode(work.draft.check_is_current ? work.draft.source_code : null);
    }
    if (work.draft) {
      const incoming = work.draft.latest_submission;
      setLatest(previous => incoming && (!previous || incoming.version >= previous.version) ? incoming : previous);
      setFeedback(work.draft.latest_feedback ?? null);
    }
  }, [work.draft]);
  async function submit() {
    if (submitPending.current) return;
    submitPending.current = true; setSubmitting(true); setConfirming(false);
    setSubmitError(""); setSubmitMessage("");
    try {
      const revision = await work.flush();
      const value = await submitSolution(task.id, revision);
      setLatest(value.submission); setCheckResult(value.draft.last_check);
      setFeedback(value.draft.latest_feedback ?? null);
      setCheckedCode(value.draft.check_is_current ? value.draft.source_code : null);
      setSubmitMessage(`Rozwiązanie zostało wysłane jako wersja ${value.submission.version}. ${value.submission.passed_tests}/${value.submission.total_tests} testów zaliczonych.`);
    } catch (reason) {
      setSubmitError(reason instanceof Error ? reason.message : "Nie udało się wysłać rozwiązania. Spróbuj ponownie.");
    } finally { submitPending.current = false; setSubmitting(false); }
  }
  async function check() {
    if (checkPending.current) return;
    checkPending.current = true;
    setChecking(true); setCheckError(""); setCheckResult(null);
    try {
      const revision = await work.flush();
      setCheckResult(await checkStudentSolution(task.id, studentCode, revision)); setCheckedCode(studentCode);
    }
    catch (reason) {
      setCheckError(reason instanceof TasksApiError ? reason.message : "Nie udało się połączyć z usługą sprawdzania. Spróbuj ponownie.");
      if (reason instanceof TasksApiError && [401, 403].includes(reason.status)) retrySession();
    } finally { checkPending.current = false; setChecking(false); }
  }
  async function run() {
    if (runPending.current) return;
    runPending.current = true;
    setRunning(true); setRunError(""); setResult(null);
    try { setResult(await runStudentCode(task.id, studentCode, stdin)); }
    catch (reason) {
      setRunError(reason instanceof TasksApiError ? reason.message : "Nie udało się połączyć z usługą uruchamiania kodu. Spróbuj ponownie.");
      if (reason instanceof TasksApiError && [401, 403].includes(reason.status)) retrySession();
    } finally { runPending.current = false; setRunning(false); }
  }
  return <StudentTaskView task={task} studentCode={studentCode} setStudentCode={setStudentCode}
    ready={Boolean(work.draft)} draftStatus={work.status} hints={<StudentTaskHints taskId={task.id} />}
    onSave={() => { void work.flush().catch(() => {}); }} onSubmit={() => setConfirming(true)}
    onRun={run} onCheck={check} stdin={stdin} onStdinChange={setStdin}
    running={running} checking={checking} submitting={submitting} result={result} runError={runError}
    checkResult={checkResult} checkError={checkError} checkIsStale={checkedCode !== studentCode}
    latest={latest} feedback={feedback}>
    {!work.draft && <button className="admin-button" onClick={work.retry}>Ponów wczytanie wersji roboczej</button>}
    {confirming && <SubmitConfirmation confirm={() => { void submit(); }} cancel={() => setConfirming(false)} />}
    {submitting && <Notice variant="saving">Wysyłanie rozwiązania…</Notice>}
    {submitMessage && <Notice variant="success">{submitMessage}</Notice>}
    {submitError && <Notice variant="error">{submitError}</Notice>}
    {latest && <Notice variant="info" live={false}>Ostatnio wysłano: wersja {latest.version} — {latest.passed_tests}/{latest.total_tests} testów — <time dateTime={latest.submitted_at}>{new Date(latest.submitted_at).toLocaleString("pl-PL")}</time></Notice>}
  </StudentTaskView>;
}

function StudentTaskContent({ taskId }: { taskId: string }) {
  const { retrySession } = useAuth();
  const [task, setTask] = useState<StudentTaskDetail | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [notFound, setNotFound] = useState(false);
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    const controller = new AbortController();
    setLoading(true); setError(""); setNotFound(false);
    getStudentTask(taskId, controller.signal).then(result => {
      if (!controller.signal.aborted) setTask(result);
    }).catch(reason => {
      if (controller.signal.aborted) return;
      setError(reason instanceof Error ? reason.message : "Nie można pobrać zadania. Sprawdź połączenie i spróbuj ponownie.");
      if (reason instanceof TasksApiError) {
        setNotFound(reason.status === 404);
        if ([401, 403].includes(reason.status)) retrySession();
      }
    }).finally(() => { if (!controller.signal.aborted) setLoading(false); });
    return () => controller.abort();
  }, [taskId, attempt, retrySession]);
  if (loading) return <div className="admin-card admin-state" role="status">Ładowanie zadania…</div>;
  if (error) return <Notice variant="error"><h1>{notFound ? "Zadanie niedostępne" : "Nie udało się wczytać zadania"}</h1><p className="error-message">{error}</p><div className="student-task-actions">{!notFound && <button className="admin-button" onClick={() => setAttempt(value => value + 1)}>Spróbuj ponownie</button>}<Link className="admin-button" to="/student/tasks">Wróć do katalogu zadań</Link></div></Notice>;
  return task && <TaskWorkspace key={task.id} task={task} />;
}

export default function StudentTaskPage() {
  const { taskId } = useParams();
  return taskId ? <StudentTaskContent key={taskId} taskId={taskId} /> : null;
}
