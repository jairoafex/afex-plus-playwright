import type { APIRequestContext, APIResponse } from "@playwright/test";
import { API_BRANCH, REMITTANCE_PARTNER_CODE } from "../../tests/data/api.data";
import { env } from "../config/env";

/**
 * API de remesas de staging (URL_REMITTANCE_API). Autenticación en dos pasos:
 *  1) POST /v1/oauth/access-token con `Authorization: Bearer <API_BEARER_TOKEN>` y { partnerCode, branchCode } → access token.
 *  2) Cada llamada lleva `Authorization: Bearer <accessToken>` y `x-afex-branch-code: <sucursal>` (sin esa cabecera el
 *     detalle del giro responde 400 REM_TRANSFER_VALIDATION_FAILED).
 * El access token se pide una vez por proceso y se renueva antes de que venza o si el servicio responde 401.
 * Ninguna función de este archivo escribe el token en logs, errores ni evidencia.
 */

/** Detalle del giro tal como lo devuelve el servicio (`data.data` de GET /v1/remittance/{giro}/detail). */
export type GiroDetail = Record<string, unknown>;

export type GiroDetailResult =
  | { ok: true; detail: GiroDetail; status: number; ms: number }
  | { ok: false; reason: string; status?: number };

export class RemittanceApiError extends Error {
  constructor(
    message: string,
    readonly status?: number
  ) {
    super(message);
    this.name = "RemittanceApiError";
  }
}

/** Parte de `sessionTTL` que se considera vigente (la unidad no está confirmada: si fuera menor, el 401 fuerza la renovación). */
const TTL_MARGIN = 0.8;
const FALLBACK_TTL_MS = 5 * 60_000;
const CALL_TIMEOUT = 20_000;

let cache: { token: string; expiresAt: number } | undefined;
let inflight: Promise<string> | undefined;

/** true si hay URL y bearer en .env: sin ellos las revisiones contra el servicio se omiten. */
export function remittanceApiConfigured(): boolean {
  return Boolean(env.remittanceApi && env.bearerToken);
}

/** «HTTP 400 REM_TRANSFER_VALIDATION_FAILED: validation process failed»: el error del servicio sin volcar el cuerpo completo. */
export async function describeError(res: APIResponse): Promise<string> {
  const text = await res.text().catch(() => "");
  try {
    const body = JSON.parse(text) as { code?: string; message?: string };
    return `HTTP ${res.status()} ${[body.code, body.message].filter(Boolean).join(": ")}`.trim();
  } catch {
    return `HTTP ${res.status()} ${text.slice(0, 120)}`.trim();
  }
}

async function requestAccessToken(request: APIRequestContext): Promise<string> {
  const res = await request.post(`${env.remittanceApi}/v1/oauth/access-token`, {
    headers: { Authorization: `Bearer ${env.bearerToken}` },
    data: { partnerCode: REMITTANCE_PARTNER_CODE, branchCode: API_BRANCH.id },
    timeout: 15_000,
  });
  if (!res.ok()) throw new RemittanceApiError(`access-token: ${await describeError(res)}`, res.status());
  const body = (await res.json()) as { data?: { accessToken?: string; sessionTTL?: number } };
  const token = body.data?.accessToken;
  if (!token) throw new RemittanceApiError("access-token: la respuesta no trae accessToken", res.status());
  const ttl = body.data?.sessionTTL;
  cache = { token, expiresAt: Date.now() + (typeof ttl === "number" && ttl > 0 ? ttl * 1000 * TTL_MARGIN : FALLBACK_TTL_MS) };
  return token;
}

/** Access token vigente (lo pide si no hay o venció). `forceRefresh` lo pide de nuevo aunque el guardado no haya vencido. */
export async function getAccessToken(request: APIRequestContext, forceRefresh = false): Promise<string> {
  if (!remittanceApiConfigured()) {
    throw new RemittanceApiError("API de remesas sin configurar: define URL_REMITTANCE_API y API_BEARER_TOKEN en .env");
  }
  if (!forceRefresh && cache && cache.expiresAt > Date.now()) return cache.token;
  inflight ??= requestAccessToken(request).finally(() => {
    inflight = undefined;
  });
  return inflight;
}

export interface RemittanceCallOptions {
  data?: unknown;
  /** Cabeceras extra (p. ej. `x-afex-user-id`); no pueden reemplazar Authorization. */
  headers?: Record<string, string>;
  timeout?: number;
}

/**
 * Llamada autenticada a la API de remesas. Si el servicio responde 401 (access token vencido) lo renueva y repite una vez:
 * el 401 se da antes de procesar la petición, así que repetir un POST no puede duplicar nada.
 */
export async function remittanceCall(
  request: APIRequestContext,
  method: "GET" | "POST",
  apiPath: string,
  options: RemittanceCallOptions = {}
): Promise<APIResponse> {
  let res: APIResponse | undefined;
  for (let attempt = 0; attempt < 2; attempt++) {
    const token = await getAccessToken(request, attempt > 0);
    res = await request.fetch(`${env.remittanceApi}${apiPath}`, {
      method,
      data: options.data,
      timeout: options.timeout ?? CALL_TIMEOUT,
      headers: { "x-afex-branch-code": API_BRANCH.code, ...options.headers, Authorization: `Bearer ${token}` },
    });
    if (res.status() !== 401) break;
  }
  return res as APIResponse;
}

/** Detalle del giro según el servicio (independiente de lo que muestre o haya consultado el front). Nunca lanza. */
export async function fetchGiroDetail(request: APIRequestContext, giroCode: string): Promise<GiroDetailResult> {
  if (!remittanceApiConfigured()) return { ok: false, reason: "API de remesas sin configurar (URL_REMITTANCE_API / API_BEARER_TOKEN)" };
  const t0 = Date.now();
  try {
    const res = await remittanceCall(request, "GET", `/v1/remittance/${encodeURIComponent(giroCode)}/detail`);
    if (!res.ok()) return { ok: false, status: res.status(), reason: await describeError(res) };
    const detail = ((await res.json()) as { data?: { data?: unknown } }).data?.data;
    if (!detail || typeof detail !== "object") return { ok: false, status: res.status(), reason: "la respuesta no trae data.data" };
    return { ok: true, detail: detail as GiroDetail, status: res.status(), ms: Date.now() - t0 };
  } catch (error) {
    return { ok: false, reason: error instanceof Error ? error.message : String(error) };
  }
}

/** true/false según `collectedACW` del detalle del giro; null si no se pudo consultar. */
export async function fetchGiroCollected(request: APIRequestContext, giroCode: string): Promise<boolean | null> {
  const result = await fetchGiroDetail(request, giroCode);
  return result.ok && typeof result.detail.collectedACW === "boolean" ? result.detail.collectedACW : null;
}
