import { DIFFICULTIES, TASK_TYPES } from "../api/tasks";
import type { StudentTask } from "../api/studentTasks";

export default function TaskBadges({ task }: { task: Pick<StudentTask, "topic"> & Partial<Pick<StudentTask, "difficulty" | "task_type">> }) {
  return <div className="student-chips">{task.topic && <span aria-label={`Kategoria zadania: ${task.topic}`} title="Kategoria zadania">{task.topic}</span>}{task.difficulty && <span>{DIFFICULTIES[task.difficulty]}</span>}{task.task_type && <span>{TASK_TYPES[task.task_type]}</span>}</div>;
}
