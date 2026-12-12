import Notice from "../Notice";
import { useEffect, useRef, useState } from "react";
import { useNavigate } from "react-router-dom";
import { copyTask, TasksApiError } from "../../api/tasks";
import { useAuth } from "../../auth/AuthProvider";

export default function CopyTaskButton({ taskId, taskTitle, disabled = false, disabledReason, className = "admin-button" }: {
  taskId: number; taskTitle?: string; disabled?: boolean; disabledReason?: string; className?: string;
}) {
  const navigate = useNavigate();
  const { retrySession } = useAuth();
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");
  const action = useRef<AbortController | null>(null);
  useEffect(() => {
    setPending(false); setError("");
    return () => action.current?.abort();
  }, [taskId]);
  async function copy() {
    if (disabled || action.current && !action.current.signal.aborted) return;
    const controller = new AbortController(); action.current = controller;
    setPending(true); setError("");
    try {
      const task = await copyTask(taskId, controller.signal);
      if (!controller.signal.aborted) navigate(`/teacher/tasks/${task.id}/edit`, { state: { taskCopied: true } });
    } catch (reason) {
      if (!controller.signal.aborted) {
        setError(reason instanceof Error ? reason.message : "Nie udało się utworzyć kopii. Spróbuj ponownie.");
        if (reason instanceof TasksApiError && [401, 403].includes(reason.status)) retrySession();
      }
    } finally {
      if (!controller.signal.aborted) setPending(false);
      controller.abort();
    }
  }
  return <div className="task-copy-action">
    <button type="button" className={className} disabled={disabled || pending}
      aria-label={taskTitle ? `Utwórz kopię: ${taskTitle}` : undefined} title={disabled ? disabledReason : undefined} onClick={copy}>
      {pending ? "Kopiowanie…" : "Utwórz kopię"}
    </button>
    {pending && <Notice variant="saving">Tworzenie kopii zadania…</Notice>}
    {error && <Notice variant="error">{error}</Notice>}
  </div>;
}
