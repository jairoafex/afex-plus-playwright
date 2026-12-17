import type { QuoteScenario } from "../types/scenario.types";
import { CLIENT_ALTO_MONTO } from "./common.data";
import { agent, base } from "./scenario-defaults";

/**
 * Montos altos (> 3.000 USD): el cotizador solo ofrece MoneyGram y el `create` exige Cumplimiento
 * (reglas CSAO-ACCUMULATED_AMOUNT y CRC-RESTRICTED). El flujo completa origen de fondos, propósito y relación,
 * solicita la autorización y espera a que una persona apruebe la tarea (ver `GiroScenario.compliance`).
 */
const moneygram = {
  ...base,
  method: "Efectivo",
  amount: "3500",
  client: CLIENT_ALTO_MONTO,
  // Formulario de MoneyGram: ocupación del remitente y términos de seguridad
  ...agent("MG", ["Moneygram", "Efectivo"], { selects: { senderOccupation: "Sector administrativo" }, checks: ["fraudConsent"] }),
  // «Registrar giro» (USD): evita el cambio de moneda, cuyo confirm suele cortarse a los ~29 s (PRUEBAS.md §1.4)
  collectAction: "REGISTER",
  collectCurrency: "USD",
  compliance: { source: "Sueldo o pensión", purpose: "Ayuda familiar", relationship: "Amigo cercano", optional: true },
  pruebasId: "Monto alto",
  esperado: "El giro de monto alto pasa por Cumplimiento y la cadena de montos cuadra; MoneyGram cotiza afuera, así que el giro queda con respaldo (C-RS03)",
} satisfies Partial<QuoteScenario>;

export const ALTO_MONTO_SCENARIOS: QuoteScenario[] = [
  { ...moneygram, id: "AM01", name: "3.500 USD a Colombia con MoneyGram y Cumplimiento", country: "Colombia", city: "Bogota" },
  { ...moneygram, id: "AM02", name: "3.500 USD a Bolivia con MoneyGram y Cumplimiento", country: "Bolivia", city: "La paz" },
];
