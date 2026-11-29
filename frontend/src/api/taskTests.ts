import { apiFetch } from "./client";
import { TasksApiError } from "./tasks";
export type TestType = "INPUT_OUTPUT" | "OUTPUT_CONTAINS" | "OUTPUT_REGEX" | "OUTPUT_NUMBER" | "FUNCTION" | "STRUCTURAL" | "OBJECT";
export const STRUCTURAL_RULES: Record<string, string> = {
  FUNCTION_EXISTS: "Istnieje funkcja", CLASS_EXISTS: "Istnieje klasa", CALLS_FUNCTION: "Wywołano funkcję",
  VARIABLE_EXISTS: "Zmienna istnieje", VARIABLE_USED: "Zmienna została użyta", IMPORTS_MODULE: "Zaimportowano moduł",
  METHOD_EXISTS: "Klasa zawiera metodę", USES_INHERITANCE: "Klasa dziedziczy po klasie bazowej",
  USES_FOR: "Użyto pętli for", USES_WHILE: "Użyto pętli while", USES_IF: "Użyto instrukcji if",
  USES_ELSE: "Użyto bloku else instrukcji warunkowej", USES_ELIF: "Użyto warunku elif",
  USES_TRY_EXCEPT: "Użyto try/except", USES_LIST_COMPREHENSION: "Użyto wyrażenia listowego",
  USES_LAMBDA: "Użyto funkcji lambda", USES_MATCH: "Użyto match/case",
};
export const NAMED_STRUCTURAL_RULES = ["FUNCTION_EXISTS", "CLASS_EXISTS", "CALLS_FUNCTION", "VARIABLE_EXISTS", "VARIABLE_USED", "IMPORTS_MODULE", "METHOD_EXISTS", "USES_INHERITANCE"];
export function structuralSummary(config: Record<string, unknown>) {
  return `${config.occurrence === "FORBIDDEN" ? "Zabronione wystąpienie · " : ""}${STRUCTURAL_RULES[String(config.rule_type)] ?? "Analiza struktury kodu"}${config.class_name ? ` · ${config.class_name}` : ""}${config.expected_value ? `: ${config.expected_value}` : ""}`;
}
export const OUTPUT_CONTAINS_DESCRIPTION = "Output musi zawierać podany fragment. Wielkość liter, spacje, tabulatory i nowe linie mają znaczenie. Końce linii Windows (CRLF) i Unix (LF) są traktowane jednakowo.";
export const VARIABLE_RULE_DESCRIPTION = "Sprawdzamy cały kod, także wewnątrz funkcji. Istnienie oznacza przypisanie lub związanie nazwy, a użycie — odczyt jej wartości. Samo przypisanie nie jest użyciem; x += 1 jest również odczytem. Komentarze i zwykłe napisy nie są liczone. Wielkość liter ma znaczenie. Nie sprawdzamy kolejności ani tego, czy kod faktycznie się wykona.";
export type TestInput = { name: string; test_type: TestType; is_hidden: boolean; config: Record<string, unknown> };
export type TaskTest = TestInput & { id: number; task_id: number; position: number; created_at: string; updated_at: string };
export async function testRequest<T>(taskId: string, suffix = "", method = "GET", data?: unknown, signal?: AbortSignal): Promise<T> {
  const response = await apiFetch(`/teacher/tasks/${taskId}/tests${suffix}`, { method, signal, headers: { "Content-Type": "application/json" }, body: data === undefined ? undefined : JSON.stringify(data) });
  if (!response.ok) throw new TasksApiError(response.status === 409 ? "Zadanie jest tylko do odczytu: sprawdź archiwizację i stan publikacji. Odśwież widok." : response.status === 422 ? "Sprawdź dane testu. Lista mogła się zmienić — odśwież ją i spróbuj ponownie." : "Nie udało się wykonać operacji na testach. Spróbuj ponownie.", response.status);
  return response.status === 204 ? undefined as T : response.json();
}
