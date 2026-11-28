import { afterEach, expect, it, vi } from "vitest";
import { apiFetch } from "./client";
import { checkStudentSolution, runStudentCode } from "./studentTasks";
import { submitSolution } from "./solutions";

vi.mock("./client", () => ({ apiFetch: vi.fn() }));
afterEach(() => vi.resetAllMocks());

it.each([
  ["run", () => runStudentCode(7, "print(1)", "")],
  ["check", () => checkStudentSolution(7, "print(1)", 1)],
  ["submissions", () => submitSolution(7, 1)],
] as const)("shows the server retry interval for %s without retrying automatically", async (_name, execute) => {
  vi.mocked(apiFetch).mockResolvedValue(new Response(null, { status: 429, headers: { "Retry-After": "17" } }));
  await expect(execute()).rejects.toMatchObject({ status: 429,
    message: "Osiągnięto limit wykonywania kodu. Spróbuj ponownie za 17 s." });
  expect(apiFetch).toHaveBeenCalledTimes(1);
});
