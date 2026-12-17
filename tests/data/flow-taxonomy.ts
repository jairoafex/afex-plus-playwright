import type { CollectForm } from "../types/scenario.types";
import { AGENTS } from "./agents.data";
import { SEPA_EUR_VALIDATION_COUNTRIES } from "./sepa-eur-validation.data";
import { EU_BENEFICIARIES } from "./terrapay-europe.data";

/**
 * Vocabulario único para identificar un flujo por sus cuatro dimensiones. Cada test de giro lleva exactamente un tag de cada una
 * (`npm run suite:find -- --flujos` las muestra y `--check` lo exige; `npm run check` lo corre):
 *
 *   destino      país de destino                          @peru  @ecuador  @espana …
 *   agente       agente pagador                           @bcp  @moneygram  @terrapay …
 *   envío        cómo recibe el beneficiario              @efectivo  @deposito  @wallet
 *   recaudación  cómo paga el cliente en caja             @rec-efectivo  @rec-tbk-credito  @rec-tbk-debito  @rec-getnet  @rec-transferencia
 *
 * Las ejecuciones combinan las dimensiones: `npm run tags -- peru bcp efectivo rec-tbk-debito`. La región (`@europa`) y los demás tags
 * (id del caso, ticket, promocode, `@giro`, `@quote`…) son adicionales y no cuentan como dimensión.
 */
export const slug = (value: string): string =>
  value.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/(^-|-$)/g, "");

/** Tag de recaudación de un escenario (sin `collectForm` = efectivo). El prefijo `rec-` evita chocar con `@efectivo` (envío). */
export const RECAUDACION_TAG: Record<CollectForm, string> = {
  CASH: "rec-efectivo",
  TBK_CREDIT: "rec-tbk-credito",
  TBK_DEBIT: "rec-tbk-debito",
  GETNET: "rec-getnet",
  WIRE_TRANSFER: "rec-transferencia",
};
export const recaudacionTag = (form?: CollectForm): string => RECAUDACION_TAG[form ?? "CASH"];

/** Dimensiones y sus tags válidos (sin `@`); los países de Europa salen de los datos de SEPA y Terrapay. */
export const FLOW_DIMENSIONS = {
  destino: [
    "peru", "ecuador", "bolivia", "colombia", "venezuela", "chile",
    ...new Set([
      ...SEPA_EUR_VALIDATION_COUNTRIES.map((c) => slug(c.countryName)),
      ...Object.values(EU_BENEFICIARIES).flat().map((b) => slug(b.countryName)),
    ]),
  ],
  agente: [...new Set([...Object.values(AGENTS).map((a) => a.tag), "yape", "afexpay", "terrapay"])],
  envio: ["efectivo", "deposito", "wallet"],
  recaudacion: Object.values(RECAUDACION_TAG),
} as const;

export type FlowDimension = keyof typeof FLOW_DIMENSIONS;
