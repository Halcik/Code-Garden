import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { MemoryRouter, Route, Routes, useLocation } from "react-router-dom";
import CopyTaskButton from "./CopyTaskButton";
import { apiFetch } from "../../api/client";

vi.mock("../../api/client", () => ({ apiFetch: vi.fn() }));
vi.mock("../../auth/AuthProvider", () => ({ useAuth: () => ({ retrySession: vi.fn() }) }));
afterEach(() => { cleanup(); vi.resetAllMocks(); });
function Location() { return <output aria-label="Adres">{useLocation().pathname}</output>; }
function view(show = true) {
  return <MemoryRouter initialEntries={["/teacher/tasks"]}><Location /><Routes>
    <Route path="/teacher/tasks" element={show ? <CopyTaskButton taskId={7} /> : <p>Lista</p>} />
    <Route path="/teacher/tasks/:taskId/edit" element={<p>Edycja kopii</p>} />
  </Routes></MemoryRouter>;
}

it("creates one independent copy and navigates to its editor", async () => {
  let resolve!: (value: Response) => void;
  vi.mocked(apiFetch).mockImplementation(() => new Promise(done => { resolve = done; }));
  render(view());
  const button = screen.getByRole("button", { name: "Utwórz kopię" });
  fireEvent.click(button); fireEvent.click(button);
  expect(apiFetch).toHaveBeenCalledTimes(1);
  expect((screen.getByRole("button", { name: "Kopiowanie…" }) as HTMLButtonElement).disabled).toBe(true);
  await act(async () => resolve(Response.json({ id: 42, status: "DRAFT" }, { status: 201 })));
  expect(screen.getByText("Edycja kopii")).toBeTruthy();
  expect(screen.getByLabelText("Adres").textContent).toBe("/teacher/tasks/42/edit");
  const [path, options] = vi.mocked(apiFetch).mock.calls[0];
  expect(path).toBe("/teacher/tasks/7/copy"); expect(options?.method).toBe("POST");
  expect(options?.body).toBeUndefined();
});

it("keeps the original view after a refusal and allows retry", async () => {
  vi.mocked(apiFetch).mockResolvedValueOnce(Response.json({}, { status: 404 }));
  render(view()); fireEvent.click(screen.getByRole("button", { name: "Utwórz kopię" }));
  expect(await screen.findByRole("alert")).toBeTruthy();
  expect(screen.getByLabelText("Adres").textContent).toBe("/teacher/tasks");
  vi.mocked(apiFetch).mockResolvedValueOnce(Response.json({ id: 43 }, { status: 201 }));
  fireEvent.click(screen.getByRole("button", { name: "Utwórz kopię" }));
  expect(await screen.findByText("Edycja kopii")).toBeTruthy();
});

it("aborts a pending copy when leaving the source and ignores its late response", async () => {
  let resolve!: (value: Response) => void;
  vi.mocked(apiFetch).mockImplementation(() => new Promise(done => { resolve = done; }));
  const rendered = render(view()); fireEvent.click(screen.getByRole("button", { name: "Utwórz kopię" }));
  const signal = vi.mocked(apiFetch).mock.calls[0][1]?.signal;
  rendered.rerender(view(false));
  expect(signal?.aborted).toBe(true);
  await act(async () => resolve(Response.json({ id: 44 }, { status: 201 })));
  expect(screen.getByLabelText("Adres").textContent).toBe("/teacher/tasks");
});
