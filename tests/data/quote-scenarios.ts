import type { QuoteScenario } from "../types/scenario.types";
import { BOLIVIA_SCENARIOS } from "./bolivia.data";
import { CHILE_SCENARIOS } from "./chile.data";
import { ALTO_MONTO_SCENARIOS } from "./alto-monto.data";
import { COLOMBIA_SCENARIOS } from "./colombia.data";
import { ECUADOR_SCENARIOS } from "./ecuador.data";
import { GETNET_SCENARIOS } from "./getnet.data";
import { PERU_SCENARIOS } from "./peru.data";
import { TRANSFERENCIA_SCENARIOS } from "./transferencia.data";
import { VENEZUELA_SCENARIOS } from "./venezuela.data";

/**
 * Todos los escenarios del cotizador (AGR-13030) reunidos desde los datos de cada país.
 * Los specs usan los de su país; el reporte consolidado (`npm run report:agr-13030`) usa este conjunto.
 * Incluye los montos altos (`alto-monto.data.ts`), GetNet (`getnet.data.ts`, el pago lo hace una persona en la terminal) y la transferencia
 * bancaria (`transferencia.data.ts`, se completa en SVT).
 */
const byId = (a: QuoteScenario, b: QuoteScenario): number => a.id.localeCompare(b.id, "en", { numeric: true });

export const QUOTE_SCENARIOS: QuoteScenario[] = [
  ...PERU_SCENARIOS,
  ...ECUADOR_SCENARIOS,
  ...BOLIVIA_SCENARIOS,
  ...COLOMBIA_SCENARIOS,
  ...CHILE_SCENARIOS,
  ...ALTO_MONTO_SCENARIOS,
  ...GETNET_SCENARIOS,
  ...TRANSFERENCIA_SCENARIOS,
  ...VENEZUELA_SCENARIOS,
].sort(byId);

export const SCENARIOS: Record<string, QuoteScenario> = Object.fromEntries(QUOTE_SCENARIOS.map((sc) => [sc.id, sc]));

if (Object.keys(SCENARIOS).length !== QUOTE_SCENARIOS.length) {
  throw new Error("IDs de escenario duplicados en tests/data/<país>.data.ts");
}
