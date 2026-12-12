import Notice from "../components/Notice";
import { useEffect, useState } from "react";
import { listSubmissionHistory, getSubmissionHistory } from "../api/solutions";
import type { HistoricalSubmission, HistoricalSubmissionDetail } from "../api/solutions";
import { REVIEW_LABELS } from "../api/reviews";
import SolutionCheckResult from "../components/SolutionCheckResult";
import StudentTasksHeader from "../components/StudentTasksHeader";
import StudentTaskTabs from "../components/StudentTaskTabs";
import "../styles/student-tasks.css";

export default function StudentHistoryPage() {
  const [offset, setOffset] = useState(0);
  const [page, setPage] = useState<{ items: HistoricalSubmission[]; total: number; limit: number } | null>(null);
  const [selected, setSelected] = useState<number | null>(null);
  const [detail, setDetail] = useState<HistoricalSubmissionDetail | null>(null);
  const [error, setError] = useState("");
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    const controller = new AbortController();
    setPage(null); setError("");
    listSubmissionHistory(offset, controller.signal).then(value => {
      if (!controller.signal.aborted) setPage(value);
    }).catch(reason => { if (!controller.signal.aborted) setError(reason.message); });
    return () => controller.abort();
  }, [offset, attempt]);
  useEffect(() => {
    const controller = new AbortController();
    setDetail(null); setError("");
    if (selected !== null) getSubmissionHistory(selected, controller.signal).then(value => {
      if (!controller.signal.aborted) setDetail(value);
    }).catch(reason => { if (!controller.signal.aborted) setError(reason.message); });
    return () => controller.abort();
  }, [selected, attempt]);
  function move(value: number) { setSelected(null); setOffset(value); }
  return <>
    <StudentTasksHeader description="Oddane wersje i oceny pozostają dostępne również po wycofaniu przypisania zadania." />
    <StudentTaskTabs />
    {error && <Notice variant="error"><p>{error}</p><button className="admin-button" onClick={() => setAttempt(value => value + 1)}>Spróbuj ponownie</button></Notice>}
    {!page && !error && <p role="status">Ładowanie historii…</p>}
    {page && <section className="admin-card student-history" aria-label="Oddane rozwiązania">
      <header className="student-history-heading"><div><h2>Historia rozwiązań</h2><p>Oddane wersje Twoich zadań i oceny nauczycieli</p></div><span className="student-history-total">Liczba wersji: {page.total}</span></header>
      {!page.items.length ? <div className="admin-state"><p>Brak oddanych rozwiązań.</p></div> : <div className="users-table-scroll" tabIndex={0} role="region" aria-label="Tabela historii rozwiązań"><table className="users-table student-history-table">
        <thead><tr>{["Zadanie", "Wersja", "Data oddania", "Testy", "Ocena", "Szczegóły"].map(label => <th key={label} scope="col">{label}</th>)}</tr></thead>
        <tbody>{page.items.map(row => <tr key={row.id} className={selected === row.id ? "selected" : undefined}>
          <td><strong>{row.title}</strong></td><td><span className="student-history-version">#{row.version}</span></td>
          <td><time dateTime={row.submitted_at}>{new Date(row.submitted_at).toLocaleString("pl-PL", { dateStyle: "short", timeStyle: "short" })}</time></td>
          <td><span className={`student-history-tests ${row.all_passed ? "is-passed" : ""}`}>{row.passed_tests}/{row.total_tests}</span><span className="student-history-test-label">zaliczonych</span></td>
          <td><span className="student-progress-badge" data-review={row.review?.status ?? "PENDING"}>{REVIEW_LABELS[row.review?.status ?? "PENDING"]}</span></td>
          <td><button className="admin-button" aria-label={`${row.title} — wersja ${row.version}`} aria-pressed={selected === row.id} onClick={() => setSelected(row.id)}>Zobacz</button></td>
        </tr>)}</tbody>
      </table></div>}
      <nav className="admin-pagination" aria-label="Strony historii"><button className="admin-button" disabled={offset === 0} onClick={() => move(Math.max(0, offset - page.limit))}>Poprzednia</button><span>{page.total ? `${offset + 1}–${Math.min(offset + page.items.length, page.total)} z ${page.total}` : "0 wersji"}</span><button className="admin-button" disabled={offset + page.limit >= page.total} onClick={() => move(offset + page.limit)}>Następna</button></nav>
    </section>}
    {selected !== null && !detail && !error && <p role="status">Ładowanie rozwiązania…</p>}
    {detail && <section className="admin-card student-history-detail" aria-label="Historyczna wersja rozwiązania">
      <h2>Wersja {detail.version}</h2><p>{REVIEW_LABELS[detail.review?.status ?? "PENDING"]}</p>
      {detail.review?.feedback && <p>{detail.review.feedback}</p>}
      <pre aria-label="Oddany kod">{detail.source_code}</pre>
      <SolutionCheckResult result={{ passed: detail.passed_tests, total: detail.total_tests, all_passed: detail.all_passed, results: detail.test_results }} />
      <p>Wykorzystane podpowiedzi: {detail.used_hints.length}</p>
    </section>}
  </>;
}
