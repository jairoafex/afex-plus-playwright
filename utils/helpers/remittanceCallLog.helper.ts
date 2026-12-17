import type { APIRequestContext } from "@playwright/test";
import * as fs from "fs";
import * as path from "path";
import type { CapturedCall, ScenarioRecord } from "../../tests/types/evidence.types";
import { env } from "../config/env";
import { maskSensitive } from "./networkEvidence.helper";
import { remittanceCall, type RemittanceCallOptions } from "./remittanceApi.helper";

/**
 * Evidencia de un test de API que crea un giro: llama a la API de remesas y deja las mismas calls.json y scenario.json
 * que los tests de UI (sin cabeceras ni tokens), para que `npm run clean` proteja el giro y `service:check` lo encuentre.
 */
export class RemittanceCallLog {
  readonly calls: CapturedCall[] = [];
  private seq = 0;

  /** Llamada autenticada a la API de remesas, registrada en calls.json. `body` es el cuerpo ya interpretado (JSON o texto). */
  async call(
    request: APIRequestContext,
    method: "GET" | "POST",
    apiPath: string,
    options: RemittanceCallOptions = {}
  ): Promise<{ status: number; ok: boolean; body: unknown }> {
    const t0 = Date.now();
    const res = await remittanceCall(request, method, apiPath, options);
    const text = await res.text().catch(() => "");
    let body: unknown = text;
    try {
      body = maskSensitive(JSON.parse(text));
    } catch {
      // respuesta que no es JSON: se guarda el texto
    }
    this.calls.push({
      seq: ++this.seq,
      at: new Date().toISOString(),
      method,
      url: `${env.remittanceApi}${apiPath}`,
      status: res.status(),
      requestBody: maskSensitive(options.data ?? null),
      responseBody: body,
      ms: Date.now() - t0,
    });
    return { status: res.status(), ok: res.ok(), body };
  }

  /** Escribe calls.json y scenario.json en `dir`. Se puede llamar varias veces: la última escritura gana. */
  save(dir: string, record: ScenarioRecord): void {
    fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(path.join(dir, "calls.json"), JSON.stringify(this.calls, null, 2));
    fs.writeFileSync(path.join(dir, "scenario.json"), JSON.stringify(record, null, 2));
  }
}
