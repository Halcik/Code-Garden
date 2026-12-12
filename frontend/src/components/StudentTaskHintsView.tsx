import Notice from "./Notice";
import type { StudentHint } from "../api/studentHints";

type Props = {
  total: number | null; hints: StudentHint[]; loading?: boolean; revealing?: boolean;
  error?: string; onRetry?: () => void; onReveal?: () => void;
};

export default function StudentTaskHintsView({ total, hints, loading = false, revealing = false,
  error = "", onRetry, onReveal,
}: Props) {
  return <section className="admin-card student-material-card" aria-label="Podpowiedzi" aria-busy={loading || revealing}>
    <div><h2>Podpowiedzi</h2>{total !== null && <p className="student-placeholder-copy" aria-live="polite">Wykorzystane podpowiedzi: {hints.length} z {total}</p>}</div>
    {loading && <p role="status" className="student-placeholder-copy">Ładowanie podpowiedzi…</p>}
    {error && <Notice variant="error">{error}</Notice>}
    {!loading && total === null && onRetry && <button className="admin-button" onClick={onRetry}>Spróbuj ponownie</button>}
    {!loading && total === 0 && <p className="student-placeholder-copy">Do tego zadania nie dodano podpowiedzi.</p>}
    {hints.map(hint => <article className="student-revealed-hint" key={hint.number}><div className="student-hint-heading"><h3>Podpowiedź {hint.number} · {hint.title}</h3><span>Wyświetlona</span></div><p>{hint.content}</p></article>)}
    {!loading && total !== null && total > 0 && <>
      {hints.length < total ? <button className="admin-button student-hint-button" disabled={revealing} onClick={onReveal}><span className="student-detail-icon" data-icon="lightbulb" aria-hidden="true" />{revealing ? "Pobieranie podpowiedzi…" : error ? "Spróbuj ponownie" : hints.length ? "Pokaż kolejną podpowiedź" : "Pokaż podpowiedź"}</button>
        : <p className="student-placeholder-copy">Wszystkie podpowiedzi zostały wyświetlone.</p>}
    </>}
  </section>;
}
