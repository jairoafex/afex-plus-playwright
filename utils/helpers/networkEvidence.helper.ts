import type { Page, Request, Response } from "@playwright/test";
import * as fs from "fs";
import * as path from "path";
import type { CapturedCall, CollectAttempt, ScenarioRecord, UiSnapshot } from "../../tests/types/evidence.types";

const SENSITIVE_KEY = /token|authorization|password|secret|apikey|api_key/i;
const MAX_TEXT = 200_000;
const COLLECT_RE = /\/proxy-remittance-v1\/collect$/;
const CREATE_RE = /\/v1\/remittance\/create$/;

function mask(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(mask);
  if (value && typeof value === "object") {
    return Object.fromEntries(
      Object.entries(value as Record<string, unknown>).map(([k, v]) => [k, SENSITIVE_KEY.test(k) ? "***" : mask(v)])
    );
  }
  return value;
}

/** Mismo enmascarado de la evidencia de red (claves tipo token/password → «***»), para guardar respuestas de la API sin secretos. */
export const maskSensitive = mask;

function parseMaybeJson(raw: string | null | undefined): unknown {
  if (!raw) return null;
  const text = raw.length > MAX_TEXT ? raw.slice(0, MAX_TEXT) : raw;
  try {
    return mask(JSON.parse(text));
  } catch {
    return text;
  }
}

/** Datos del escenario que el flujo va dejando para el reporte (scenario.json). */
export interface EvidenceRecord {
  scenario: ScenarioRecord["scenario"];
  beneficiary: ScenarioRecord["beneficiary"];
  chosenRow: string;
  collectOption?: ScenarioRecord["collectOption"];
  giroCode: string;
  attempts: CollectAttempt[];
  observations: string[];
}

/**
 * Registra las llamadas XHR/fetch que hace el front y toma capturas de las etapas del flujo.
 * Los headers nunca se guardan (evita filtrar el token de autorización).
 * No escribe nada en disco hasta el primer `snapshot()` o `save()`.
 */
export class NetworkEvidence {
  readonly calls: CapturedCall[] = [];
  readonly snapshots: UiSnapshot[] = [];
  readonly record: EvidenceRecord;
  private readonly pending: Promise<void>[] = [];
  private readonly inFlight = new Map<Request, string>();
  private readonly startedAt = new WeakMap<Request, number>();
  private seq = 0;

  constructor(
    private readonly page: Page,
    readonly dir: string,
    scenario: ScenarioRecord["scenario"]
  ) {
    this.record = { scenario, beneficiary: null, chosenRow: "", giroCode: "", attempts: [], observations: [] };
    page.on("request", (req) => {
      if (!this.isApi(req)) return;
      this.inFlight.set(req, new Date().toISOString());
      this.startedAt.set(req, Date.now());
    });
    page.on("response", (res) => {
      this.inFlight.delete(res.request());
      this.pending.push(this.captureResponse(res));
    });
    page.on("requestfailed", (req) => {
      if (!this.isApi(req)) return;
      this.inFlight.delete(req);
      this.calls.push(this.unanswered(req, `Falló: ${req.failure()?.errorText ?? "sin detalle"}`));
    });
  }

  private isApi(req: Request): boolean {
    const type = req.resourceType();
    return (type === "xhr" || type === "fetch") && req.method() !== "OPTIONS";
  }

  private elapsed(req: Request): number | undefined {
    const t = this.startedAt.get(req);
    return t === undefined ? undefined : Date.now() - t;
  }

  /** true si hay una llamada que coincide con el patrón enviada y sin respuesta todavía. */
  isPending(pattern: RegExp): boolean {
    return [...this.inFlight.keys()].some((r) => pattern.test(r.url().split("?")[0]));
  }

  /** Número de secuencia más alto registrado hasta ahora. */
  lastSeq(): number {
    return this.calls.reduce((m, c) => Math.max(m, c.seq), 0);
  }

  /** Llamada sin respuesta (falló o seguía pendiente): status 0. */
  private unanswered(req: Request, reason: string): CapturedCall {
    return {
      seq: ++this.seq,
      at: new Date().toISOString(),
      method: req.method(),
      url: req.url(),
      status: 0,
      requestBody: parseMaybeJson(req.postData()),
      responseBody: reason,
      ms: this.elapsed(req),
    };
  }

