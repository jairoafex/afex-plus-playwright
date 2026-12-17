import type { QuoteScenario } from "../types/scenario.types";
import { agent, base, DESCUENTO1, DESCUENTO5 } from "./scenario-defaults";

/**
 * Recaudación por transferencia bancaria (C-F08, «a verificar»): el giro queda PRE-GIRO con los datos bancarios y se completa
 * al aceptar la transferencia en «Transferencias» (SVT). El test hace todo solo, sin intervención humana.
 */
export const TRANSFERENCIA_SCENARIOS: QuoteScenario[] = [
  {
    ...base,
    country: "Perú",
    city: "Lima",
    method: "Efectivo",
    ...agent("BC", ["Banco De Credito Bcp", "Efectivo"]),
    id: "CP040",
    name: "Recaudación con transferencia bancaria (a verificar)",
    pruebasId: "C-F08",
    esperado: "El monto a verificar es igual al recaudado cotizado",
    amount: "18",
    collectForm: "WIRE_TRANSFER",
  },
  {
    // A pedido del desarrollador (2026-12-03): el cierre por SVT lo hace la DLL de ACW, que aún no copia los montos de Giros
    // (EsRespaldo = 1); con un monto en CLP sin tarifa incluida se mide el impacto en la venta y la boleta.
    ...base,
    country: "Perú",
    city: "Lima",
    method: "Efectivo",
    ...agent("BC", ["Banco De Credito Bcp", "Efectivo"]),
    id: "CP040b",
    name: "Recaudación con transferencia bancaria - envía CLP, tarifa no incluida",
    pruebasId: "C-F08",
    esperado: "El monto a verificar es igual al recaudado cotizado (33.000 CLP + tarifa)",
    amount: "33000",
    amountCurrency: "CLP",
    sendCurrency: "CLP",
    collectForm: "WIRE_TRANSFER",
  },
  {
    // C-F12: SVT cerrado con DESCUENTO5 y excedente (tarifa < 5 USD). Observado el 2026-12-03: con excedente el servicio `collect` solo ofrece HITES-PUSH, GETNET y EFECTIVO
    // (sin TRANSFERENCIA ni TRANSBANK), con 14.456 y con 21.436 CLP; con DESCUENTO1 (sin excedente) sí. El test falla donde la UI no ofrece «Transferencia bancaria»:
    // es un hallazgo por confirmar con el desarrollador, no un error del test.
    ...base,
    country: "Perú",
    city: "Lima",
    method: "Efectivo",
    ...agent("BC", ["Banco De Credito Bcp", "Efectivo"]),
    id: "CP040c",
    name: "Recaudación con transferencia bancaria - DESCUENTO5 con excedente",
    pruebasId: "C-F12",
    esperado: "Tarifa cobrada 0; la venta en ACW = MontoRecaudacion (descuenta el excedente)",
    promo: DESCUENTO5,
    expect: { fee: 0 },
    amount: "18",
    promocode: "DESCUENTO5",
    collectForm: "WIRE_TRANSFER",
  },
  {
    // Transferencia con un promocode menor que la tarifa (sin excedente): contrapunto de CP040c y de CP040 (sin promocode).
    ...base,
    country: "Perú",
    city: "Lima",
    method: "Efectivo",
    ...agent("BC", ["Banco De Credito Bcp", "Efectivo"]),
    id: "CP040d",
    name: "Recaudación con transferencia bancaria - DESCUENTO1",
    pruebasId: "C-F12",
    esperado: "Tarifa cobrada = tarifa − 1; el monto a verificar es igual al recaudado cotizado",
    promo: DESCUENTO1,
    amount: "18",
    promocode: "DESCUENTO1",
    collectForm: "WIRE_TRANSFER",
  },
];
