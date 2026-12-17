import type { CapturedCall, UiSnapshot } from "../../tests/types/evidence.types";

/**
 * Payload JSON dinámico de las APIs de staging (feelookupV2, create, confirm, detail...).
 * Se lee por ruta con encadenamiento opcional; es la única excepción a `no-explicit-any` del reporte.
 */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export type Json = any;

/** Llamada capturada con cuerpos sin tipar. */
export type Call = Omit<CapturedCall, "requestBody" | "responseBody"> & { requestBody: Json; responseBody: Json };
export type Snap = UiSnapshot;
/** ok: true = PASA, false = FALLA, null = REVISAR (no es un error comprobado). */
export type Check = { group: string; name: string; expected: string; actual: string; ok: boolean | null; note?: string };
