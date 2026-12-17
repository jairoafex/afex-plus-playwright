import type { QuoteScenario } from "../types/scenario.types";
import { agent, base } from "./scenario-defaults";

/**
 * Recaudación con GetNet (C-F06). El pago exige una terminal real: el test llega hasta «Recaudar» y espera a que UNA PERSONA
 * pague en la terminal (ver `GETNET_POLICY`). Cada corrida crea un giro real: avisar a quien opera la terminal antes de lanzarla.
 */
export const GETNET_SCENARIOS: QuoteScenario[] = [
  {
    ...base,
    country: "Perú",
    city: "Lima",
    method: "Efectivo",
    ...agent("BC", ["Banco De Credito Bcp", "Efectivo"]),
    id: "CP038",
    name: "Recaudación con GetNet (terminal)",
    pruebasId: "C-F06",
    esperado: "Cargo mostrado = monto enviado a la terminal = ACW = DTE = voucher",
    amount: "55",
    collectForm: "GETNET",
  },
];
