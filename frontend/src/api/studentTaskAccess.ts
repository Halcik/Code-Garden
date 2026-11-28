import { TasksApiError } from "./tasks";

export const taskUnderRevisionMessage = "Zadanie jest chwilowo niedostępne podczas recenzji lub poprawek. Spróbuj ponownie po ich zakończeniu. Twój zapisany kod pozostaje zachowany.";

export async function ensureStudentTaskAvailable(response: Response) {
  if (response.status !== 409) return;
  const data = await response.clone().json().catch(() => null);
  if (data?.detail?.code === "task_under_revision") {
    throw new TasksApiError(taskUnderRevisionMessage, 409);
  }
  if (data?.detail?.code === "task_changed") {
    throw new TasksApiError("Treść zadania zmieniła się podczas wykonywania kodu. Wynik nie został zapisany. Skopiuj swój kod i odśwież zadanie przed kolejną próbą.", 409);
  }
}
