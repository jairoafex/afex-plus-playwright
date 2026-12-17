/** Texto sin tildes, en minúsculas y con espacios simples: así «Depósito» y «DEPOSITO» coinciden. */
export function normalizeText(text: string): string {
  return text.normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/\s+/g, " ").toLowerCase();
}

/**
 * ¿La fila de la tabla de cotizaciones cumple los filtros? Debe contener TODOS los textos normales y NINGUNO de los que empiezan
 * con «!» (p. ej. `["Afex Pay", "Depósito", "!Wallet"]`: la fila de depósito, no la de Afex Pay Wallet). Sin distinguir
 * mayúsculas ni tildes.
 */
export function rowMatchesFilters(rowText: string, filters: string[]): boolean {
  const row = normalizeText(rowText);
  const wanted = filters.filter((f) => !f.startsWith("!")).map(normalizeText);
  const excluded = filters.filter((f) => f.startsWith("!")).map((f) => normalizeText(f.slice(1)));
  return wanted.every((w) => row.includes(w)) && !excluded.some((x) => row.includes(x));
}
