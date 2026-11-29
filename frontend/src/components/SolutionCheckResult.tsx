import type { CheckResult, SolutionTestResult } from "../api/studentTasks";
import { OUTPUT_CONTAINS_DESCRIPTION, VARIABLE_RULE_DESCRIPTION, structuralSummary } from "../api/taskTests";
import ExecutionResult from "./ExecutionResult";
import checkIcon from "../assets/student/test-check.svg";
import failIcon from "../assets/student/test-fail.svg";

function Value({ label, value }: { label: string; value: unknown }) {
  return <div><strong>{label}</strong><pre>{typeof value === "string" ? value : JSON.stringify(value, null, 2)}</pre></div>;
}

function text(value: unknown): string {
  return typeof value === "string" ? value : JSON.stringify(value) ?? "";
}

function preview(test: SolutionTestResult): string {
  if (!test.is_public) return "Dane wejściowe i oczekiwany wynik są ukryte";
  const details = test.details;
  if (!details) return "";
  if (details.execution?.status === "time_limit_exceeded") return "Przekroczono czas wykonania";
  if (details.execution?.status === "execution_error") return "Błąd wykonania programu";
  if (test.test_type === "STRUCTURAL") {
    if (details.message) return details.message;
    return structuralSummary(details.config);
  }
  if (test.test_type === "OBJECT") return `Obiekt ${text(details.config.class_name)} · kroki wykonywane kolejno`;
  const input = test.test_type === "FUNCTION" ? `${text(details.config.function_name)}(${(Array.isArray(details.config.arguments) ? details.config.arguments : []).map(text).join(", ")})` : text(details.config.input_data);
  if (test.test_type === "FUNCTION" && details.config.expected_exception) return `${input} → oczekiwany wyjątek: ${text(details.config.expected_exception)}`;
  if (test.test_type === "FUNCTION" && !("expected_result" in details.config)) return `${input} → sprawdzenie stanu argumentów po wywołaniu`;
  const expected = test.test_type === "FUNCTION" ? details.config.expected_result : details.config.expected_output;
  const actual = test.test_type === "FUNCTION" ? details.actual_result ?? null : details.actual_output ?? "";
  if (test.test_type === "OUTPUT_CONTAINS") return `${input} → oczekiwany fragment: ${text(expected)}${test.status === "failed" ? `, otrzymano: ${text(actual)}` : ""}`;
  return test.status === "passed" ? `${input} → ${text(expected)}` : `${input} → oczekiwano: ${text(expected)}, otrzymano: ${text(actual)}`;
}

export function SolutionCheckSummary({ result }: { result: CheckResult }) {
  return <div className={`solution-check-summary ${result.all_passed ? "is-success" : result.total ? "is-error" : ""}`}>
    <p className="solution-check-count" role="status" aria-label={`${result.passed} / ${result.total} testów zaliczonych`}>{result.passed} / {result.total}</p>
    {result.total > 0 && <span className="solution-test-badge">Sprawdzono</span>}
  </div>;
}

function TestHeading({ test }: { test: SolutionTestResult }) {
  return <>
    <span className="solution-test-icon" aria-hidden="true"><img src={test.status === "passed" ? checkIcon : failIcon} alt="" /></span>
    <div className="solution-test-copy">
      <h3>{test.is_public ? `Test publiczny · ${test.details?.name ?? test.number}` : `Ukryty test ${test.number}`}</h3>
      <p>{preview(test)}</p>
    </div>
    <span className="solution-test-badge">{test.status === "passed" ? "Zaliczony" : "Niezaliczony"}</span>
  </>;
}

