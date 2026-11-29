import { afterEach, expect, it } from "vitest";
import { cleanup, render, screen } from "@testing-library/react";
import type { CheckResult } from "../api/studentTasks";
import SolutionCheckResult, { SolutionCheckSummary } from "./SolutionCheckResult";

afterEach(cleanup);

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
