import { afterEach, expect, it, vi } from "vitest";
import { apiFetch } from "./client";
import { checkStudentSolution, getStudentTask, runStudentCode } from "./studentTasks";
import { getSolutionDraft, saveSolutionDraft, submitSolution } from "./solutions";
import { getHintSummary, getStudentHint } from "./studentHints";
import { taskUnderRevisionMessage } from "./studentTaskAccess";

vi.mock("./client", () => ({ apiFetch: vi.fn() }));
afterEach(() => vi.resetAllMocks());
const signal = new AbortController().signal;

it.each([
  ["task", () => getStudentTask("7", signal)],
  ["draft", () => getSolutionDraft(7)],
  ["save", () => saveSolutionDraft(7, "print(1)", 1)],
  ["run", () => runStudentCode(7, "print(1)", "")],
  ["check", () => checkStudentSolution(7, "print(1)", 1)],
  ["submissions", () => submitSolution(7, 1)],
  ["hints", () => getHintSummary(7, signal)],
  ["reveal", () => getStudentHint(7, 1, signal)],
] as const)("explains the publication pause for %s", async (_name, execute) => {
  vi.mocked(apiFetch).mockResolvedValue(Response.json({ detail: { code: "task_under_revision" } }, { status: 409 }));
  await expect(execute()).rejects.toMatchObject({ status: 409, message: taskUnderRevisionMessage });
  expect(apiFetch).toHaveBeenCalledTimes(1);
});

it("explains a changed task separately from a draft revision conflict", async () => {
  vi.mocked(apiFetch).mockResolvedValueOnce(Response.json({ detail: { code: "task_changed" } }, { status: 409 }));
  await expect(submitSolution(7, 1)).rejects.toThrow("Treść zadania zmieniła się podczas wykonywania kodu.");
  vi.mocked(apiFetch).mockResolvedValueOnce(Response.json({ detail: "Draft changed. Save and retry." }, { status: 409 }));
  await expect(submitSolution(7, 1)).rejects.toThrow("Wersja robocza zmieniła się lub zapisano inne wysłanie.");
});
