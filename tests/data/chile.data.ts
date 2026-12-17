import type { MethodPayment } from "../types/feelookup.types";
import type { QuoteScenario } from "../types/scenario.types";
import { agent, base, COSTO01, DESCUENTO1, DESCUENTO5, GIROCLUB2 } from "./scenario-defaults";

/**
 * Giros nacionales (PRUEBAS.md §3.11, C-N01 a C-N08): Chile, envía y recibe CLP, «Afex Giros Matriz» (Casa Matriz, AF) con tarifa de pliego de 4.000 CLP.
 * Los esperados son los del plan (TC 997): giro · tarifa · total · recibe. C-N09 (revisión de punta a punta en ACW) es manual.
 * En efectivo la recaudación de Chile solo ofrece «Registrar giro» (no hay «Vender y Registrar Giro»: no hay venta de divisas), por eso `collectAction: "REGISTER"`;
 * C-N08 (tarjeta) no está aquí: con Chile en CLP la app muestra «Recaudaciones giros CLP por transbank en ACW… continuarán operando en ACW» y no deja cobrar con
 * Transbank en AFEX+ (observado el 2026-12-03 en ZB60083564 y ZB60083565); se cobra en ACW (ver `scripts/evidence-report/notAutomated.ts`).
 */
const chile = { country: "Chile", city: "Santiago", method: "Efectivo" as MethodPayment, amountCurrency: "CLP", sendCurrency: "CLP" as const, collectAction: "REGISTER" as const };
const AF = agent("AF", ["Afex Giros Matriz", "Efectivo"]);

function nacional(id: string, name: string, pruebasId: string, esperado: string, amount: string, includeFee: boolean, extra: Partial<QuoteScenario> = {}): QuoteScenario {
  return { ...base, ...chile, ...AF, id, name, pruebasId, esperado, amount, includeFee, ...extra };
}

export const CHILE_SCENARIOS: QuoteScenario[] = [
  nacional("CL01", "Chile 33.000 CLP - tarifa no incluida", "C-N01", "Giro 33.000 · tarifa 4.000 · total 37.000 · recibe 33.000", "33000", false, { expect: { receive: 33000, collectedClp: 37000 } }),
  nacional("CL02", "Chile 33.000 CLP - tarifa incluida", "C-N02", "Giro 29.000 · tarifa 4.000 · total 33.000 · recibe 29.000", "33000", true, { expect: { receive: 29000, collectedClp: 33000 } }),
  nacional("CL03a", "Chile 12.345 CLP (no exacto en USD) - tarifa no incluida", "C-N03", "Giro 12.345 · tarifa 4.000 · total 16.345 · recibe 12.345", "12345", false, { expect: { receive: 12345, collectedClp: 16345 } }),
  nacional("CL03b", "Chile 12.345 CLP (no exacto en USD) - tarifa incluida", "C-N03", "Giro 8.345 · tarifa 4.000 · total 12.345 · recibe 8.345", "12345", true, { expect: { receive: 8345, collectedClp: 12345 } }),
  nacional("CL04a", "Chile DESCUENTO1 - tarifa no incluida", "C-N04", "Tarifa 3.003 (4.000 − 997); total 36.003", "33000", false, { promo: DESCUENTO1, promocode: "DESCUENTO1", expect: { collectedClp: 36003 } }),
  nacional("CL04b", "Chile DESCUENTO1 - tarifa incluida", "C-N04", "Tarifa 3.003; total 33.000", "33000", true, { promo: DESCUENTO1, promocode: "DESCUENTO1", expect: { collectedClp: 33000 } }),
  nacional("CL05a", "Chile GIROCLUB2 - tarifa no incluida", "C-N05", "Tarifa 3.000 (4.000 − 25 %); total 36.000", "33000", false, { promo: GIROCLUB2, promocode: "GIROCLUB2", expect: { collectedClp: 36000 } }),
  nacional("CL05b", "Chile GIROCLUB2 - tarifa incluida", "C-N05", "Tarifa 3.000; total 33.000", "33000", true, { promo: GIROCLUB2, promocode: "GIROCLUB2", expect: { collectedClp: 33000 } }),
  nacional("CL06a", "Chile DESCUENTO5 (5 USD = 4.985 > tarifa) - tarifa no incluida", "C-N06", "Tarifa 0; excedente 985; total 32.015", "33000", false, { promo: DESCUENTO5, promocode: "DESCUENTO5", expect: { collectedClp: 32015 } }),
  nacional("CL06b", "Chile DESCUENTO5 (5 USD = 4.985 > tarifa) - tarifa incluida", "C-N06", "Tarifa 0; excedente 985; total 28.015 (giro 29.000: confirmar con negocio)", "33000", true, { promo: DESCUENTO5, promocode: "DESCUENTO5", expect: { collectedClp: 28015 } }),
  nacional("CL07a", "Chile COSTO01 - tarifa no incluida", "C-N07", "Tarifa 0; total = giro", "33000", false, { promo: COSTO01, promocode: "COSTO01", expect: { collectedClp: 33000 } }),
  nacional("CL07b", "Chile COSTO01 - tarifa incluida", "C-N07", "Tarifa 0; total = giro", "33000", true, { promo: COSTO01, promocode: "COSTO01", expect: { collectedClp: 33000 } }),
];
