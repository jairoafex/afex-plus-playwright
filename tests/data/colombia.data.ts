import type { MethodPayment } from "../types/feelookup.types";
import type { GiroScenario, QuoteScenario } from "../types/scenario.types";
import { agent, base, DESCUENTO1 } from "./scenario-defaults";

/** Escenarios del cotizador de Colombia (AGR-13030): Banco W, efectivo. Los ejecuta scenarioFlow. */
const colombia = { country: "Colombia", city: "Bogota", method: "Efectivo" as MethodPayment };
const FP = agent("FP", ["Banco W", "Efectivo"], {
  selects: { receiverIdType: "Cédula de Ciudadanía" },
  inputs: { receiverIdCode: "1020304050", recipientPhone: "573101234567" },
});

/** Efectivo con MoneyGram y monto bajo fijo (CO-M01): 20 USD a Bogotá, tarifa 18 USD. Formulario: nombre, apellidos y `fraudConsent`. */
export const COLOMBIA_MONEYGRAM: GiroScenario[] = [
  {
    ...colombia, id: "CO-M01", name: "Crear giro MoneyGram efectivo con monto bajo (20 USD) a Bogotá",
    includeFee: false, collectAction: "EXCHANGE", amountType: "Enviar", amount: "20",
    rowFilter: ["Moneygram", "Efectivo"], beneficiary: { checks: ["fraudConsent"] },
  },
];

export const COLOMBIA_SCENARIOS: QuoteScenario[] = [
  {
    ...base, ...colombia, ...FP,
    id: "CP009", name: "Cotización recibe COP - cifra grande",
    pruebasId: "C-Q09", esperado: "Monto a recibir exacto (cifra grande)", expect: { receive: 251000 },
    amountType: "Recibir", amount: "251000", amountCurrency: "COP",
  },
  {
    ...base, ...colombia, ...FP,
    id: "CP016", name: "DESCUENTO1 - recibe moneda local",
    pruebasId: "C-P05", esperado: "Monto a recibir exacto; tarifa con descuento", promo: DESCUENTO1, expect: { receive: 301000 },
    amountType: "Recibir", amount: "301000", amountCurrency: "COP", promocode: "DESCUENTO1",
  },
  {
    ...base, ...colombia, ...FP,
    id: "CP045b", name: "Pagador con tarifa incluida en moneda local - Banco W",
    pruebasId: "C-B04", esperado: "Monto a recibir exacto",
    amount: "54", includeFee: true,
  },
];
