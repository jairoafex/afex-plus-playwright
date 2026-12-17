import type { AmountType, CurrencySelect, MethodPayment } from "./feelookup.types";

/** Campos extra del formulario «Nuevo beneficiario». Las llaves son el id sin el prefijo `form_item_`. */
export interface BeneficiaryForm {
  inputs?: Record<string, string>;
  selects?: Record<string, string>;
  /** Selectores con buscador (listas largas, p. ej. bancos): se escribe el texto para filtrar antes de elegir la opción. Se llenan después de `inputs`. */
  searchSelects?: Record<string, string>;
  /** Casillas a marcar (declaraciones, p. ej. `fraudConsent` de MoneyGram). */
  checks?: string[];
}

/** Acción de recaudación en efectivo: EXCHANGE = «Vender y Registrar Giro» (CLP); REGISTER = «Registrar giro» (USD). */
export type CollectAction = "EXCHANGE" | "REGISTER";

/**
 * Forma de recaudación: efectivo (por defecto), Transbank con tarjeta de crédito / débito o GetNet (siempre EXCHANGE, en CLP).
 * GetNet exige una terminal real: una persona paga mientras el test espera (`GETNET_POLICY`).
 * Transferencia bancaria (`WIRE_TRANSFER`): el giro queda PRE-GIRO hasta que se acepta la transferencia en «Transferencias» (SVT),
 * dentro de los 15 minutos que se le informan al cliente; el test lo hace solo.
 */
export type CollectForm = "CASH" | "TBK_CREDIT" | "TBK_DEBIT" | "GETNET" | "WIRE_TRANSFER";

/** Campos de cumplimiento que pide el sistema en montos altos (textos de las opciones tal como se ven). */
export interface ComplianceAnswers {
  /** Origen de los fondos. */
  source: string;
  /** Propósito de la transacción. */
  purpose: string;
  /** Relación con el beneficiario. */
  relationship: string;
  /**
   * Si el `create` no exige Cumplimiento (el cliente ya tiene una autorización vigente), el flujo lo anota y sigue con la
   * recaudación en vez de fallar. Confirmado por el usuario (2026-12-04): no pedir Cumplimiento no es un problema.
   */
  optional?: boolean;
}

/**
 * Escenario de giro dirigido por datos: describe cotización → agente → beneficiario → recaudación.
 * Lo ejecuta `ScenarioFlow` (tests/ui/flows/scenario.flow.ts).
 */
export interface GiroScenario {
  id: string;
  name: string;
  country: string;
  city?: string;
  method: MethodPayment;
  amountType: AmountType;
  amount: string;
  /** Moneda del selector junto a «Envía» (solo al cotizar por «Monto a enviar»). */
  sendCurrency?: CurrencySelect;
  /** «Moneda a recaudar» del cotizador (solo al cotizar por «Monto a recibir»). */
  payIn?: CurrencySelect;
  includeFee: boolean;
  promocode?: string;
  /** Cliente remitente que se busca en el cotizador (nombre o RUT). Por defecto `CLIENT_NAME`. */
  client?: string;
  /** Textos que debe contener la fila de la cotización a elegir (agente + forma de pago + moneda). */
  rowFilter: string[];
  /** Campos del formulario del beneficiario, además de nombre y apellidos. */
  beneficiary: BeneficiaryForm;
  /** Tags extra del test (sin `@`), además de los del `describe` y el de su id; permiten correr un caso o grupo por tag. */
  tags?: string[];
  /** Beneficiario con identidad real (p. ej. el titular de la cuenta de pruebas). Sin él, nombre y apellido se sortean con la semilla de la corrida. */
  recipient?: { name: string; surname: string };
  collectAction: CollectAction;
  /** Forma de recaudación; por defecto efectivo. */
  collectForm?: CollectForm;
  /**
   * Efectivo mixto USD + CLP (C-F03): USD enteros que el cliente entrega en efectivo. El resto del total se vende y se cobra
   * en CLP, y para eso se escribe en «Monto a recaudar» la parte entera de lo vendido (los centavos son los del total).
   * Con total 56,50 y `cashUsdPart: 36` se cobran 36 USD + 20,50 USD vendidos (20.438 CLP a TC 997).
   */
  cashUsdPart?: number;
  /**
   * Monto alto: el `create` exige Cumplimiento. El flujo completa estos campos, solicita la autorización y
   * espera a que una persona apruebe la tarea (el código se imprime en la salida y queda como anotación).
   */
  compliance?: ComplianceAnswers;
}

/** Valores exactos que PRUEBAS.md fija para un caso (el reporte consolidado los compara). */
export interface Expect {
  /** Monto a recibir exacto (en la moneda del destino). */
  receive?: number;
  /** Total recaudado exacto en CLP. */
  collectedClp?: number;
  /** Total a recaudar exacto en USD. */
  totalUsd?: number;
  /** Giro (monto que recibe el destino, en USD) esperado. */
  giroUsd?: number;
  /** Tarifa cobrada esperada. */
  fee?: number;
}

/** Escenario del cotizador: el flujo (GiroScenario) más lo que el reporte necesita para validarlo. */
export interface QuoteScenario extends GiroScenario {
  /**
   * Parte de la regresión que elige el equipo (`@regression`): `npm run tags -- regression` o `regression peru`.
   * No depende de la tarea: se marca o desmarca aquí, por escenario.
   */
  regression?: boolean;
  /** ID del caso en PRUEBAS.md (por ejemplo C-Q01). */
  pruebasId?: string;
  /** Resultado esperado según PRUEBAS.md (columna «Esperado»). */
  esperado?: string;
  /** Regla automática asociada al «Esperado» (la interpreta el reporte). */
  regla?: "total-giro-mas-tarifa" | "recibe-giro-por-paridad";
  expect?: Expect;
  /** Promocode: descuento fijo (USD) o porcentual de la tarifa. */
  promo?: { kind: "fixed" | "percent"; value?: number };
  /** Moneda del monto ingresado (informativo para la evidencia). */
  amountCurrency: string;
  /** Agente: clave de AGENTS (BC, IK, GY...). Define el tag del agente. */
  agentCode: AgentCode;
  /** Nombre del agente (informativo). */
  agentName: string;
  /** Moneda en la que debe quedar cobrado el giro (la usa el reporte para validar). */
  collectCurrency: "CLP" | "USD";
}

/** Claves de tests/data/agents.data.ts. */
export type AgentCode = "BC" | "IK" | "GY" | "DC" | "BG" | "FP" | "BY" | "VE" | "MG" | "AF";