export default function SolutionCheckResult({ result }: { result: CheckResult }) {
  return <div className="solution-check-results">
    {result.total === 0 ? <p>Do zadania nie dodano jeszcze testów.</p> : result.all_passed && <p className="execution-state is-success">Wszystkie testy zostały zaliczone.</p>}
    {result.total > 0 && <ol>{result.results.map(test => <li key={test.number} className={test.status === "passed" ? "is-success" : "is-error"}>
      {test.is_public && test.details ? <details>
        <summary className="solution-test-row" aria-label={`Szczegóły testu ${test.number}`}><TestHeading test={test} /></summary>
        <div className="solution-test-details">
        {test.test_type === "STRUCTURAL" && <p>{test.details.config.occurrence === "FORBIDDEN" ? "Zabronione wystąpienie" : "Wymagane wystąpienie"}</p>}
        {test.test_type === "STRUCTURAL" && ["VARIABLE_EXISTS", "VARIABLE_USED"].includes(String(test.details.config.rule_type)) && <>
          <Value label="Oczekiwana zmienna:" value={test.details.config.expected_value} />
          <p>{VARIABLE_RULE_DESCRIPTION}</p>
        </>}
        {["INPUT_OUTPUT", "OUTPUT_CONTAINS", "OUTPUT_REGEX", "OUTPUT_NUMBER"].includes(test.test_type) && <>
          <Value label="Wejście:" value={test.details.config.input_data} />
          <Value label={test.test_type === "OUTPUT_CONTAINS" ? "Oczekiwany fragment tekstu:" : test.test_type === "OUTPUT_REGEX" ? "Wyrażenie regularne (całe stdout):" : "Oczekiwany wynik:"} value={test.details.config.expected_output} />
          {test.test_type === "OUTPUT_CONTAINS" && !test.details.config.ignore_case && !test.details.config.ignore_whitespace && <p>{OUTPUT_CONTAINS_DESCRIPTION}</p>}
          {test.details.config.ignore_case === true && <p>Ignorujemy wielkość liter.</p>}
          {test.details.config.ignore_whitespace === true && <p>Usuwamy białe znaki z początku i końca; ich sekwencje zamieniamy na jedną spację.</p>}
          <Value label="Uzyskany wynik:" value={test.details.actual_output ?? ""} />
        </>}
        {test.test_type === "FUNCTION" && <>
          <Value label="Funkcja:" value={test.details.config.function_name} />
          <Value label="Argumenty:" value={test.details.config.arguments} />
          {"keyword_arguments" in test.details.config && <Value label="Argumenty nazwane:" value={test.details.config.keyword_arguments} />}
          {"expected_result" in test.details.config && <Value label="Oczekiwana wartość:" value={test.details.config.expected_result} />}
          {test.details.config.expected_exception && <Value label="Oczekiwany wyjątek:" value={test.details.config.expected_exception} />}
          {"expected_arguments" in test.details.config && <Value label="Oczekiwany stan argumentów:" value={test.details.config.expected_arguments} />}
          {"expected_keyword_arguments" in test.details.config && <Value label="Oczekiwany stan argumentów nazwanych:" value={test.details.config.expected_keyword_arguments} />}
          {test.details.has_actual_result && <Value label="Uzyskana wartość:" value={test.details.actual_result ?? null} />}
        </>}
        {test.test_type === "OBJECT" && <>
          <Value label="Klasa:" value={test.details.config.class_name} />
          <Value label="Argumenty konstruktora:" value={test.details.config.arguments ?? []} />
          <Value label="Argumenty nazwane konstruktora:" value={test.details.config.keyword_arguments ?? {}} />
          {Array.isArray(test.details.config.steps) && test.details.config.steps.map((value, index) => {
            const step = value as Record<string, unknown>;
            const actual = Array.isArray(test.details?.actual_result) ? test.details.actual_result[index] : undefined;
            return <div key={index}><h4>Krok {index + 1}: {String(step.name)} {step.kind === "CALL" ? "(metoda)" : "(atrybut)"}</h4>
              {step.kind === "CALL" && <><Value label="Argumenty:" value={step.arguments ?? []} /><Value label="Argumenty nazwane:" value={step.keyword_arguments ?? {}} /></>}
              {"expected_result" in step && <Value label="Oczekiwana wartość:" value={step.expected_result} />}
              {typeof step.expected_exception === "string" && <Value label="Oczekiwany wyjątek:" value={step.expected_exception} />}
              {step.absolute_tolerance !== undefined && <Value label="Tolerancja bezwzględna:" value={step.absolute_tolerance} />}
              {step.relative_tolerance !== undefined && <Value label="Tolerancja względna:" value={step.relative_tolerance} />}
              {actual !== undefined && <Value label="Uzyskany wynik kroku:" value={actual} />}
            </div>;
          })}
        </>}
        {test.details.config.absolute_tolerance !== undefined && <Value label="Tolerancja bezwzględna:" value={test.details.config.absolute_tolerance} />}
        {test.details.config.relative_tolerance !== undefined && <Value label="Tolerancja względna:" value={test.details.config.relative_tolerance} />}
        {test.details.message && <p>{test.details.message}</p>}
        {test.details.execution && test.details.execution.status !== "completed" && <ExecutionResult result={test.details.execution} />}
        </div>
      </details> : <div className="solution-test-row"><TestHeading test={test} /></div>}
    </li>)}</ol>}
  </div>;
}
