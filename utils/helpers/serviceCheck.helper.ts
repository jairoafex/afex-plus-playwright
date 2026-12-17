import type { APIRequestContext } from "@playwright/test";
import * as fs from "fs";
import * as path from "path";
import type { CapturedCall, ServiceCheckSummary } from "../../tests/types/evidence.types";
import { fetchGiroDetail, type GiroDetail } from "./remittanceApi.helper";
import { maskSensitive } from "./networkEvidence.helper";

/**
 * Revisión de un giro contra el servicio de remesas: consulta el detalle directamente (sin pasar por la UI) y lo compara con lo
 * que el front ya había visto. Sirve para detectar que el servicio guarda algo distinto de lo que mostró la pantalla, y para ver
 * cómo avanza el giro más tarde (CAPTACION → ENVIO…). Es solo lectura y nunca hace fallar un test: deja el resultado en
 * `service-detail.json` de la carpeta de evidencia y en la anotación `service-check`.
 */

/**
 * Campos del detalle que cambian cuando el giro avanza de estado; una diferencia en ellos no es una inconsistencia.
 * Observado el 2026-12-02 sobre los giros de AGR-13030: el detalle que guardó el front al recaudar (CAPTACION) frente al del
 * servicio (ENVIO o CAPTACION con `actionsFlow` ampliado). `pin` pasa de 1 carácter a 36 en los giros ya enviados con método de
 * pago 1 y 4 (CP010, CP043, CP044) y no cambia con método 0: se trata como avance (interpretación: el PIN se asigna al enviar).
 * Si aparece otro campo de avance, agregarlo aquí.
 */
export const PROGRESS_FIELDS: ReadonlySet<string> = new Set([
  "pin",
  "state",
  "transferState",
  "history",
  "actionsFlow",
  "noticeDate",
  "noticeDateTime",
  "transenvDate",
  "outputNumber",
]);

export interface FieldDifference {
  field: string;
  /** Valor de referencia (lo que vio el front o devolvió el create); «[objeto]» si no es un valor simple. */
  reference: unknown;
  /** Valor del servicio. */
  service: unknown;
}

const simple = (value: unknown): unknown => (value !== null && typeof value === "object" ? "[objeto]" : value);

/** Campos del servicio que difieren de la referencia, separados en avance del giro y posibles inconsistencias. */
export function compareDetails(reference: GiroDetail, service: GiroDetail): { differences: FieldDifference[]; progress: string[] } {
  const differences: FieldDifference[] = [];
  const progress: string[] = [];
  const maskedService = maskSensitive(service) as GiroDetail;
  for (const field of new Set([...Object.keys(reference), ...Object.keys(maskedService)])) {
    if (JSON.stringify(reference[field]) === JSON.stringify(maskedService[field])) continue;
    if (PROGRESS_FIELDS.has(field)) progress.push(field);
    else differences.push({ field, reference: simple(reference[field]), service: simple(maskedService[field]) });
  }
  return { differences, progress };
}

/** Último detalle del giro que consultó el front (GET /remittance/{giro}/detail con 200), si lo hay. */
export function frontDetail(calls: CapturedCall[], giroCode: string): GiroDetail | undefined {
  const call = calls
    .filter((c) => c.method === "GET" && c.status === 200 && c.url.split("?")[0].endsWith(`/remittance/${giroCode}/detail`))
    .sort((a, b) => a.seq - b.seq)
    .pop();
  const detail = (call?.responseBody as { data?: { data?: unknown } } | undefined)?.data?.data;
  return detail && typeof detail === "object" ? (detail as GiroDetail) : undefined;
}

/** Respuesta del `create` (200) de ese giro: el detalle tal como quedó al crearlo. Sirve de referencia mientras el giro siga en PRE-GIRO. */
export function createDetail(calls: CapturedCall[], giroCode: string): GiroDetail | undefined {
  const creates = calls
    .filter((c) => c.method === "POST" && c.status === 200 && c.url.split("?")[0].endsWith("/remittance/create"))
    .sort((a, b) => a.seq - b.seq);
  for (const call of creates) {
    const detail = (call.responseBody as { data?: { data?: unknown } } | undefined)?.data?.data;
    if (detail && typeof detail === "object" && (detail as GiroDetail).transferCode === giroCode) return detail as GiroDetail;
  }
  return undefined;
}

