import Notice from "../Notice";
import { useEffect, useRef, useState } from "react";
import { DndContext, closestCenter } from "@dnd-kit/core";
import type { DragEndEvent } from "@dnd-kit/core";
import { SortableContext, verticalListSortingStrategy } from "@dnd-kit/sortable";
import { useListSensors, useSortableRow, reorderList } from "./sortableList";
import { structuralSummary, testRequest } from "../../api/taskTests";
import type { TaskTest, TestInput, TestType } from "../../api/taskTests";
import { TasksApiError } from "../../api/tasks";
import { useAuth } from "../../auth/AuthProvider";
import EditorIcon from "./EditorIcon";
import { useDraftItems } from "./useDraftItems";
import TestForm from "./TaskTestForm";
export const types: Record<TestType, string> = { INPUT_OUTPUT: "Input / Output", OUTPUT_CONTAINS: "Output zawiera", OUTPUT_REGEX: "Output pasuje do regex", OUTPUT_NUMBER: "Output liczbowy", FUNCTION: "Test funkcji", STRUCTURAL: "Test strukturalny", OBJECT: "Test obiektu" };
function summary(test: TaskTest) {
  const c = test.config;
  if (test.test_type === "INPUT_OUTPUT") return `stdin: ${c.input_data || "(puste)"} → stdout: ${c.expected_output}`;
  if (test.test_type === "OUTPUT_CONTAINS") return `stdin: ${c.input_data || "(puste)"} → stdout zawiera: ${c.expected_output}`;
  if (test.test_type === "FUNCTION") return `${c.function_name}(${JSON.stringify(c.arguments)}${c.keyword_arguments ? `, ${JSON.stringify(c.keyword_arguments)}` : ""}) → ${c.expected_exception ? `wyjątek ${c.expected_exception}` : "expected_result" in c ? JSON.stringify(c.expected_result) : "stan argumentów po wywołaniu"}`;
  if (test.test_type === "OBJECT") return `${c.class_name} · ${Array.isArray(c.steps) ? c.steps.length : 0} kroków`;
  if (test.test_type === "OUTPUT_REGEX" || test.test_type === "OUTPUT_NUMBER") return `stdin: ${c.input_data || "(puste)"} → ${types[test.test_type]}: ${c.expected_output}`;
  return structuralSummary(c);
}
function TestRow({ test, disabled, edit, remove, hideActions = false }: { test: TaskTest; disabled: boolean; edit: () => void; remove: () => void; hideActions?: boolean }) {
  const { attributes, listeners, setNodeRef, setActivatorNodeRef, style } = useSortableRow(test.id, disabled);
  return <div ref={setNodeRef} style={style} className="editor-test-row">
    {!hideActions && <button type="button" disabled={disabled} ref={setActivatorNodeRef} className="admin-text-button test-grip" aria-label={`Przenieś test ${test.name}`} {...attributes} {...listeners}><EditorIcon name="GripVertical" /></button>}
    <span className="editor-test-number">{test.position}</span><div className="editor-row-copy"><strong>{test.name}</strong><small>{types[test.test_type]}</small><code>{summary(test)}</code></div>
    <span className={`user-badge ${test.is_hidden ? "task-draft" : "status-active"}`}>{test.is_hidden ? "Ukryty" : "Publiczny"}</span>
    {!hideActions && <><button type="button" className="admin-text-button" disabled={disabled} onClick={edit}>Edytuj</button><button type="button" className="admin-text-button" disabled={disabled} onClick={remove}>Usuń</button></>}
  </div>;
}
export default function TaskTests({ taskId, readOnly, onDraftChange, onEditingChange, onReadinessChange, providedTests, hideActions = false }: { taskId?: string; readOnly: boolean; onDraftChange?: (items: TestInput[]) => void; onEditingChange?: (editing: boolean) => void; onReadinessChange?: (count: number | null) => void; providedTests?: TaskTest[]; hideActions?: boolean }) {
  const { retrySession } = useAuth();
  const [tests, setTests] = useState<TaskTest[]>([]);
  const [loading, setLoading] = useState(Boolean(taskId));
  const [failed, setFailed] = useState(false);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [editing, setEditing] = useState<TaskTest | null | undefined>();
  const [attempt, setAttempt] = useState(0);
  const lock = useRef(false);
  const generation = useRef(0);
  const sensors = useListSensors();
  useEffect(() => {
    onReadinessChange?.(loading || failed || busy ? null : tests.length);
  }, [tests, loading, failed, busy, onReadinessChange]);
  function changeDraft(items: TaskTest[]) {
    setTests(items);
    onDraftChange?.(items.map(({ name, test_type, config, is_hidden }) => ({ name, test_type, config, is_hidden })));
  }
  const draft = useDraftItems(tests, changeDraft);
  useEffect(() => { onEditingChange?.(editing !== undefined); }, [editing, onEditingChange]);
  function report(reason: unknown) {
    if (reason instanceof TasksApiError && [401, 403].includes(reason.status)) retrySession();
    setError(reason instanceof Error ? reason.message : "Sprawdź połączenie i spróbuj ponownie.");
  }
  useEffect(() => {
    const controller = new AbortController(); generation.current++;
    setTests([]); setEditing(undefined); setError(""); setFailed(false);
    if (providedTests !== undefined) { setTests(providedTests); setLoading(false); return; }
    if (!taskId) { setLoading(false); return; }
    setLoading(true);
    testRequest<TaskTest[]>(taskId, "", "GET", undefined, controller.signal).then(items => { if (!controller.signal.aborted) setTests(items); })
      .catch(reason => { if (!controller.signal.aborted) { report(reason); setFailed(true); } })
      .finally(() => { if (!controller.signal.aborted) setLoading(false); });
    return () => { controller.abort(); generation.current++; };
  }, [taskId, attempt, providedTests]);
  useEffect(() => { if (readOnly) setEditing(undefined); }, [readOnly]);
  async function mutate(operation: () => Promise<unknown>) {
    if (!taskId || readOnly || loading || failed || lock.current) return;
    lock.current = true; setBusy(true); setError("");
    const current = generation.current;
    try {
      await operation();
      if (current === generation.current) setEditing(undefined);
      const items = await testRequest<TaskTest[]>(taskId);
      if (current === generation.current) { setTests(items); setEditing(undefined); }
    } catch (reason) {
      if (current === generation.current) {
        report(reason);
        try {
          const items = await testRequest<TaskTest[]>(taskId);
          if (current === generation.current) setTests(items);
        } catch { if (current === generation.current) setFailed(true); }
      }
    } finally { lock.current = false; setBusy(false); }
  }
  function drop(event: DragEndEvent) {
    if (!event.over || event.active.id === event.over.id || lock.current || busy || readOnly || loading || failed || editing !== undefined) return;
    const reordered = reorderList(tests, event);
    if (!reordered) return;
    if (!taskId) { changeDraft(reordered); return; }
    setTests(reordered.map((test, i) => ({ ...test, position: i + 1 })));
    void mutate(() => testRequest(taskId, "/reorder", "PATCH", { test_ids: reordered.map(t => t.id) }));
  }
  const disabled = readOnly || busy || loading || failed;
  return <section className="admin-card editor-card" aria-label="Przypadki testowe" aria-busy={busy || loading}>
    <div className="editor-section-heading"><div><h2>Przypadki testowe</h2><p>{readOnly ? "Definicje przypadków testowych · tylko do odczytu." : "Definiuj dane testów i przeciągaj za uchwyt, aby ustawić kolejność."}</p></div>{!hideActions && <button type="button" className="admin-button" disabled={disabled || editing !== undefined} onClick={() => setEditing(null)}><EditorIcon name="Plus" />Dodaj przypadek testowy</button>}</div>
    {!taskId && providedTests === undefined && <p>Wpisy zostaną zapisane razem z zadaniem.</p>}
    {loading && <p role="status">Ładowanie testów…</p>}
    {busy && <Notice variant="saving">Zapisywanie zmian w testach…</Notice>}
    {error && <Notice variant="error">{error}</Notice>}
    {failed && <button type="button" className="admin-button" onClick={() => setAttempt(n => n + 1)}>Odśwież testy</button>}
    {editing !== undefined && !readOnly && <TestForm key={editing?.id ?? "new"} initial={editing} busy={busy || loading || failed} close={() => setEditing(undefined)} save={data => { if (!taskId) { draft.save(data, editing); setEditing(undefined); } else void mutate(() => testRequest(taskId, editing ? `/${editing.id}` : "", editing ? "PATCH" : "POST", data)); }} />}
    {!loading && !failed && !tests.length && <p>Brak przypadków testowych. Dodaj pierwszy test.</p>}
    <DndContext sensors={sensors} collisionDetection={closestCenter} onDragEnd={drop}><SortableContext items={tests.map(t => t.id)} strategy={verticalListSortingStrategy}><div className="editor-example-list">{tests.map(test => <TestRow key={test.id} test={test} hideActions={hideActions} disabled={disabled || editing !== undefined} edit={() => setEditing(test)} remove={() => { if (window.confirm(`Usunąć test „${test.name}”?`)) { if (!taskId) draft.remove(test.id); else void mutate(() => testRequest(taskId, `/${test.id}`, "DELETE")); } }} />)}</div></SortableContext></DndContext>
  </section>;
}
