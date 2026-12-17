import type { AmountType, Currency } from "../types/feelookup.types";
import type { AgentCode, BeneficiaryForm, GiroScenario, QuoteScenario } from "../types/scenario.types";
import { env } from "../../utils/config/env";
import { seededInt } from "../../utils/helpers/seed.helper";
import { AGENTS } from "./agents.data";
import { AMOUNT_RANGES } from "./common.data";
import { recaudacionTag, slug } from "./flow-taxonomy";

/** Piezas comunes de los escenarios del cotizador (los datos de cada país viven en <país>.data.ts). */

export const DESCUENTO1 = { kind: "fixed", value: 1 } as const;
export const DESCUENTO5 = { kind: "fixed", value: 5 } as const;
export const COSTO01 = { kind: "percent", value: 100 } as const;
/** Descuento porcentual (≠ 100 %): el % exacto se toma de la cotización. */
export const GIROCLUB2 = { kind: "percent" } as const;

/** Base común: cobro en efectivo CLP con «Vender y Registrar Giro», sin tarifa incluida ni promocode. */
export const base = {
  includeFee: false,
  amountCurrency: "USD",
  amountType: "Enviar" as AmountType,
  collectAction: "EXCHANGE" as const,
  collectCurrency: "CLP" as const,
};

/** Parte «agente» de un escenario: fila de la cotización a elegir y formulario de su beneficiario. */
export function agent(
  code: AgentCode,
  rowFilter: string[],
  beneficiary: BeneficiaryForm = {}
): Pick<QuoteScenario, "agentCode" | "agentName" | "rowFilter" | "beneficiary"> {
  return { agentCode: code, agentName: AGENTS[code].name, rowFilter, beneficiary };
}

/**
 * Monto del escenario cuando no es fijo: un entero dentro del rango de la moneda (`AMOUNT_RANGES`), sorteado con la semilla de la
 * corrida y el id del escenario (mismo SEED e id, mismo monto). `TEST_AMOUNT` lo fija para todos, como siempre.
 */
export function randomAmount(id: string, currency: Currency): string {
  if (env.testAmount) return env.testAmount;
  const [min, max] = AMOUNT_RANGES[currency];
  return String(seededInt(`${id}:monto`, min, max));
}

/**
 * Detalles de `test()` de un giro por datos sin reporte de montos: el tag con su id (`@ve-d01`), el de su recaudación (`@rec-efectivo`…), los `tags` extra del escenario y la anotación `scenario`,
 * que da nombre estable a su carpeta de evidencia. Los demás tags (país, agente, método) los aporta el `describe` del spec.
 */
export function giroOptions(sc: Pick<GiroScenario, "id" | "tags" | "collectForm">): { tag: string[]; annotation: { type: string; description: string }[] } {
  return { tag: [`@${sc.id.toLowerCase()}`, `@${recaudacionTag(sc.collectForm)}`, ...(sc.tags ?? []).map((t) => `@${t}`)], annotation: [{ type: "scenario", description: sc.id }] };
}

/**
 * Detalles de `test()` de un escenario: tags (agente, método, recaudación, wallet, promocode y `@regression` si aplican, e id como `@cp042`)
 * y anotaciones que lee el reporte consolidado. Los tags del país y de la tarea los aporta el `describe` del spec.
 */
export function scenarioOptions(sc: QuoteScenario): { tag: string[]; annotation: { type: string; description: string }[] } {
  // Envío: una sola forma. Una fila de wallet manda aunque el cotizador la liste bajo «Depósito».
  const wallet = sc.rowFilter.some((text) => /wallet/i.test(text));
  const tag = [`@${AGENTS[sc.agentCode].tag}`, `@${wallet ? "wallet" : slug(sc.method)}`, `@${recaudacionTag(sc.collectForm)}`, `@${sc.id.toLowerCase()}`];
  if (sc.promocode) tag.push(`@promo-${sc.promocode.toLowerCase()}`);
  if (sc.regression) tag.push("@regression");
  const annotation = [{ type: "scenario", description: sc.id }];
  if (sc.pruebasId) annotation.push({ type: "pruebas", description: sc.pruebasId });
  if (sc.esperado) annotation.push({ type: "esperado", description: sc.esperado });
  return { tag, annotation };
}
