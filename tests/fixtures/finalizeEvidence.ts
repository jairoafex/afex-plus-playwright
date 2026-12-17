import { createHash } from "crypto";
import * as path from "path";
import type { APIRequestContext, TestInfo } from "@playwright/test";
import { stripVTControlCharacters } from "util";
import type { NetworkEvidence } from "../../utils/helpers/networkEvidence.helper";
import { classifyFailure } from "../../utils/helpers/failureKind.helper";
import { remittanceApiConfigured } from "../../utils/helpers/remittanceApi.helper";
import { checkGiroInService, describeCheck } from "../../utils/helpers/serviceCheck.helper";
import type { ServiceCheckSummary } from "../types/evidence.types";
import { env, paths } from "../../utils/config/env";

/** Plazo de la revisión en el servicio: es un extra al cierre del test y no debe retrasarlo ni hacerlo fallar. */
const SERVICE_CHECK_TIMEOUT = 25_000;

/**
 * Carpeta de evidencia del test: la anotación `scenario` (ej. CP001) o, si no hay, el título.
 * Un título largo se trunca y lleva el hash del título completo: sin él, dos tests con el mismo
 * comienzo compartirían carpeta y se pisarían la evidencia (y el código de su giro).
 */
export function evidenceId(title: string[], annotations: { type: string; description?: string }[]): string {
  const id = annotations.find((a) => a.type === "scenario")?.description;
  if (id) return id;
  const slug = title.join(" ").normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/[^a-zA-Z0-9]+/g, "-");
  return slug.length <= 90 ? slug : `${slug.slice(0, 80)}-${createHash("sha1").update(slug).digest("hex").slice(0, 8)}`;
}

/** Mensaje completo del primer error del test, sin códigos de color. */
function errorMessage(testInfo: TestInfo): string {
  return stripVTControlCharacters(testInfo.errors[0]?.message ?? "");
}

/** Las primeras líneas con contenido: lo suficiente para entender el fallo sin el log completo. */
function firstLines(message: string, count = 3): string {
  return message
    .split("\n")
    .map((line) => line.trim())
    .filter(Boolean)
    .slice(0, count)
    .join(" ");
}

/**
 * Revisa el giro en el servicio de remesas (detalle directo, comparado con el que vio el front) y lo anota como `service-check`.
 * Solo si el test creó un giro, la API está configurada y SERVICE_CHECK no es 0. Es de solo lectura y nunca lanza.
 */
async function reviewInService(evidence: NetworkEvidence, testInfo: TestInfo, request: APIRequestContext): Promise<ServiceCheckSummary | undefined> {
  const giroCode = evidence.record.giroCode || evidence.createdGiro();
  if (!giroCode || !env.serviceCheck || !remittanceApiConfigured()) return undefined;
  let timer: NodeJS.Timeout | undefined;
  const timeout = new Promise<undefined>((resolve) => {
    timer = setTimeout(() => resolve(undefined), SERVICE_CHECK_TIMEOUT);
  });
  const review = checkGiroInService(request, { giroCode, dir: evidence.dir, source: "test", calls: evidence.calls }).catch(() => undefined);
  try {
    const result = await Promise.race([review, timeout]);
    if (!result) return undefined;
    testInfo.annotations.push({ type: "service-check", description: describeCheck(result.summary) });
    return result.summary;
  } finally {
    clearTimeout(timer);
  }
}

/**
 * Cierre del fixture `evidence` (política de evidencias):
 * - Siempre anota el código del giro creado (trazabilidad de los datos que quedan en staging).
 * - Si hay giro y la API de remesas está configurada, lo revisa en el servicio (`service-check`, service-detail.json).
 * - Si el test falló: toma una captura final, clasifica el fallo y lo anota.
 * - Solo escribe en evidence/ cuando hay algo que conservar: el flujo tomó capturas, el test falló o
 *   creó un giro real (scenario.json es entonces el único registro durable de ese giro en staging, y
 *   `npm run clean -- --evidence` lo conserva). Los tests que pasan sin crear giro ni pedir evidencia no
 *   dejan archivos. La carpeta se anota como `evidence` (no se adjunta: Playwright copiaría los archivos
 *   a test-results/ y los duplicaría).
 */
export async function finalizeEvidence(evidence: NetworkEvidence, testInfo: TestInfo, request: APIRequestContext): Promise<void> {
  const giro = evidence.createdGiro();
  if (giro) testInfo.annotations.push({ type: "giro", description: giro });

  const failed = testInfo.status !== testInfo.expectedStatus;
  if (!failed && !evidence.hasContent() && !giro) return;

  const message = failed ? errorMessage(testInfo) : "";
  if (failed) await evidence.snapshot("error").catch(() => undefined);
  await evidence.flush();
  const diagnosis = failed ? classifyFailure(message, evidence.calls) : null;
  if (diagnosis) testInfo.annotations.push({ type: "failure-kind", description: `${diagnosis.kind}: ${diagnosis.reason}` });

  const serviceCheck = await reviewInService(evidence, testInfo, request);
  await evidence.save({ error: firstLines(message), failureKind: diagnosis?.kind ?? "", runId: env.runId, serviceCheck, seed: env.seed });
  testInfo.annotations.push({ type: "evidence", description: path.relative(paths.root, evidence.dir) });
}
