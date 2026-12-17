import type { MethodPayment } from "../types/feelookup.types";
import type { GiroScenario, QuoteScenario } from "../types/scenario.types";
import { agent, base, COSTO01, DESCUENTO1, DESCUENTO5 } from "./scenario-defaults";

/** Escenarios del cotizador de Ecuador (AGR-13030): Banco de Guayaquil y Delgado Travel, efectivo. Los ejecuta scenarioFlow. */

/** Cédula ecuatoriana válida (módulo 10) a partir de 9 dígitos base. */
function ecuadorCedula(base9: string): string {
  const sum = [...base9].reduce((acc, ch, i) => {
    let n = Number(ch) * (i % 2 === 0 ? 2 : 1);
    if (n > 9) n -= 9;
    return acc + n;
  }, 0);
  return base9 + String((10 - (sum % 10)) % 10);
}

const ecuadorGY = { country: "Ecuador", city: "Guayaquil", method: "Efectivo" as MethodPayment };
const ecuadorDC = { country: "Ecuador", city: "Quito", method: "Efectivo" as MethodPayment };
const GY = agent("GY", ["Guayaquil", "Efectivo"], {
  selects: { receiverIdType: "PASAPORTE" },
  inputs: { receiverIdCode: "A1234567", recipientPhone: "593987654321" },
});
const DC = agent("DC", ["Delgado", "Efectivo"], {
  selects: { receiverIdType: "DNI" },
  inputs: { receiverIdCode: ecuadorCedula("171234567"), recipientPhone: "593987654321", recipientAddress: "Av. Amazonas 123, Quito" },
});

/** Efectivo con MoneyGram y monto bajo fijo (EC-M01): 20 USD a Guayaquil, tarifa 18 USD. Formulario: nombre, apellidos y `fraudConsent`. */
export const ECUADOR_MONEYGRAM: GiroScenario[] = [
  {
    ...ecuadorGY, id: "EC-M01", name: "Crear giro MoneyGram efectivo con monto bajo (20 USD) a Guayaquil",
    includeFee: false, collectAction: "EXCHANGE", amountType: "Enviar", amount: "20",
    rowFilter: ["Moneygram", "Efectivo"], beneficiary: { checks: ["fraudConsent"] },
  },
];

export const ECUADOR_SCENARIOS: QuoteScenario[] = [
  {
    ...base, ...ecuadorGY, ...GY,
    id: "CP002", name: "Cotización envía USD - tarifa incluida",
    pruebasId: "C-Q02", esperado: "Giro = 101 − tarifa; total = 101 USD", expect: { totalUsd: 101 },
    amount: "101", includeFee: true,
  },
  {
    ...base, ...ecuadorGY, ...GY,
    id: "CP013", name: "DESCUENTO1 - envía USD - tarifa incluida",
    pruebasId: "C-P02", esperado: "Giro = 39 − tarifa cobrada; total = 39 USD", promo: DESCUENTO1, expect: { totalUsd: 39 },
    amount: "39", includeFee: true, promocode: "DESCUENTO1",
  },
  {
    ...base, ...ecuadorDC, ...DC,
    id: "CP017", name: "COSTO01 - envía USD - tarifa no incluida",
    pruebasId: "C-P06", esperado: "Tarifa cobrada 0; total = giro; DTE sin exento ni afecto", promo: COSTO01, expect: { fee: 0, totalUsd: 24 },
    amount: "24", promocode: "COSTO01",
  },
  {
    ...base, ...ecuadorDC, ...DC,
    id: "CP018", name: "COSTO01 - envía USD - tarifa incluida",
    pruebasId: "C-P07", esperado: "Giro = 25 USD; tarifa 0", promo: COSTO01, expect: { fee: 0, giroUsd: 25 },
    amount: "25", includeFee: true, promocode: "COSTO01",
  },
  {
    ...base, ...ecuadorDC, ...DC,
    id: "CP021", name: "DESCUENTO5 - envía USD - tarifa no incluida",
    pruebasId: "C-P10", esperado: "Tarifa cobrada 0; excedente 2,50 USD descontado; recaudado = giro − excedente", promo: DESCUENTO5, expect: { fee: 0 },
    amount: "22", promocode: "DESCUENTO5",
  },
  {
    ...base, ...ecuadorDC, ...DC,
    id: "CP022", name: "DESCUENTO5 - envía USD - tarifa incluida",
    pruebasId: "C-P11", esperado: "Igual que C-P10, con tarifa incluida", promo: DESCUENTO5, expect: { fee: 0 },
    amount: "23", includeFee: true, promocode: "DESCUENTO5",
  },
  {
    ...base, ...ecuadorDC, ...DC,
    id: "CP023a", name: "DESCUENTO5 - envía CLP - sin «Incluir tarifa»",
    pruebasId: "C-P12", esperado: "Excedente en CLP descontado; recaudado igual en toda la cadena", promo: DESCUENTO5, expect: { fee: 0 },
    amount: "21000", amountCurrency: "CLP", sendCurrency: "CLP", promocode: "DESCUENTO5",
  },
  {
    ...base, ...ecuadorDC, ...DC,
    id: "CP023b", name: "DESCUENTO5 - envía CLP - con «Incluir tarifa»",
    pruebasId: "C-P12", esperado: "Excedente en CLP descontado; recaudado igual en toda la cadena", promo: DESCUENTO5, expect: { fee: 0 },
    amount: "21000", amountCurrency: "CLP", sendCurrency: "CLP", includeFee: true, promocode: "DESCUENTO5",
  },
  {
    ...base, ...ecuadorGY, ...GY,
    id: "CP026", name: "DESCUENTO5 con excedente de centavos (borde)",
    pruebasId: "C-P15", esperado: "Excedente 0,02 USD descontado: recaudado 165,98 USD en pantalla, caja, ACW y comprobante", promo: DESCUENTO5, expect: { fee: 0 },
    amount: "166", promocode: "DESCUENTO5",
  },
  {
    // En USD el cotizador solo admite enteros; cotizando 166.170 CLP (TC 997) se obtiene el giro de 166,67 USD con tarifa 5,00 = DESCUENTO5.
    ...base, ...ecuadorGY, ...GY,
    id: "CP025", name: "DESCUENTO5 igual a la tarifa (borde) - envía CLP",
    pruebasId: "C-P14", esperado: "Tarifa 0 sin excedente (como COSTO01)", promo: DESCUENTO5,
    expect: { fee: 0, giroUsd: 166.67, collectedClp: 166170 },
    amount: "166170", amountCurrency: "CLP", sendCurrency: "CLP", promocode: "DESCUENTO5",
  },
];
