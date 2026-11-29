export type ObjectStepDraft = {
  kind: "CALL" | "ATTRIBUTE"; name: string; arguments: string; keywordArguments: string;
  expectation: "NONE" | "RESULT" | "EXCEPTION"; expected: string;
  absoluteTolerance: string; relativeTolerance: string;
};
export const newObjectStep = (): ObjectStepDraft => ({ kind: "CALL", name: "", arguments: "[]", keywordArguments: "{}", expectation: "NONE", expected: "", absoluteTolerance: "", relativeTolerance: "" });
export function stepDraft(value: Record<string, unknown>): ObjectStepDraft {
  return { kind: value.kind === "ATTRIBUTE" ? "ATTRIBUTE" : "CALL", name: String(value.name ?? ""),
    arguments: JSON.stringify(value.arguments ?? []), keywordArguments: JSON.stringify(value.keyword_arguments ?? {}),
    expectation: value.expected_exception ? "EXCEPTION" : "expected_result" in value ? "RESULT" : "NONE",
    expected: value.expected_exception ? String(value.expected_exception) : "expected_result" in value ? JSON.stringify(value.expected_result) : "",
    absoluteTolerance: String(value.absolute_tolerance ?? ""), relativeTolerance: String(value.relative_tolerance ?? "") };
}
export function parseArguments(args: string, kwargs: string) {
  const argumentsValue: unknown = JSON.parse(args || "[]");
  const keywordValue: unknown = JSON.parse(kwargs || "{}");
  if (!Array.isArray(argumentsValue) || keywordValue === null || Array.isArray(keywordValue) || typeof keywordValue !== "object") throw new Error("Argumenty muszą być tablicą JSON, a argumenty nazwane obiektem JSON.");
  return { arguments: argumentsValue, ...(kwargs ? { keyword_arguments: keywordValue } : {}) };
}
export function toleranceConfig(absolute: string, relative: string): Record<string, number> {
  const result: Record<string, number> = {};
  for (const [key, value] of [["absolute_tolerance", absolute], ["relative_tolerance", relative]]) {
    if (value !== "") {
      const number = Number(value);
      if (!value.trim() || !Number.isFinite(number) || number < 0) throw new Error("Tolerancja musi być nieujemną, skończoną liczbą.");
      result[key] = number;
    }
  }
  return result;
}
export function parseSteps(steps: ObjectStepDraft[]) {
  if (!steps.length) throw new Error("Dodaj co najmniej jeden krok testu obiektu.");
  return steps.map((step, index) => {
    if (!step.name.trim()) throw new Error(`Podaj nazwę w kroku ${index + 1}.`);
    const data: Record<string, unknown> = { kind: step.kind, name: step.name.trim() };
    if (step.kind === "CALL") Object.assign(data, parseArguments(step.arguments, step.keywordArguments));
    if (step.kind === "ATTRIBUTE" || step.expectation === "RESULT") data.expected_result = JSON.parse(step.expected);
    else if (step.expectation === "EXCEPTION") {
      if (!step.expected.trim()) throw new Error("Podaj nazwę oczekiwanego wyjątku.");
      data.expected_exception = step.expected.trim();
    }
    return { ...data, ...toleranceConfig(step.absoluteTolerance, step.relativeTolerance) };
  });
}
export function ToleranceFields({ absolute, relative, setAbsolute, setRelative }: { absolute: string; relative: string; setAbsolute: (value: string) => void; setRelative: (value: string) => void }) {
  return <><label>Tolerancja bezwzględna<input type="number" min="0" step="any" value={absolute} onChange={e => setAbsolute(e.target.value)} placeholder="0" /></label><label>Tolerancja względna<input type="number" min="0" step="any" value={relative} onChange={e => setRelative(e.target.value)} placeholder="0" /></label><p>Wyniki liczbowe są zgodne, gdy różnica nie przekracza większej z wartości: tolerancji bezwzględnej lub tolerancji względnej pomnożonej przez większy moduł porównywanych liczb. Puste pola oznaczają 0.</p></>;
}
export default function ObjectTestFields({ steps, setSteps }: { steps: ObjectStepDraft[]; setSteps: (steps: ObjectStepDraft[]) => void }) {
  function update(index: number, data: Partial<ObjectStepDraft>) { setSteps(steps.map((step, i) => i === index ? { ...step, ...data } : step)); }
  return <div>{steps.map((step, index) => <fieldset className="object-test-step" key={index} aria-label={`Krok obiektu ${index + 1}`}>
    <legend>Krok {index + 1}</legend>
    <label>Operacja<select value={step.kind} onChange={e => update(index, { kind: e.target.value as ObjectStepDraft["kind"] })}><option value="CALL">Wywołaj metodę</option><option value="ATTRIBUTE">Sprawdź atrybut</option></select></label>
    <label>{step.kind === "CALL" ? "Nazwa metody" : "Nazwa atrybutu"}<input required value={step.name} onChange={e => update(index, { name: e.target.value })} /></label>
    {step.kind === "CALL" && <><label>Argumenty metody (tablica JSON)<textarea value={step.arguments} onChange={e => update(index, { arguments: e.target.value })} /></label><label>Argumenty nazwane metody (obiekt JSON)<textarea value={step.keywordArguments} onChange={e => update(index, { keywordArguments: e.target.value })} /></label><label>Sprawdzenie wyniku metody<select value={step.expectation} onChange={e => update(index, { expectation: e.target.value as ObjectStepDraft["expectation"], expected: "" })}><option value="NONE">Tylko poprawne wykonanie</option><option value="RESULT">Zwrócona wartość</option><option value="EXCEPTION">Oczekiwany wyjątek</option></select></label></>}
    {(step.kind === "ATTRIBUTE" || step.expectation !== "NONE") && <label>{step.kind === "CALL" && step.expectation === "EXCEPTION" ? "Oczekiwany wyjątek metody" : "Oczekiwana wartość kroku (JSON)"}<textarea required value={step.expected} onChange={e => update(index, { expected: e.target.value })} /></label>}
    {(step.kind === "ATTRIBUTE" || step.expectation === "RESULT") && <ToleranceFields absolute={step.absoluteTolerance} relative={step.relativeTolerance} setAbsolute={value => update(index, { absoluteTolerance: value })} setRelative={value => update(index, { relativeTolerance: value })} />}
    <button type="button" className="admin-button" disabled={index === 0} onClick={() => { const next = [...steps]; [next[index - 1], next[index]] = [next[index], next[index - 1]]; setSteps(next); }}>Przesuń krok w górę</button>
    <button type="button" className="admin-button" onClick={() => setSteps(steps.filter((_, i) => i !== index))}>Usuń krok</button>
  </fieldset>)}<button type="button" className="admin-button" disabled={steps.length >= 50} onClick={() => setSteps([...steps, newObjectStep()])}>Dodaj krok obiektu</button></div>;
}
