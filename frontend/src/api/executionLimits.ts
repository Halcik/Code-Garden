export function executionLimitMessage(response: Response): string {
  const retry = Number(response.headers.get("Retry-After"));
  return Number.isSafeInteger(retry) && retry > 0
    ? `Osiągnięto limit wykonywania kodu. Spróbuj ponownie za ${retry} s.`
    : "Osiągnięto limit wykonywania kodu. Spróbuj ponownie za chwilę.";
}
