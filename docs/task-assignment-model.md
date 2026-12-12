# Przypisania i historia rozwiązań

`TaskAssignment.group_id` jest opcjonalnym FK `ON DELETE CASCADE`. NULL oznacza
przypisanie indywidualne. Unikalność `NULLS NOT DISTINCT` obejmuje zadanie, ucznia,
nauczyciela przypisującego i grupę. Różne grupy i przypisania indywidualne współistnieją.
Usunięcie grupy wycofuje tylko jej przypisania, również byłych członków.

Lista przypisanych używa EXISTS, termin to MIN niepustych dat pozostałych przypisań.
Bez ostatniego przypisania zadanie znika z listy i nie generuje zaległości.
Publiczny, niezarchiwizowany katalog pozostaje dostępny zgodnie z polityką publikacji.

Drafty, oddania, wyniki, użyte podpowiedzi i recenzje nie zależą od przypisania przez FK.
`GET /student/submissions?limit=24&offset=0` oraz `GET /student/submissions/{id}`
czytają wyłącznie własne oddania ucznia niezależnie od aktualnej dostępności zadania.
Szczegóły zawierają kod, zredagowane wyniki ucznia, metadane użytych podpowiedzi i ocenę.
Nie zwracają definicji testów, ukrytych wyników nauczyciela ani prywatnych notatek.
Widok „Historia rozwiązań” obsługuje stronicowanie i odczyt wybranej wersji.
Odczyt historii nie tworzy draftu ani uprawnień do pracy. Każdy zapis, uruchomienie,
sprawdzenie, ujawnienie podpowiedzi i oddanie nadal wymaga aktualnego dostępu do zadania.

Nauczyciel zachowuje dostęp do oddań, których jest opiekunem (`reviewer_teacher_id`),
oraz do ich recenzji. Samo autorstwo zadania lub dawne przypisanie nie daje prawa
do odczytu ani przejęcia nieprzejętego oddania po wycofaniu ostatniego własnego źródła.
Inni nauczyciele nie uzyskują dostępu do przejętych oddań. Dotychczasowa polityka
nieprzejętych oddań z katalogu i aktywnych źródeł przypisań pozostaje bez zmian.

```mermaid
classDiagram
    class Task {
        int id
        int source_task_id nullable
        datetime created_at
        datetime updated_at
    }
    class TaskTest {
        int id
        int task_id
        string name
        string test_type
        jsonb config
        bool is_hidden
        int position
    }
    class TaskHint {
        int id
        int task_id
        string title
        string content
        int position
    }
    class TaskAssignment {
        int id
        int task_id
        int student_id
        int assigned_by_teacher_id
        int group_id nullable
        datetime created_at
        datetime deadline nullable
    }
    StudentGroup "0..1" --> "0..*" TaskAssignment : group_id CASCADE
    Task "0..1" --> "0..*" Task : source_task_id RESTRICT
    Task "1" --> "0..*" TaskAssignment : task_id CASCADE
    Task "1" --> "0..*" TaskTest : task_id CASCADE
    Task "1" --> "0..*" TaskHint : task_id CASCADE
    User "1" --> "0..*" TaskAssignment : student_id CASCADE
    User "1" --> "0..*" TaskAssignment : assigned_by_teacher_id RESTRICT
    Task "1" --> "0..*" SolutionDraft : RESTRICT
    Task "1" --> "0..*" Submission : RESTRICT
    User "1" --> "0..*" SolutionDraft : student_id RESTRICT
    User "1" --> "0..*" Submission : student_id RESTRICT
    User "0..1" --> "0..*" Submission : reviewer_teacher_id RESTRICT
    SolutionDraft "1" --> "0..*" DraftUsedHint
    SolutionDraft "0..1" --> "0..*" SolutionTestResult
    Submission "0..1" --> "0..*" SolutionTestResult
    Submission "1" --> "0..*" SubmissionUsedHint
    Submission "1" --> "0..1" SubmissionReview
```

Wynik testu należy dokładnie do jednego draftu albo oddania. Historyczne definicje
testów i identyfikatory podpowiedzi oddań nie wymagają istnienia ich bieżących definicji.

Testy i podpowiedzi są porządkowane po `position` (przy remisie po `id`).
Każda operacja dodania, edycji, usunięcia i zmiany kolejności aktualizuje `Task.updated_at`
oraz unieważnia aktualność sprawdzenia draftu. Token `(Task.updated_at, publication_round)`
nadal chroni przed zapisaniem wyników wykonywania rozpoczętego przed zmianą zadania.
`Task.created_at` i daty historii wykorzystania podpowiedzi, oddań oraz ocen pozostają zachowane.
[Migracja 0025](migrations/0025.md) upraszcza wyłącznie rekordy definicji testów i podpowiedzi.

[Kopie zadań](task-copy.md) mają niezależne definicje i własnego autora.
Źródło i autor pierwotnego zadania są zachowywani również przy kolejnych kopiach;
historia pracy, przypisania i recenzje nie są kopiowane. Pola pochodzenia dodaje
[migracja 0026](migrations/0026.md).
