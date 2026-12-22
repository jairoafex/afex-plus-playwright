import * as path from "path";

/**
 * Variables de entorno tipadas y rutas del proyecto (única fuente).
 * dotenv se carga en playwright.config.ts, que también fija EVIDENCE_RUN para que
 * todos los workers escriban en la misma corrida.
 */

const timestamp = (): string => new Date().toISOString().replace(/[:.]/g, "-").slice(0, 19);

/** Identificador de tarea válido (AGR-13030, QA-7…): se usa como nombre de carpeta, por eso no admite rutas. */
export const TASK_ID_PATTERN = /^[A-Za-z0-9][A-Za-z0-9_-]*$/;

const task = process.env.TASK?.trim() || undefined;
if (task && !TASK_ID_PATTERN.test(task)) {
  throw new Error(`TASK inválida: «${task}». Usa solo letras, números, «-» y «_» (ejemplo: TASK=AGR-13030).`);
}

const runId = process.env.EVIDENCE_RUN || timestamp();

export const env = {
  /** Tarea en curso (TASK=AGR-13030): su evidencia, notas y reporte viven en tasks/<TASK>/. Sin TASK se usa evidence/. */
  task,
  baseUrl: process.env.BASE_URL || "http://localhost:3000",
  remittanceApi: process.env.URL_REMITTANCE_API?.replace(/\/$/, ""),
  /** Bearer estático con el que se pide el access token de la API de remesas (POST /v1/oauth/access-token): solo desde .env. */
  bearerToken: process.env.API_BEARER_TOKEN?.trim().replace(/^Bearer\s+/i, "") || undefined,
  /** Revisión del giro en el servicio de remesas al cerrar cada test que lo creó; SERVICE_CHECK=0 la desactiva. */
  serviceCheck: process.env.SERVICE_CHECK !== "0",
  /**
   * Solo para validar la recuperación de un `confirm` cortado: FAULT_CONFIRM_CUT=1 deja que el primer `confirm` llegue al
   * backend (el giro se recauda de verdad) y descarta su respuesta, igual que el corte de ~29 s de staging. Un giro real por corrida.
   */
  faultConfirmCut: process.env.FAULT_CONFIRM_CUT === "1",
  /** STOP_AT_CREATE=1: los flujos que lo admiten (Terrapay) terminan en el `create` (PRE-GIRO), sin recaudar ni confirmar. Crea un giro real. */
  stopAtCreate: process.env.STOP_AT_CREATE === "1",
  /** Usuario que firma el giro del test API «Cotizar y crear giro» (x-afex-user-id y nombre): solo desde .env. */
  apiUserId: process.env.API_USER_ID || undefined,
  apiUserName: process.env.API_USER_NAME || undefined,
  /** Connect (QA): URL y credenciales de prueba, solo desde .env (nunca en el código). */
  connectUrl: process.env.CONNECT_URL?.replace(/\/$/, ""),
  connectUser: process.env.CONNECT_USER,
  connectPassword: process.env.CONNECT_PASSWORD,
  /** Identificador de la corrida; agrupa la evidencia en evidence/<runId>/. */
  runId,
  /**
   * Semilla de los datos aleatorios (montos, nombres, cartola). SEED=<texto> repite una ejecución con los mismos datos.
   * playwright.config.ts la fija única por invocación (EVIDENCE_RUN + hora) y queda en scenario.json: cada ejecución difiere,
   * pero toda ejecución se puede reproducir. Fuera de Playwright (scripts) se usa el runId.
   */
  seed: process.env.SEED?.trim() || runId,
  /** Monto a cotizar en los specs legacy (TEST_AMOUNT) y país a ejecutar (TEST_COUNTRY); vacíos = valores por defecto del spec. */
  testAmount: process.env.TEST_AMOUNT || undefined,
  testCountry: process.env.TEST_COUNTRY || undefined,
};

const root = path.resolve(__dirname, "../..");

export const paths = {
  root,
  /** Evidencia global (corridas sin tarea y material manual de AGR-13030). */
  evidence: path.resolve(root, "evidence"),
  /** Espacio de trabajo local de las tareas (ignorado por git). */
  tasks: path.resolve(root, "tasks"),
  /** Carpeta de una tarea: task.md, execution.md, findings.md, evidence/ y report/. */
  taskDir: (id: string): string => path.resolve(root, "tasks", id),
  /** Registro de ejecuciones (logs/ejecuciones.jsonl, ignorado por git; `npm run logs` lo lee). */
  logs: path.resolve(root, "logs"),
  /** Dónde escribe la evidencia esta corrida: tasks/<TASK>/evidence si hay TASK; si no, evidence/. */
  runEvidence: task ? path.resolve(root, "tasks", task, "evidence") : path.resolve(root, "evidence"),
};
