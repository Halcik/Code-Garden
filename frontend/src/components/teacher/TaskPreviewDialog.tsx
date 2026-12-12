import { useState } from "react";
import { DIFFICULTIES, TASK_TYPES } from "../../api/tasks";
import StudentTaskView from "../StudentTaskView";
import StudentTaskHintsView from "../StudentTaskHintsView";
import GroupDialog from "./GroupDialog";
import type { HintPreviewState } from "./TaskHints";
import "../../styles/teacher-groups.css";
import "../../styles/student-tasks.css";
import "../../styles/task-preview.css";

type PreviewTask = {
  title: string; topic: string; description: string; instructions: string; theory: string;
  starter_code: string; difficulty: string; task_type: string; estimated_time_minutes: string;
};

function enumKey<T extends Record<string, string>>(values: T, key: string): keyof T | undefined {
  return Object.hasOwn(values, key) ? key as keyof T : undefined;
}

export default function TaskPreviewDialog({ task, hints, onClose }: {
  task: PreviewTask; hints: HintPreviewState; onClose: () => void;
}) {
  const [revealedCount, setRevealedCount] = useState(0);
  const minutes = Number(task.estimated_time_minutes);
  const visibleHints = hints.items.slice(0, revealedCount).map((hint, index) => ({ ...hint, number: index + 1 }));
  return <GroupDialog className="task-preview-dialog student-layout" labelledBy="task-preview-title" describedBy="task-preview-note" onCancel={onClose}>
    <header className="task-preview-toolbar"><div>
      <h2 id="task-preview-title">Podgląd zadania</h2>
      <p id="task-preview-note">Widok ucznia z niezapisanymi zmianami. Zapis, uruchamianie, sprawdzanie i wysyłanie są wyłączone w podglądzie.</p>
    </div><button type="button" className="admin-button" onClick={onClose}>Zamknij podgląd</button></header>
    <StudentTaskView preview task={{ ...task, title: task.title.trim() || "Zadanie bez tytułu",
      difficulty: enumKey(DIFFICULTIES, task.difficulty), task_type: enumKey(TASK_TYPES, task.task_type),
      estimated_time_minutes: Number.isInteger(minutes) && minutes > 0 ? minutes : null,
    }} studentCode={task.starter_code} setStudentCode={() => {}} codeLabel="Kod startowy w podglądzie"
      hints={<StudentTaskHintsView total={hints.loading || hints.failed ? null : hints.items.length}
        hints={visibleHints} loading={hints.loading}
        error={hints.failed ? "Nie udało się wczytać podpowiedzi. Wróć do edycji i odśwież ich listę." : ""}
        onReveal={() => setRevealedCount(count => count + 1)} />} />
  </GroupDialog>;
}
