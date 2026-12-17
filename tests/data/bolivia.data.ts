import type { MethodPayment } from "../types/feelookup.types";
import type { QuoteScenario } from "../types/scenario.types";
import { agent, base } from "./scenario-defaults";

/** Escenarios del cotizador de Bolivia (AGR-13030): Banco Ganadero, efectivo (retiro en ventanilla). Los ejecuta scenarioFlow. */
const bolivia = { country: "Bolivia", city: "La paz", method: "Efectivo" as MethodPayment };
const BG = agent("BG", ["Ganadero", "Efectivo"], {
  selects: { receiverBankCode: "BANCO GANADERO" },
  inputs: { receiverPhoneNumber: "59171234567", senderPhoneNumber: "56967866500" },
});

export const BOLIVIA_SCENARIOS: QuoteScenario[] = [
  {
    ...base, ...bolivia, ...BG,
    id: "CP008", name: "Cotización recibe BOB",
    pruebasId: "C-Q08", esperado: "Monto a recibir exacto", expect: { receive: 334 },
    amountType: "Recibir", amount: "334", amountCurrency: "BOB",
  },
  {
    ...base, ...bolivia, ...BG,
    id: "CP045a", name: "Pagador con tarifa incluida en moneda local - Banco Ganadero",
    pruebasId: "C-B04", esperado: "Monto a recibir exacto",
    amount: "49", includeFee: true,
  },
];