export interface ServiceCheckOptions {
  giroCode: string;
  /** Carpeta de evidencia donde se guarda service-detail.json; sin ella no se escribe nada. */
  dir?: string;
  source: ServiceCheckSummary["source"];
  /** Llamadas del front (calls.json) de las que sale el detalle de referencia. */
  calls?: CapturedCall[];
  /** Referencia explícita (p. ej. la respuesta del create en un test de API); tiene prioridad sobre las llamadas del front. */
  reference?: { label: "create"; detail: GiroDetail };
}

export interface ServiceCheckResult {
  summary: ServiceCheckSummary;
  detail?: GiroDetail;
  differences: FieldDifference[];
}

const text = (value: unknown): string => (typeof value === "string" ? value : "");

/** Consulta el giro en el servicio, lo compara con la referencia y deja el resultado en service-detail.json. Nunca lanza. */
export async function checkGiroInService(request: APIRequestContext, options: ServiceCheckOptions): Promise<ServiceCheckResult> {
  const { giroCode, dir, source } = options;
  const at = new Date().toISOString();
  const result = await fetchGiroDetail(request, giroCode);
  if (!result.ok) {
    const summary: ServiceCheckSummary = {
      at, source, status: "no-disponible", state: "", collectedACW: null, comparedWith: "ninguno", differences: [], progress: [], ms: 0, reason: result.reason,
    };
    if (dir) saveCheck(dir, giroCode, summary);
    return { summary, differences: [] };
  }

  const { detail } = result;
  const front = options.reference ? undefined : options.calls ? frontDetail(options.calls, giroCode) : undefined;
  // Sin detalle del front, un giro que sigue en PRE-GIRO debe coincidir con lo que devolvió el create (nada lo ha cambiado aún)
  const created = !options.reference && !front && options.calls && text(detail.state) === "PRE-GIRO" ? createDetail(options.calls, giroCode) : undefined;
  const reference = options.reference?.detail ?? front ?? created;
  const comparedWith: ServiceCheckSummary["comparedWith"] = options.reference ? options.reference.label : front ? "detalle-front" : created ? "create" : "ninguno";
  const { differences, progress } = reference ? compareDetails(reference, detail) : { differences: [], progress: [] };
  // El servicio debe devolver el mismo giro que se pidió
  if (text(detail.transferCode) && text(detail.transferCode) !== giroCode) {
    differences.unshift({ field: "transferCode", reference: giroCode, service: simple(detail.transferCode) });
  }

  const summary: ServiceCheckSummary = {
    at,
    source,
    status: differences.length ? "diferencias" : "ok",
    state: text(detail.state),
    collectedACW: typeof detail.collectedACW === "boolean" ? detail.collectedACW : null,
    comparedWith,
    differences: differences.map((d) => d.field),
    progress,
    ms: result.ms,
  };
  if (dir) saveCheck(dir, giroCode, summary, maskSensitive(detail) as GiroDetail, differences);
  return { summary, detail, differences };
}

interface ServiceDetailFile {
  giroCode: string;
  checks: (ServiceCheckSummary & { differenceValues?: FieldDifference[] })[];
  /** Último detalle completo devuelto por el servicio (sin tokens). */
  detail?: GiroDetail;
}

/** service-detail.json: historial de revisiones (se agrega una por consulta) y el último detalle completo. */
function saveCheck(dir: string, giroCode: string, summary: ServiceCheckSummary, detail?: GiroDetail, differences: FieldDifference[] = []): void {
  fs.mkdirSync(dir, { recursive: true });
  const file = path.join(dir, "service-detail.json");
  let current: ServiceDetailFile = { giroCode, checks: [] };
  try {
    current = JSON.parse(fs.readFileSync(file, "utf8")) as ServiceDetailFile;
  } catch {
    // primera revisión de este giro
  }
  const entry = differences.length ? { ...summary, differenceValues: differences } : summary;
  fs.writeFileSync(file, JSON.stringify({ giroCode, checks: [...current.checks, entry], detail: detail ?? current.detail }, null, 2));
}

/** Resumen de una línea para anotaciones y consola (solo nombres de campos y estado; nunca valores). */
export function describeCheck(summary: ServiceCheckSummary): string {
  if (summary.status === "no-disponible") return `no disponible: ${summary.reason ?? "sin detalle"}`;
  const parts = [`estado ${summary.state || "—"}`, `collectedACW=${summary.collectedACW}`];
  if (summary.comparedWith === "ninguno") parts.push("sin referencia para comparar");
  if (summary.differences.length) parts.push(`diferencias: ${summary.differences.join(", ")}`);
  if (summary.progress.length) parts.push(`avance: ${summary.progress.join(", ")}`);
  return `${summary.status === "ok" ? "ok" : "DIFERENCIAS"} · ${parts.join(" · ")}`;
}
