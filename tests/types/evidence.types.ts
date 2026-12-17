import type { CollectAction, GiroScenario } from "./scenario.types";

/** Llamada XHR/fetch capturada del front, ya sin datos sensibles. */
export interface CapturedCall {
  seq: number;
  at: string;
  method: string;
  url: string;
  /** 0 = sin respuesta (falló o seguía pendiente al terminar). */
  status: number;
  requestBody: unknown;
  responseBody: unknown;
  /** Milisegundos entre el envío y la respuesta (o el fallo). */
  ms?: number;
}

/** Captura de pantalla + texto visible en una etapa del flujo. */
export interface UiSnapshot {
  stage: string;
  at: string;
  selector: string;
  text: string;
  /** Ruta relativa a la carpeta de evidencia del escenario. */
  screenshot: string;
}

/** Un intento de recaudación (ver CollectionFlow). */
export interface CollectAttempt {
  attempt: number;
  startedAt: string;
  ms: number;
  outcome: "ok" | "error-ui" | "timeout-ui";
  uiMessage: string;
  confirmStatus: number | null;
  confirmMs: number | null;
  failureKind: string;
  giroCollected: boolean | null;
  decision: string;
}

/** Clasificación heurística de un fallo (pista para el Healer, no veredicto). */
export type FailureKind = "infraestructura" | "funcional" | "automatización" | "desconocido";

/** Opción de recaudación en efectivo que quedó marcada antes de recaudar (REGISTER = «Registrar giro», EXCHANGE = «Vender y Registrar Giro»). */
export interface CollectOption {
  action: CollectAction;
  /** Texto de la etiqueta del radio, tal como lo ve el usuario. */
  label: string;
  checked: boolean;
  /** Forma de recaudación cuando no es efectivo (por ejemplo «Transbank · Tarjeta de crédito»). */
  form?: string;
  /** Detalle de la recaudación tal como lo muestra la pantalla (cargo por servicio, subtotal y total). */
  detail?: string;
  /** Efectivo mixto: cómo se repartió el total entre USD en efectivo y USD vendidos (cobrados en CLP). */
  parts?: { totalUsd: number; usdCash: number; usdSold: number; clpSold: number; rate: number };
}

/**
 * Resultado de una revisión del giro en el servicio de remesas (GET /v1/remittance/{giro}/detail con el access token),
 * comparado con lo que el front (o el `create`) ya había visto. Ver serviceCheck.helper.ts.
 */
export interface ServiceCheckSummary {
  at: string;
  /** «test» = al cerrar el test que creó el giro; «recheck» = `npm run service:check` más tarde. */
  source: "test" | "recheck";
  /** ok = sin diferencias fuera de los campos de avance · diferencias = hay campos distintos · no-disponible = no se pudo consultar. */
  status: "ok" | "diferencias" | "no-disponible";
  /** Estado del giro en el servicio (PRE-GIRO, CAPTACION, ENVIO…). */
  state: string;
  collectedACW: boolean | null;
  /** Con qué se comparó el detalle del servicio. */
  comparedWith: "detalle-front" | "create" | "ninguno";
  /** Campos distintos que no son de avance del giro: posibles inconsistencias. */
  differences: string[];
  /** Campos que cambian cuando el giro avanza (estado, historial, fechas de aviso/envío…). */
  progress: string[];
  ms: number;
  reason?: string;
}

/** Contenido de scenario.json: lo escribe el fixture `evidence` y lo consume el reporte consolidado. */
export interface ScenarioRecord {
  /** Escenario completo (al menos id y nombre); el reporte lo lee tal cual se guardó. */
  scenario: Pick<GiroScenario, "id" | "name">;
  beneficiary: { name: string; surname: string } | null;
  chosenRow: string;
  /** Radio de recaudación marcado al recaudar (ausente en flujos que no lo registran). */
  collectOption?: CollectOption;
  giroCode: string;
  /** Código tomado de la red (existe aunque el flujo falle después de crear el giro). */
  createdGiro: string;
  attempts: CollectAttempt[];
  observations: string[];
  error: string;
  failureKind: FailureKind | "";
  runId: string;
  /** Revisión del giro en el servicio de remesas (ausente si no hay giro o la API no está configurada). */
  serviceCheck?: ServiceCheckSummary;
  /** Semilla de los datos aleatorios de la ejecución (SEED o, si no hay, el runId): `SEED=<valor>` repite montos, nombres y cartola. */
  seed?: string;
}
