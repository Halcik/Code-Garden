import { afterEach, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import TestForm from "./TaskTestForm";
import type { TaskTest } from "../../api/taskTests";

afterEach(cleanup);
const change = (label: string, value: string) => fireEvent.change(screen.getByLabelText(label), { target: { value } });
const submit = () => fireEvent.submit(screen.getByRole("form"));
function open(initial: TaskTest | null = null) {
  const save = vi.fn();
  render(<TestForm initial={initial} busy={false} save={save} close={vi.fn()} />);
  change("Nazwa testu", "Nowy test");
  return save;
}

it.each(["IMPORTS_MODULE", "METHOD_EXISTS", "USES_INHERITANCE", "USES_ELSE", "USES_ELIF", "USES_TRY_EXCEPT", "USES_LIST_COMPREHENSION", "USES_LAMBDA", "USES_MATCH"])("saves structural rule %s in forbidden mode", rule => {
  const save = open();
  change("Typ testu", "STRUCTURAL"); change("Typ reguły", rule);
  change("Wystąpienie konstrukcji", "FORBIDDEN");
  const fields: Record<string, unknown> = {};
  if (["IMPORTS_MODULE", "METHOD_EXISTS", "USES_INHERITANCE"].includes(rule)) {
    change("Oczekiwana nazwa", "example"); fields.expected_value = "example";
  }
  if (["METHOD_EXISTS", "USES_INHERITANCE"].includes(rule)) {
    submit(); expect(save).not.toHaveBeenCalled();
    expect(screen.getByRole("alert").textContent).toContain("nazwę klasy");
    change("Nazwa klasy", "Player"); fields.class_name = "Player";
  }
  submit();
  expect(save).toHaveBeenCalledWith({ name: "Nowy test", test_type: "STRUCTURAL", is_hidden: false, config: { rule_type: rule, occurrence: "FORBIDDEN", ...fields } });
});

it("drops obsolete class and name fields when switching structural rules", () => {
  const save = open(); change("Typ testu", "STRUCTURAL"); change("Typ reguły", "METHOD_EXISTS");
  change("Nazwa klasy", "Player"); change("Oczekiwana nazwa", "attack");
  change("Typ reguły", "USES_ELSE"); submit();
  expect(save.mock.calls[0][0].config).toEqual({ rule_type: "USES_ELSE" });
});

it("allows empty exact output and saves text options", () => {
  const save = open();
  fireEvent.click(screen.getByLabelText("Ignoruj wielkość liter"));
  fireEvent.click(screen.getByLabelText("Ignoruj różnice w białych znakach")); submit();
  expect(save.mock.calls[0][0].config).toEqual({ input_data: "", expected_output: "", ignore_case: true, ignore_whitespace: true });
});

it("saves regex without rewriting pattern syntax", () => {
  const save = open(); change("Typ testu", "OUTPUT_REGEX"); change("Wyrażenie regularne", "\\d{4}-\\d{2}-\\d{2}\\n?"); submit();
  expect(save.mock.calls[0][0]).toMatchObject({ test_type: "OUTPUT_REGEX", config: { expected_output: "\\d{4}-\\d{2}-\\d{2}\\n?" } });
});

it("validates numeric output and tolerance", () => {
  const save = open(); change("Typ testu", "OUTPUT_NUMBER"); change("Oczekiwany output", "nan"); submit();
  expect(save).not.toHaveBeenCalled();
  change("Oczekiwany output", "3.14"); change("Tolerancja bezwzględna", "-1"); submit();
  expect(save).not.toHaveBeenCalled();
  change("Tolerancja bezwzględna", "0.01"); change("Tolerancja względna", "0.001"); submit();
  expect(save.mock.calls[0][0].config).toEqual({ input_data: "", expected_output: "3.14", absolute_tolerance: 0.01, relative_tolerance: 0.001 });
});

it("saves keyword arguments, nested numeric expectation and tolerance", () => {
  const save = open(); change("Typ testu", "FUNCTION"); change("Nazwa funkcji", "f");
  change("Argumenty (tablica JSON)", "[]"); change("Argumenty nazwane (obiekt JSON)", '{"name":"Adam"}');
  change("Oczekiwany wynik (JSON)", '[3.14]'); change("Tolerancja bezwzględna", "0.01"); submit();
  expect(save.mock.calls[0][0].config).toEqual({ function_name: "f", arguments: [], keyword_arguments: { name: "Adam" }, expected_result: [3.14], absolute_tolerance: 0.01 });
});

it("switches from return value to exception without sending stale expectations", () => {
  const save = open(); change("Typ testu", "FUNCTION"); change("Nazwa funkcji", "f");
  change("Argumenty (tablica JSON)", "[-1]"); change("Oczekiwany wynik (JSON)", "5");
  change("Oczekiwany stan argumentów (tablica JSON)", "[1]"); change("Tolerancja bezwzględna", "0.1");
  change("Sprawdzany efekt", "EXCEPTION"); change("Oczekiwany wyjątek", "ValueError"); submit();
  expect(save.mock.calls[0][0].config).toEqual({ function_name: "f", arguments: [-1], expected_exception: "ValueError" });
});

it("saves mutation-only checks without requiring a return value", () => {
  const save = open(); change("Typ testu", "FUNCTION"); change("Nazwa funkcji", "sortuj");
  change("Argumenty (tablica JSON)", "[[3,1,2]]"); change("Sprawdzany efekt", "ARGUMENTS");
  submit(); expect(save).not.toHaveBeenCalled();
  change("Oczekiwany stan argumentów (tablica JSON)", "[[1,2,3]]"); submit();
  expect(save.mock.calls[0][0].config).toEqual({ function_name: "sortuj", arguments: [[3, 1, 2]], expected_arguments: [[1, 2, 3]] });
});

it("builds an object scenario with constructor kwargs, method and attribute assertion", () => {
  const save = open(); change("Typ testu", "OBJECT"); change("Nazwa klasy", "Player");
  change("Argumenty nazwane (obiekt JSON)", '{"hp":5}');
  change("Nazwa metody", "heal"); change("Argumenty metody (tablica JSON)", "[3]");
  fireEvent.click(screen.getByRole("button", { name: "Dodaj krok obiektu" }));
  const second = within(screen.getByRole("group", { name: "Krok obiektu 2" }));
  fireEvent.change(second.getByLabelText("Operacja"), { target: { value: "ATTRIBUTE" } });
  fireEvent.change(second.getByLabelText("Nazwa atrybutu"), { target: { value: "hp" } });
  fireEvent.change(second.getByLabelText("Oczekiwana wartość kroku (JSON)"), { target: { value: "8" } });
  submit();
  expect(save.mock.calls[0][0].config).toEqual({ class_name: "Player", arguments: [], keyword_arguments: { hp: 5 }, steps: [
    { kind: "CALL", name: "heal", arguments: [3], keyword_arguments: {} },
    { kind: "ATTRIBUTE", name: "hp", expected_result: 8 },
  ] });
});

it("prepopulates and saves object false/null expectations and reordered steps", () => {
  const initial: TaskTest = { id: 1, task_id: 7, position: 1, created_at: "", updated_at: "", name: "Obj", is_hidden: true, test_type: "OBJECT", config: { class_name: "Player", arguments: [], steps: [
    { kind: "ATTRIBUTE", name: "active", expected_result: false },
    { kind: "CALL", name: "clear", expected_result: null },
  ] } };
  const save = open(initial);
  expect((within(screen.getByRole("group", { name: "Krok obiektu 1" })).getByLabelText("Oczekiwana wartość kroku (JSON)") as HTMLTextAreaElement).value).toBe("false");
  fireEvent.click(within(screen.getByRole("group", { name: "Krok obiektu 2" })).getByRole("button", { name: "Przesuń krok w górę" }));
  submit();
  expect(save.mock.calls[0][0].config.steps).toEqual([
    { kind: "CALL", name: "clear", arguments: [], keyword_arguments: {}, expected_result: null },
    { kind: "ATTRIBUTE", name: "active", expected_result: false },
  ]);
});
