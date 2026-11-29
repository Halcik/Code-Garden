import { apiFetch } from "./client";
import { TasksApiError } from "./tasks";
export type TestType = "INPUT_OUTPUT" | "OUTPUT_CONTAINS" | "FUNCTION" | "STRUCTURAL";
export const OUTPUT_CONTAINS_DESCRIPTION = "Output musi zawierać podany fragment. Wielkość liter, spacje, tabulatory i nowe linie mają znaczenie. Końce linii Windows (CRLF) i Unix (LF) są traktowane jednakowo.";
export const VARIABLE_RULE_DESCRIPTION = "Sprawdzamy cały kod, także wewnątrz funkcji. Istnienie oznacza przypisanie lub związanie nazwy, a użycie — odczyt jej wartości. Samo przypisanie nie jest użyciem; x += 1 jest również odczytem. Komentarze i zwykłe napisy nie są liczone. Wielkość liter ma znaczenie. Nie sprawdzamy kolejności ani tego, czy kod faktycznie się wykona.";
export type TestInput = { name: string; test_type: TestType; is_hidden: boolean; config: Record<string, unknown> };
export type TaskTest = TestInput & { id: number; task_id: number; position: number; created_at: string; updated_at: string };
export async function testRequest<T>(taskId: string, suffix = "", method = "GET", data?: unknown, signal?: AbortSignal): Promise<T> {
  const response = await apiFetch(`/teacher/tasks/${taskId}/tests${suffix}`, { method, signal, headers: { "Content-Type": "application/json" }, body: data === undefined ? undefined : JSON.stringify(data) });
  if (!response.ok) throw new TasksApiError(response.status === 409 ? "Zadanie jest tylko do odczytu: sprawdź archiwizację i stan publikacji. Odśwież widok." : response.status === 422 ? "Sprawdź dane testu. Lista mogła się zmienić — odśwież ją i spróbuj ponownie." : "Nie udało się wykonać operacji na testach. Spróbuj ponownie.", response.status);
  return response.status === 204 ? undefined as T : response.json();
}
