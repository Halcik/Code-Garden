import type { Task } from "../../api/tasks";

export type TaskOriginData = Pick<Task, "source_task_id" | "source_author_id" | "source_author_login">;

export default function TaskOrigin({ task }: { task: TaskOriginData }) {
  if (!task.source_task_id) return null;
  return <p className="muted">Adaptacja zadania #{task.source_task_id}. Pierwotny autor: {task.source_author_login || `nauczyciel #${task.source_author_id}`}.</p>;
}
