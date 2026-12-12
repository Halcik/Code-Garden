import Notice from "../Notice";
import { useEffect, useRef, useState } from "react";
import type { FormEvent } from "react";
import { OUTPUT_CONTAINS_DESCRIPTION, VARIABLE_RULE_DESCRIPTION, STRUCTURAL_RULES, NAMED_STRUCTURAL_RULES } from "../../api/taskTests";
import type { TaskTest, TestInput, TestType } from "../../api/taskTests";
import ObjectTestFields, { newObjectStep, parseArguments, parseSteps, stepDraft, toleranceConfig, ToleranceFields } from "./ObjectTestFields";

const types: Record<TestType, string> = { INPUT_OUTPUT: "Input / Output", OUTPUT_CONTAINS: "Output zawiera", OUTPUT_REGEX: "Output pasuje do regex", OUTPUT_NUMBER: "Output liczbowy", FUNCTION: "Test funkcji", STRUCTURAL: "Test strukturalny", OBJECT: "Test obiektu" };

export default function TestForm({ initial, busy, save, close }: { initial: TaskTest | null; busy: boolean; save: (data: TestInput) => void; close: () => void }) {
  const [type, setType] = useState<TestType>(initial?.test_type || "INPUT_OUTPUT");
  const [name, setName] = useState(initial?.name || "");
  const [hidden, setHidden] = useState(initial?.is_hidden || false);
  const c = initial?.config;
  const [input, setInput] = useState(String(c?.input_data ?? ""));
  const [output, setOutput] = useState(String(c?.expected_output ?? ""));
  const [fn, setFn] = useState(String(c?.function_name ?? ""));
  const [args, setArgs] = useState(c && "arguments" in c ? JSON.stringify(c.arguments) : "");
  const [result, setResult] = useState(c && "expected_result" in c ? JSON.stringify(c.expected_result) : "");
  const [rule, setRule] = useState(String(c?.rule_type ?? "FUNCTION_EXISTS"));
  const [expected, setExpected] = useState(String(c?.expected_value ?? ""));
  const [className, setClassName] = useState(String(c?.class_name ?? ""));
  const [occurrence, setOccurrence] = useState(String(c?.occurrence ?? "REQUIRED"));
  const [ignoreCase, setIgnoreCase] = useState(c?.ignore_case === true);
  const [ignoreWhitespace, setIgnoreWhitespace] = useState(c?.ignore_whitespace === true);
  const [absoluteTolerance, setAbsoluteTolerance] = useState(String(c?.absolute_tolerance ?? ""));
  const [relativeTolerance, setRelativeTolerance] = useState(String(c?.relative_tolerance ?? ""));
  const [kwargs, setKwargs] = useState(c && "keyword_arguments" in c ? JSON.stringify(c.keyword_arguments) : "");
  const [expectation, setExpectation] = useState(c?.expected_exception ? "EXCEPTION" : c && !("expected_result" in c) && ("expected_arguments" in c || "expected_keyword_arguments" in c) ? "ARGUMENTS" : "RESULT");
  const [exception, setException] = useState(String(c?.expected_exception ?? ""));
  const [expectedArgs, setExpectedArgs] = useState(c?.expected_arguments ? JSON.stringify(c.expected_arguments) : "");
  const [expectedKwargs, setExpectedKwargs] = useState(c?.expected_keyword_arguments ? JSON.stringify(c.expected_keyword_arguments) : "");
  const [steps, setSteps] = useState(() => Array.isArray(c?.steps) ? c.steps.map(value => stepDraft(value as Record<string, unknown>)) : [newObjectStep()]);
  const [error, setError] = useState("");
  const needsName = NAMED_STRUCTURAL_RULES.includes(rule);
  const needsClass = ["METHOD_EXISTS", "USES_INHERITANCE"].includes(rule);
  const isOutput = ["INPUT_OUTPUT", "OUTPUT_CONTAINS", "OUTPUT_REGEX", "OUTPUT_NUMBER"].includes(type);
  const first = useRef<HTMLInputElement>(null);
  useEffect(() => { first.current?.focus(); }, []);

  function submit(event: FormEvent) {
    event.preventDefault(); setError("");
    if (!name.trim()) { setError("Podaj nazwę testu."); return; }
    let config: Record<string, unknown>;
    try {
      if (isOutput) {
        if (type !== "INPUT_OUTPUT" && !output.length) throw new Error(type === "OUTPUT_CONTAINS" ? "Podaj oczekiwany fragment tekstu." : "Podaj oczekiwany output.");
        config = { input_data: input, expected_output: output };
        if (type !== "OUTPUT_NUMBER") {
          if (ignoreCase) config.ignore_case = true;
          if (ignoreWhitespace) config.ignore_whitespace = true;
        } else {
          if (!Number.isFinite(Number(output)) || !output.trim()) throw new Error("Podaj skończoną liczbę jako oczekiwany output.");
          Object.assign(config, toleranceConfig(absoluteTolerance, relativeTolerance));
        }
      } else if (type === "FUNCTION") {
        if (!fn.trim()) throw new Error("Podaj nazwę funkcji.");
        try {
          config = { function_name: fn.trim(), ...parseArguments(args, kwargs) };
          if (expectation === "EXCEPTION") {
            if (!exception.trim()) throw new Error();
            config.expected_exception = exception.trim();
          } else {
            if (expectation === "RESULT") config.expected_result = JSON.parse(result);
            if (expectedArgs) {
              const value: unknown = JSON.parse(expectedArgs);
              if (!Array.isArray(value)) throw new Error();
              config.expected_arguments = value;
            }
            if (expectedKwargs) {
              const value: unknown = JSON.parse(expectedKwargs);
              if (!value || Array.isArray(value) || typeof value !== "object") throw new Error();
              config.expected_keyword_arguments = value;
            }
            if (expectation === "ARGUMENTS" && !expectedArgs && !expectedKwargs) throw new Error();
            Object.assign(config, toleranceConfig(absoluteTolerance, relativeTolerance));
          }
        } catch { throw new Error("Argumenty muszą być tablicą JSON, a oczekiwany wynik poprawną wartością JSON. Argumenty nazwane muszą być obiektem JSON. Podaj dane wybranego sprawdzenia i poprawną tolerancję."); }
      } else if (type === "OBJECT") {
        if (!className.trim()) throw new Error("Podaj nazwę klasy.");
        config = { class_name: className.trim(), ...parseArguments(args, kwargs), steps: parseSteps(steps) };
      } else {
        if (needsName && !expected.trim()) throw new Error("Podaj oczekiwaną nazwę.");
        if (needsClass && !className.trim()) throw new Error("Podaj nazwę klasy.");
        config = { rule_type: rule, ...(needsName ? { expected_value: expected.trim() } : {}),
          ...(needsClass ? { class_name: className.trim() } : {}), ...(occurrence === "FORBIDDEN" ? { occurrence } : {}) };
      }
    } catch (reason) {
      setError(reason instanceof SyntaxError ? "Sprawdź poprawność danych JSON." : reason instanceof Error ? reason.message : "Sprawdź dane testu."); return;
    }
    save({ name: name.trim(), test_type: type, config, is_hidden: hidden });
  }

  return <form onSubmit={submit} className="test-case-form" aria-label={initial ? "Edycja przypadku testowego" : "Nowy przypadek testowy"}>
    <h3>{initial ? "Edytuj przypadek testowy" : "Nowy przypadek testowy"}</h3>
    {error && <Notice variant="error">{error}</Notice>}
    <fieldset disabled={busy}>
      <label>Nazwa testu<input ref={first} maxLength={200} required value={name} onChange={e => setName(e.target.value)} /></label>
      <label>Typ testu<select value={type} onChange={e => setType(e.target.value as TestType)}>{Object.entries(types).map(([key, label]) => <option key={key} value={key}>{label}</option>)}</select></label>
      {isOutput && <>
        <label>Dane wejściowe<textarea rows={3} value={input} onChange={e => setInput(e.target.value)} /></label>
        <label>{type === "OUTPUT_CONTAINS" ? "Oczekiwany fragment tekstu" : type === "OUTPUT_REGEX" ? "Wyrażenie regularne" : "Oczekiwany output"}<textarea rows={3} required={type !== "INPUT_OUTPUT"} value={output} onChange={e => setOutput(e.target.value)} /></label>
        {type === "OUTPUT_CONTAINS" && <p>{OUTPUT_CONTAINS_DESCRIPTION} Poniżej możesz włączyć ignorowanie wielkości liter lub białych znaków.</p>}
        {type === "INPUT_OUTPUT" && <p>Puste pole wymaga pustego stdout. Dla niepustych oczekiwań końcowe nowe linie są pomijane.</p>}
        {type === "OUTPUT_REGEX" && <p>Wzorzec musi pasować do całego stdout, również końcowej nowej linii. Dopasowanie ma limit czasu.</p>}
        {type !== "OUTPUT_NUMBER" && <>
          <label className="test-option"><input type="checkbox" checked={ignoreCase} onChange={e => setIgnoreCase(e.target.checked)} />Ignoruj wielkość liter</label>
          <label className="test-option"><input type="checkbox" checked={ignoreWhitespace} onChange={e => setIgnoreWhitespace(e.target.checked)} />Ignoruj różnice w białych znakach</label>
          <p>Ignorowanie białych znaków zamienia każdą ich sekwencję na jedną spację i usuwa je z początku oraz końca. Dla regex zmienia wyłącznie stdout, pozostawiając wzorzec bez zmian.</p>
        </>}
      </>}
      {(type === "FUNCTION" || type === "OBJECT") && <>
        {type === "FUNCTION" ? <label>Nazwa funkcji<input required value={fn} onChange={e => setFn(e.target.value)} placeholder="pole_prostokata" /></label> : <label>Nazwa klasy<input required value={className} onChange={e => setClassName(e.target.value)} placeholder="Player" /></label>}
        <label>Argumenty (tablica JSON)<textarea required={type === "FUNCTION"} value={args} onChange={e => setArgs(e.target.value)} placeholder="[2, 3]" /></label>
        <label>Argumenty nazwane (obiekt JSON)<textarea value={kwargs} onChange={e => setKwargs(e.target.value)} placeholder={'{"name":"Adam"}'} /></label>
      </>}
      {type === "FUNCTION" && <>
        <label>Sprawdzany efekt<select value={expectation} onChange={e => setExpectation(e.target.value)}><option value="RESULT">Zwrócona wartość</option><option value="EXCEPTION">Oczekiwany wyjątek</option><option value="ARGUMENTS">Tylko stan argumentów po wywołaniu</option></select></label>
        {expectation === "EXCEPTION" ? <label>Oczekiwany wyjątek<input required value={exception} onChange={e => setException(e.target.value)} placeholder="ValueError" /></label> : <>
          {expectation === "RESULT" && <label>Oczekiwany wynik (JSON)<textarea required value={result} onChange={e => setResult(e.target.value)} placeholder="6" /></label>}
          <label>Oczekiwany stan argumentów (tablica JSON)<textarea value={expectedArgs} onChange={e => setExpectedArgs(e.target.value)} placeholder="[[1,2,3]]" /></label>
          <label>Oczekiwany stan argumentów nazwanych (obiekt JSON)<textarea value={expectedKwargs} onChange={e => setExpectedKwargs(e.target.value)} /></label>
          <p>Puste pola pomijają sprawdzenie stanu argumentów. Wpisz [] lub &#123;&#125;, aby oczekiwać pustej kolekcji.</p>
        </>}
      </>}
      {(type === "OUTPUT_NUMBER" || (type === "FUNCTION" && expectation !== "EXCEPTION")) && <ToleranceFields absolute={absoluteTolerance} relative={relativeTolerance} setAbsolute={setAbsoluteTolerance} setRelative={setRelativeTolerance} />}
      {type === "OBJECT" && <><p>Każdy test tworzy nowy obiekt. Kroki wykonują się po kolei na tej samej instancji.</p><ObjectTestFields steps={steps} setSteps={setSteps} /></>}
      {type === "STRUCTURAL" && <>
        <label>Typ reguły<select value={rule} onChange={e => setRule(e.target.value)}>{Object.entries(STRUCTURAL_RULES).map(([key, label]) => <option key={key} value={key}>{label}</option>)}</select></label>
        <label>Wystąpienie konstrukcji<select value={occurrence} onChange={e => setOccurrence(e.target.value)}><option value="REQUIRED">Wymagane wystąpienie</option><option value="FORBIDDEN">Zabronione wystąpienie</option></select></label>
        {needsClass && <label>Nazwa klasy<input required value={className} onChange={e => setClassName(e.target.value)} placeholder="Player" /></label>}
        {needsName && <label>Oczekiwana nazwa<input required value={expected} onChange={e => setExpected(e.target.value)} placeholder={rule === "METHOD_EXISTS" ? "attack" : rule === "USES_INHERITANCE" ? "Animal" : rule === "IMPORTS_MODULE" ? "random" : ""} /></label>}
        {["VARIABLE_EXISTS", "VARIABLE_USED"].includes(rule) && <p>{VARIABLE_RULE_DESCRIPTION}</p>}
        {rule === "CALLS_FUNCTION" && <p>Sama nazwa, np. sort, obejmuje również metody, np. lista.sort(). Nazwa z kropką, np. math.sqrt, wymaga takiej postaci wywołania w kodzie.</p>}
        {rule === "USES_INHERITANCE" && <p>Sprawdzamy bezpośrednie dziedziczenie po nazwie zapisanej w kodzie, np. Animal lub module.Animal.</p>}
        {rule === "IMPORTS_MODULE" && <p>Sprawdzamy import oraz from … import, również z aliasem. Import podmodułu potwierdza także moduł nadrzędny.</p>}
      </>}
      <label>Widoczność<select value={String(hidden)} onChange={e => setHidden(e.target.value === "true")}><option value="false">Publiczny</option><option value="true">Ukryty</option></select></label>
      <div className="test-form-actions"><button className="admin-button primary" type="submit">{busy ? "Zapisywanie…" : "Zapisz test"}</button><button className="admin-button" type="button" onClick={close}>Anuluj</button></div>
    </fieldset>
  </form>;
}
