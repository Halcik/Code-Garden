import Notice from "../Notice";
import { useEffect, useRef, useState } from "react";
import type { FormEvent } from "react";
import { DndContext, closestCenter } from "@dnd-kit/core";
import type { DragEndEvent } from "@dnd-kit/core";
import { SortableContext, verticalListSortingStrategy } from "@dnd-kit/sortable";
import { useListSensors, useSortableRow, reorderList } from "./sortableList";
import { hintRequest } from "../../api/taskHints";
import type { TaskHint, HintInput } from "../../api/taskHints";
import { TasksApiError } from "../../api/tasks";
import { useAuth } from "../../auth/AuthProvider";
import EditorIcon from "./EditorIcon";
import { useDraftItems } from "./useDraftItems";
function HintRow({ hint, disabled, edit, remove }: { hint: TaskHint; disabled: boolean; edit: () => void; remove: () => void }) {
  const { attributes, listeners, setNodeRef, setActivatorNodeRef, style } = useSortableRow(hint.id, disabled);
  return <div ref={setNodeRef} style={style} className="editor-hint-row">
    <button ref={setActivatorNodeRef} type="button" disabled={disabled} className="admin-text-button test-grip" aria-label={`Przenieś podpowiedź ${hint.title}`} {...attributes} {...listeners}><EditorIcon name="GripVertical" /></button>
    <div className="editor-row-copy"><strong>Podpowiedź {hint.position} · {hint.title}</strong><p>{hint.content}</p></div>
    <button type="button" className="admin-text-button" disabled={disabled} onClick={edit}>Edytuj</button><button type="button" className="admin-text-button" disabled={disabled} onClick={remove}>Usuń</button>
  </div>;
}
function HintForm({ initial, value, onChange, busy, save, close }: { initial: TaskHint | null; value: HintInput; onChange: (value: HintInput) => void; busy: boolean; save: (data: HintInput) => void; close: () => void }) {
  const { title, content } = value;
  const [error, setError] = useState("");
  const first = useRef<HTMLInputElement>(null);
  useEffect(() => { first.current?.focus(); }, []);
  function submit(event: FormEvent) {
    event.preventDefault();
    if (!title.trim() || !content.trim()) { setError("Podaj tytuł i treść podpowiedzi."); return; }
    save({ title: title.trim(), content: content.trim() });
  }
  return <form onSubmit={submit} className="test-case-form" aria-label={initial ? "Edycja podpowiedzi" : "Nowa podpowiedź"}>
    <h3>{initial ? "Edytuj podpowiedź" : "Nowa podpowiedź"}</h3>
    {error && <Notice variant="error">{error}</Notice>}
    <fieldset disabled={busy}>
      <label>Tytuł<input ref={first} maxLength={200} required value={title} onChange={e => onChange({ ...value, title: e.target.value })} /></label>
      <label>Treść podpowiedzi<textarea rows={4} required value={content} onChange={e => onChange({ ...value, content: e.target.value })} /></label>
      <div className="test-form-actions"><button className="admin-button primary" type="submit">{busy ? "Zapisywanie…" : "Zapisz podpowiedź"}</button><button className="admin-button" type="button" onClick={close}>Anuluj</button></div>
    </fieldset>
  </form>;
}
export type HintPreviewState = { items: HintInput[]; loading: boolean; failed: boolean };

