import type { CapturedCall, FailureKind } from "../../tests/types/evidence.types";

const INFRA_MESSAGE =
  /net::ERR_|ECONNREFUSED|ETIMEDOUT|ENOTFOUND|No se puede conectar|Target page, context or browser has been closed|Valide el giro en ACW/i;
const AUTOMATION_MESSAGE =
  /locator\.|Locator:|strict mode violation|waiting for (locator|selector|getBy)|element\(s\) not found|element is not (visible|stable|enabled)|Test timeout of|intercepts pointer events/i;
const ASSERTION_MESSAGE = /expect\(|Expected|toBe|toHaveText|toMatch|Received/;
/**
 * Fallos conocidos del ambiente de staging que no son del giro ni del test (ver `.context/troubleshooting.md`):
 * el `confirm` de efectivo devuelve 400 porque `afexapigiros` no encuentra el archivo de folios CAF de la boleta.
 */
const KNOWN_ENVIRONMENT_FAULT = /No se pudo obtener el archivo caf/i;
/** Endpoints del flujo de giro cuyo rechazo es una respuesta de negocio. */
const BUSINESS_ENDPOINT = /\/(feelookup|feelookupV2|fields|create|collect|confirm)(\?|$)/;

export interface FailureDiagnosis {
  kind: FailureKind;
  reason: string;
}

/**
 * Clasifica un fallo con heurísticas simples sobre el mensaje y la red capturada.
 * Es una pista para quien analiza el resultado (Healer), no un veredicto.
 * Orden: infraestructura (incluidas las fallas conocidas de staging) → respuesta de negocio del backend → aserción → automatización.
 */
export function classifyFailure(message: string, calls: CapturedCall[]): FailureDiagnosis {
  const unanswered = calls.find((c) => c.status === 0 && BUSINESS_ENDPOINT.test(c.url));
  if (INFRA_MESSAGE.test(message)) return { kind: "infraestructura", reason: "Error de red o ambiente en el mensaje del test" };
  if (unanswered) return { kind: "infraestructura", reason: `Sin respuesta del backend en ${shortPath(unanswered.url)}` };

  const knownFault = calls.find((c) => c.status >= 400 && KNOWN_ENVIRONMENT_FAULT.test(JSON.stringify(c.responseBody ?? "")));
  if (knownFault) {
    return { kind: "infraestructura", reason: `Falla conocida de staging en ${shortPath(knownFault.url)}: faltan los folios CAF de la boleta (el giro queda en CAPTACION)` };
  }

  const serverError = calls.find((c) => c.status >= 500);
  if (serverError) return { kind: "infraestructura", reason: `Error de servidor ${serverError.status} en ${shortPath(serverError.url)}` };

  const rejected = calls.find((c) => c.status >= 400 && BUSINESS_ENDPOINT.test(c.url));
  if (rejected) return { kind: "funcional", reason: `El backend rechazó ${shortPath(rejected.url)} con ${rejected.status}` };

  if (AUTOMATION_MESSAGE.test(message)) return { kind: "automatización", reason: "Locator no encontrado o espera vencida (revisar captura)" };
  if (ASSERTION_MESSAGE.test(message)) return { kind: "funcional", reason: "Una aserción de negocio no se cumplió" };
  return { kind: "desconocido", reason: "Sin señales suficientes" };
}

function shortPath(url: string): string {
  return url.split("?")[0].replace(/^https?:\/\/[^/]+/, "");
}