  private async captureResponse(res: Response): Promise<void> {
    const req = res.request();
    if (!this.isApi(req)) return;

    let responseBody: unknown;
    try {
      responseBody = parseMaybeJson(await res.text());
    } catch {
      responseBody = "<sin cuerpo disponible>";
    }

    this.calls.push({
      seq: ++this.seq,
      at: new Date().toISOString(),
      method: req.method(),
      url: res.url(),
      status: res.status(),
      requestBody: parseMaybeJson(req.postData()),
      responseBody,
      ms: this.elapsed(req),
    });
  }

  /** Espera a que terminen de leerse todas las respuestas pendientes. */
  async flush(): Promise<void> {
    await Promise.allSettled(this.pending);
  }

  /** Llamadas cuyo path coincide con el patrón, en orden de ocurrencia. */
  find(pattern: RegExp, method?: string): CapturedCall[] {
    return this.calls
      .filter((c) => pattern.test(c.url) && (!method || c.method === method))
      .sort((a, b) => a.seq - b.seq);
  }

  /**
   * Código del giro creado: el del request de `collect` (existe aunque el flujo falle después de crearlo) o, si el flujo
   * no llegó a recaudar, el de la respuesta de `create` (el giro quedó en PRE-GIRO y también hay que registrarlo).
   */
  createdGiro(): string {
    const body = this.find(COLLECT_RE)[0]?.requestBody as { transferCode?: string } | undefined;
    if (body?.transferCode) return body.transferCode;
    const created = this.find(CREATE_RE, "POST").find((c) => c.status === 200)?.responseBody as { data?: { data?: { transferCode?: string } } } | undefined;
    return created?.data?.data?.transferCode ?? "";
  }

  /** Guarda captura de pantalla y texto visible (de `selector` o de toda la página). */
  async snapshot(stage: string, selector = "body"): Promise<UiSnapshot> {
    await this.flush();
    fs.mkdirSync(path.join(this.dir, "screens"), { recursive: true });
    const file = path.join("screens", `${String(this.snapshots.length + 1).padStart(2, "0")}-${stage}.jpg`);
    // animations: "disabled" lleva las transiciones CSS a su estado final (p. ej. el radio ya dibujado como marcado)
    await this.page.screenshot({
      path: path.join(this.dir, file),
      fullPage: true,
      type: "jpeg",
      quality: 70,
      animations: "disabled",
    });
    let text: string;
    try {
      text = await this.page.locator(selector).first().innerText({ timeout: 5_000 });
    } catch {
      text = "<no se pudo leer el texto>";
    }
    const snap: UiSnapshot = { stage, at: new Date().toISOString(), selector, text: text.slice(0, MAX_TEXT), screenshot: file };
    this.snapshots.push(snap);
    return snap;
  }

  /** true si el flujo tomó capturas de etapa (evidencia pedida explícitamente). */
  hasContent(): boolean {
    return this.snapshots.length > 0;
  }

  /** Escribe calls.json, ui.json y scenario.json en la carpeta de evidencia del escenario. */
  async save(result: Pick<ScenarioRecord, "error" | "failureKind" | "runId" | "serviceCheck" | "seed">): Promise<void> {
    await this.flush();
    // Llamadas que seguían sin respuesta al terminar la prueba (p. ej. un confirm que no contestó).
    for (const req of this.inFlight.keys()) this.calls.push(this.unanswered(req, "Sin respuesta al terminar la prueba"));
    this.inFlight.clear();
    fs.mkdirSync(this.dir, { recursive: true });
    const scenarioRecord: ScenarioRecord = { ...this.record, createdGiro: this.createdGiro(), ...result };
    fs.writeFileSync(path.join(this.dir, "calls.json"), JSON.stringify(this.calls, null, 2));
    fs.writeFileSync(path.join(this.dir, "ui.json"), JSON.stringify(this.snapshots, null, 2));
    fs.writeFileSync(path.join(this.dir, "scenario.json"), JSON.stringify(scenarioRecord, null, 2));
  }
}
