import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { getTeacherNote, saveTeacherNote } from "../../api/reviews";
import TeacherStudentNote from "./TeacherStudentNote";

vi.mock("../../api/reviews", () => ({ getTeacherNote: vi.fn(), saveTeacherNote: vi.fn() }));
beforeEach(() => {
  vi.resetAllMocks();
  vi.mocked(getTeacherNote).mockResolvedValue({ content: "Poprzednia notatka" } as Awaited<ReturnType<typeof getTeacherNote>>);
});
afterEach(cleanup);

it("shows dirty, pending and saved feedback using the existing save request", async () => {
  let finish!: (value: Awaited<ReturnType<typeof saveTeacherNote>>) => void;
  vi.mocked(saveTeacherNote).mockReturnValue(new Promise(resolve => { finish = resolve; }));
  render(<TeacherStudentNote studentId={3} />);
  const field = await screen.findByDisplayValue("Poprzednia notatka");
  fireEvent.change(field, { target: { value: "Nowa notatka" } });
  expect(screen.getByText("Niezapisane zmiany w notatce.")).toBeTruthy();
  fireEvent.click(screen.getByRole("button", { name: "Zapisz notatkę" }));
  expect(screen.getByText("Zapisywanie notatki…")).toBeTruthy();
  expect(saveTeacherNote).toHaveBeenCalledExactlyOnceWith(3, "Nowa notatka");
  await act(async () => finish({ content: "Nowa notatka" } as Awaited<ReturnType<typeof saveTeacherNote>>));
  expect(screen.getByText("Notatka zapisana.")).toBeTruthy();
  expect(screen.queryByText("Niezapisane zmiany w notatce.")).toBeNull();
});

it("retains unsaved work and allows another save after a failure", async () => {
  vi.mocked(saveTeacherNote).mockRejectedValueOnce(new Error("Brak połączenia"));
  render(<TeacherStudentNote studentId={3} />);
  const field = await screen.findByDisplayValue("Poprzednia notatka");
  fireEvent.change(field, { target: { value: "Moje zmiany" } });
  fireEvent.click(screen.getByRole("button", { name: "Zapisz notatkę" }));
  expect((await screen.findByRole("alert")).textContent).toBe("Brak połączenia");
  expect(screen.getByDisplayValue("Moje zmiany")).toBeTruthy();
  expect(screen.getByText("Niezapisane zmiany w notatce.")).toBeTruthy();
  vi.mocked(saveTeacherNote).mockResolvedValue({ content: "Moje zmiany" } as Awaited<ReturnType<typeof saveTeacherNote>>);
  fireEvent.click(screen.getByRole("button", { name: "Zapisz notatkę" }));
  expect(await screen.findByText("Notatka zapisana.")).toBeTruthy();
  expect(screen.queryByRole("alert")).toBeNull();
});
