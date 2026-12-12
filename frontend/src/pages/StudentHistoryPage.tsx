import { useEffect, useState } from "react";
import { listSubmissionHistory, getSubmissionHistory } from "../api/solutions";
import type { HistoricalSubmission, HistoricalSubmissionDetail } from "../api/solutions";
import { REVIEW_LABELS } from "../api/reviews";
import SolutionCheckResult from "../components/SolutionCheckResult";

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
    <h1>Historia rozwiązań</h1>
    <p>Oddane wersje i oceny pozostają dostępne również po wycofaniu przypisania zadania.</p>
    {error && <div role="alert"><p>{error}</p><button className="admin-button" onClick={() => setAttempt(value => value + 1)}>Spróbuj ponownie</button></div>}
    {!page && !error && <p role="status">Ładowanie historii…</p>}
    {page && <section className="admin-card" aria-label="Oddane rozwiązania">
      {!page.items.length && <p>Brak oddanych rozwiązań.</p>}
      {page.items.map(row => <p key={row.id}><button className="admin-button" aria-pressed={selected === row.id} onClick={() => setSelected(row.id)}>{row.title} — wersja {row.version}</button> {new Date(row.submitted_at).toLocaleString("pl-PL")} — {REVIEW_LABELS[row.review?.status ?? "PENDING"]}</p>)}
      <nav aria-label="Strony historii"><button className="admin-button" disabled={offset === 0} onClick={() => move(Math.max(0, offset - page.limit))}>Poprzednia</button><span> {page.total} wersji </span><button className="admin-button" disabled={offset + page.limit >= page.total} onClick={() => move(offset + page.limit)}>Następna</button></nav>
    </section>}
    {selected !== null && !detail && !error && <p role="status">Ładowanie rozwiązania…</p>}
    {detail && <section className="admin-card" aria-label="Historyczna wersja rozwiązania">
      <h2>Wersja {detail.version}</h2><p>{REVIEW_LABELS[detail.review?.status ?? "PENDING"]}</p>
      {detail.review?.feedback && <p>{detail.review.feedback}</p>}
      <pre aria-label="Oddany kod">{detail.source_code}</pre>
      <SolutionCheckResult result={{ passed: detail.passed_tests, total: detail.total_tests, all_passed: detail.all_passed, results: detail.test_results }} />
      <p>Wykorzystane podpowiedzi: {detail.used_hints.length}</p>
    </section>}
  </>;
}
