import TaskMarkdown from "./TaskMarkdown";

export default function TaskMaterials({ description, instructions, theory, idPrefix = "student" }: {
  description: string; instructions?: string | null; theory?: string | null; idPrefix?: string;
}) {
  return <>
    <section className="admin-card student-material-card" id={`${idPrefix}-task-instructions`} aria-labelledby={`${idPrefix}-instructions-title`}>
      <h2 id={`${idPrefix}-instructions-title`}>Treść zadania</h2>
      {description.trim() && <TaskMarkdown>{description}</TaskMarkdown>}
      {instructions?.trim() ? <TaskMarkdown>{instructions}</TaskMarkdown> : !description.trim() && <p className="student-task-text">Brak opisu zadania.</p>}
    </section>
    <section className="admin-card student-material-card" id={`${idPrefix}-task-theory`} aria-labelledby={`${idPrefix}-theory-title`}>
      <h2 id={`${idPrefix}-theory-title`}>Krótka teoria</h2>
      {theory?.trim() ? <TaskMarkdown className="task-markdown-muted">{theory}</TaskMarkdown> : <p className="student-task-text student-theory-text">Do tego zadania nie dodano teorii.</p>}
    </section>
  </>;
}