export default function TaskHints({ taskId, readOnly, onDraftChange, onEditingChange, onPreviewChange }: { taskId?: string; readOnly: boolean; onDraftChange?: (items: HintInput[]) => void; onEditingChange?: (editing: boolean) => void; onPreviewChange?: (state: HintPreviewState) => void }) {
  const { retrySession } = useAuth();
  const [hints, setHints] = useState<TaskHint[]>([]);
  const [loading, setLoading] = useState(Boolean(taskId));
  const [failed, setFailed] = useState(false);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [editing, setEditing] = useState<TaskHint | null | undefined>();
  const [hintDraft, setHintDraft] = useState<HintInput>({ title: "", content: "" });
  const [attempt, setAttempt] = useState(0);
  const lock = useRef(false);
  const generation = useRef(0);
  const sensors = useListSensors();
  useEffect(() => {
    const items = hints.map(({ id, title, content }) =>
      !readOnly && editing?.id === id ? { ...hintDraft } : { title, content });
    if (!readOnly && editing === null) items.push({ ...hintDraft });
    onPreviewChange?.({ items, loading: loading || busy, failed });
  }, [hints, editing, hintDraft, readOnly, loading, busy, failed, onPreviewChange]);
  function editHint(hint: TaskHint | null) {
    setHintDraft({ title: hint?.title ?? "", content: hint?.content ?? "" });
    setEditing(hint);
  }
  function changeDraft(items: TaskHint[]) {
    setHints(items);
    onDraftChange?.(items.map(({ title, content }) => ({ title, content })));
  }
  const draft = useDraftItems(hints, changeDraft);
  useEffect(() => { onEditingChange?.(editing !== undefined); }, [editing, onEditingChange]);
  function report(reason: unknown) {
    if (reason instanceof TasksApiError && [401, 403].includes(reason.status)) retrySession();
    setError(reason instanceof Error ? reason.message : "Sprawdź połączenie i spróbuj ponownie.");
  }
  useEffect(() => {
    const controller = new AbortController(); generation.current++;
    setHints([]); setEditing(undefined); setError(""); setFailed(false);
    if (!taskId) { setLoading(false); return; }
    setLoading(true);
    hintRequest<TaskHint[]>(taskId, "", "GET", undefined, controller.signal).then(items => { if (!controller.signal.aborted) setHints(items); })
      .catch(reason => { if (!controller.signal.aborted) { report(reason); setFailed(true); } })
      .finally(() => { if (!controller.signal.aborted) setLoading(false); });
    return () => { controller.abort(); generation.current++; };
  }, [taskId, attempt]);
  useEffect(() => { if (readOnly) setEditing(undefined); }, [readOnly]);
  async function mutate(operation: () => Promise<unknown>) {
    if (!taskId || readOnly || loading || failed || lock.current) return;
    lock.current = true; setBusy(true); setError("");
    const current = generation.current;
    try {
      await operation();
      if (current === generation.current) setEditing(undefined);
      const items = await hintRequest<TaskHint[]>(taskId);
      if (current === generation.current) { setHints(items); setEditing(undefined); }
    } catch (reason) {
      if (current === generation.current) {
        report(reason);
        try {
          const items = await hintRequest<TaskHint[]>(taskId);
          if (current === generation.current) setHints(items);
        } catch { if (current === generation.current) setFailed(true); }
      }
    } finally { lock.current = false; setBusy(false); }
  }
  function drop(event: DragEndEvent) {
    if (!event.over || event.active.id === event.over.id || lock.current || busy || readOnly || loading || failed || editing !== undefined) return;
    const reordered = reorderList(hints, event);
    if (!reordered) return;
    if (!taskId) { changeDraft(reordered); return; }
    setHints(reordered);
    void mutate(() => hintRequest(taskId, "/reorder", "PATCH", { hint_ids: reordered.map(t => t.id) }));
  }
  const disabled = readOnly || busy || loading || failed;
  return <section className="admin-card editor-card" aria-label="Podpowiedzi" aria-busy={busy || loading}>
    <div className="editor-section-heading"><div><h2>Podpowiedzi</h2><p>Ułóż podpowiedzi od ogólnego kierunku do niemal gotowego rozwiązania</p></div><button type="button" className="admin-button" disabled={disabled || editing !== undefined} onClick={() => editHint(null)}><EditorIcon name="Plus" />Dodaj podpowiedź</button></div>
    {!taskId && <p>Wpisy zostaną zapisane razem z zadaniem.</p>}
    {loading && <p role="status">Ładowanie podpowiedzi…</p>}
    {busy && <Notice variant="saving">Zapisywanie zmian w podpowiedziach…</Notice>}
    {error && <Notice variant="error">{error}</Notice>}
    {failed && <button type="button" className="admin-button" onClick={() => setAttempt(n => n + 1)}>Odśwież podpowiedzi</button>}
    {editing !== undefined && !readOnly && <HintForm key={editing?.id ?? "new"} initial={editing} value={hintDraft} onChange={setHintDraft} busy={busy || loading || failed} close={() => setEditing(undefined)} save={data => { if (!taskId) { draft.save(data, editing); setEditing(undefined); } else void mutate(() => hintRequest(taskId, editing ? `/${editing.id}` : "", editing ? "PATCH" : "POST", data)); }} />}
    <div className="editor-note"><strong>Wskazówki dotyczące podpowiedzi</strong><p>Używaj podpowiedzi kierunkowych do ogólnego podejścia, podpowiedzi ze schematem do kluczowej logiki oraz szczegółowych podpowiedzi do kroków implementacji.</p></div>
    {!loading && !failed && !hints.length && <p>Brak podpowiedzi. Dodaj pierwszą podpowiedź.</p>}
    <DndContext sensors={sensors} collisionDetection={closestCenter} onDragEnd={drop}><SortableContext items={hints.map(t => t.id)} strategy={verticalListSortingStrategy}><div className="editor-example-list">{hints.map(hint => <HintRow key={hint.id} hint={hint} disabled={disabled || editing !== undefined} edit={() => editHint(hint)} remove={() => { if (window.confirm(`Usunąć podpowiedź „${hint.title}”?`)) { if (!taskId) draft.remove(hint.id); else void mutate(() => hintRequest(taskId, `/${hint.id}`, "DELETE")); } }} />)}</div></SortableContext></DndContext>
  </section>;
}
