export default function StudentTasksHeader({ description = "Ćwicz samodzielnie z katalogu lub rozwiązuj zadania przypisane przez nauczyciela." }: { description?: string }) {
  return <>
    <div className="admin-page-heading student-heading"><div><h1>Zadania</h1><p>{description}</p></div></div>
  </>;
}
