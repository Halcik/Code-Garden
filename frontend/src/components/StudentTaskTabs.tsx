import { Link, NavLink } from "react-router-dom";

const progressLabels = { NOT_STARTED: "Nierozpoczęte", IN_PROGRESS: "W toku", COMPLETED: "Ukończone" };
type Props = {
  progress?: string; overdue?: string; loading?: boolean; total?: number;
  counts?: Partial<Record<keyof typeof progressLabels, number>>;
  overdueCount?: number | null;
  onSelect?: (progress: string, overdue: string) => void;
};

export default function StudentTaskTabs({ progress = "", overdue = "", loading = false, total, counts, overdueCount = 0, onSelect }: Props) {
  const choices = [
    { label: "Wszystkie", progress: "", overdue: "", count: total, showCount: true },
    ...Object.entries(progressLabels).map(([status, label]) => ({ label, progress: status, overdue: "", count: counts?.[status as keyof typeof progressLabels], showCount: loading || (counts?.[status as keyof typeof progressLabels] ?? 0) > 0 })),
    { label: "Po terminie", progress: "", overdue: "true", count: overdueCount ?? undefined, showCount: overdueCount === null || overdueCount > 0 },
  ];
  return <div className="admin-card student-view-tabs student-task-tabs" role="group" aria-label="Widok zadań">
    {choices.map(choice => onSelect
      ? <button key={choice.label} type="button" aria-pressed={progress === choice.progress && overdue === choice.overdue} onClick={() => onSelect(choice.progress, choice.overdue)}>
        {choice.label}{choice.showCount && <> <span className="student-view-count">{loading || choice.label === "Po terminie" && overdueCount === null ? "…" : choice.count ?? "—"}</span></>}
      </button>
      : <Link key={choice.label} to={choice.overdue ? "/student/tasks?overdue=true" : choice.progress ? `/student/tasks?progress=${choice.progress}` : "/student/tasks"}>{choice.label}</Link>)}
    <NavLink to="/student/tasks/history">Historia rozwiązań</NavLink>
  </div>;
}
