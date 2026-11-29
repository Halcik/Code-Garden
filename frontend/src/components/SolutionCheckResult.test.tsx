import { afterEach, expect, it } from "vitest";
import { cleanup, render, screen } from "@testing-library/react";
import type { CheckResult } from "../api/studentTasks";
import SolutionCheckResult, { SolutionCheckSummary } from "./SolutionCheckResult";

afterEach(cleanup);

it("shows a forbidden structural rule in the standard result view", () => {
  render(<SolutionCheckResult result={{ passed: 0, total: 1, all_passed: false, results: [
    { number: 1, position: 1, test_type: "STRUCTURAL", is_public: true, status: "failed",
      details: { name: "Bez sort", config: { rule_type: "CALLS_FUNCTION", expected_value: "sort", occurrence: "FORBIDDEN" } } },
  ] }} />);
  expect(screen.getByText("Zabronione wystąpienie · Wywołano funkcję: sort")).toBeTruthy();
  expect(screen.getByText("Zabronione wystąpienie")).toBeTruthy();
});

it.each(["OUTPUT_REGEX", "OUTPUT_NUMBER"] as const)("renders %s expectations and actual stdout", type => {
  render(<SolutionCheckResult result={{ passed: 0, total: 1, all_passed: false, results: [
    { number: 1, position: 1, test_type: type, is_public: true, status: "failed",
      details: { name: "Output", config: { input_data: "", expected_output: type === "OUTPUT_REGEX" ? "\\d+" : "3.14", absolute_tolerance: 0.01 }, actual_output: "wrong" } },
  ] }} />);
  expect(screen.getByText(type === "OUTPUT_REGEX" ? "Wyrażenie regularne (całe stdout):" : "Oczekiwany wynik:")).toBeTruthy();
  expect(screen.getByText("Tolerancja bezwzględna:")).toBeTruthy();
  expect(screen.getByText("wrong", { selector: "pre" })).toBeTruthy();
});

it("renders expected function exception and keyword arguments", () => {
  render(<SolutionCheckResult result={{ passed: 1, total: 1, all_passed: true, results: [
    { number: 1, position: 1, test_type: "FUNCTION", is_public: true, status: "passed", details: {
      name: "Exception", config: { function_name: "f", arguments: [], keyword_arguments: { x: -1 }, expected_exception: "ValueError" },
      has_actual_result: true, actual_result: { exception: "ValueError", exception_types: ["ValueError", "Exception"] },
    } },
  ] }} />);
  expect(screen.getByText("Oczekiwany wyjątek:")).toBeTruthy();
  expect(screen.getByText("Argumenty nazwane:")).toBeTruthy();
  expect(screen.queryByText("Oczekiwana wartość:")).toBeNull();
});

it("renders object method and attribute steps while hiding private scenarios", () => {
  const result: CheckResult = { passed: 1, total: 2, all_passed: false, results: [
    { number: 1, position: 1, test_type: "OBJECT", is_public: true, status: "passed", details: {
      name: "Leczenie", config: { class_name: "Player", keyword_arguments: { hp: 5 }, steps: [
        { kind: "CALL", name: "heal", arguments: [3] }, { kind: "ATTRIBUTE", name: "hp", expected_result: 8 },
      ] }, actual_result: [{ result: null }, { result: 8 }], has_actual_result: true,
    } },
    { number: 2, position: 2, test_type: "OBJECT", is_public: false, status: "failed" },
  ] };
  const { container } = render(<SolutionCheckResult result={result} />);
  expect(screen.getByText("Krok 1: heal (metoda)")).toBeTruthy();
  expect(screen.getByText("Krok 2: hp (atrybut)")).toBeTruthy();
  expect(screen.getAllByText("Uzyskany wynik kroku:")).toHaveLength(2);
  expect(container.querySelectorAll("details")).toHaveLength(1);
});

it.each(["VARIABLE_EXISTS", "VARIABLE_USED"])("shows the expected variable and semantics for %s", rule => {
  const result: CheckResult = { passed: 0, total: 2, all_passed: false, results: [
    { number: 1, position: 1, test_type: "STRUCTURAL", is_public: true, status: "failed",
      details: { name: "Zmienna", config: { rule_type: rule, expected_value: "wynik" } } },
    { number: 2, position: 2, test_type: "STRUCTURAL", is_public: false, status: "failed" },
  ] };
  const { container } = render(<SolutionCheckResult result={result} />);
  expect(screen.getByText(rule === "VARIABLE_EXISTS" ? "Zmienna istnieje: wynik" : "Zmienna została użyta: wynik")).toBeTruthy();
  expect(screen.getByText("Oczekiwana zmienna:")).toBeTruthy();
  expect(screen.getByText("wynik", { selector: "pre" })).toBeTruthy();
  expect(screen.getByText(/Samo przypisanie nie jest użyciem/)).toBeTruthy();
  expect(container.querySelectorAll("details")).toHaveLength(1);
});

it.each([true, false])("shows a contains result using the standard test view (passed=%s)", passed => {
  const result: CheckResult = {
    passed: Number(passed), total: 2, all_passed: false, results: [
      { number: 1, position: 1, test_type: "OUTPUT_CONTAINS", is_public: true,
        status: passed ? "passed" : "failed", details: { name: "Powitanie",
          config: { input_data: "Julia", expected_output: "Julia" },
          actual_output: passed ? "Cześć Julia!" : "Cześć julia!" } },
      { number: 2, position: 2, test_type: "OUTPUT_CONTAINS", is_public: false, status: "failed" },
    ],
  };
  const { container } = render(<><SolutionCheckSummary result={result} /><SolutionCheckResult result={result} /></>);
  expect(screen.getByLabelText(`${Number(passed)} / 2 testów zaliczonych`)).toBeTruthy();
  expect(screen.getByText("Test publiczny · Powitanie")).toBeTruthy();
  expect(screen.getByText("Ukryty test 2")).toBeTruthy();
  expect(screen.getByText("Oczekiwany fragment tekstu:")).toBeTruthy();
  expect(screen.getByText(/Wielkość liter, spacje, tabulatory i nowe linie mają znaczenie/)).toBeTruthy();
  expect(screen.getByText(passed ? "Cześć Julia!" : "Cześć julia!", { selector: "pre" })).toBeTruthy();
  expect(container.querySelectorAll("details")).toHaveLength(1);
  expect(container.querySelector(".solution-test-badge")?.textContent).toBe("Sprawdzono");
  expect(container.querySelector("li .solution-test-badge")?.textContent).toBe(passed ? "Zaliczony" : "Niezaliczony");
});
