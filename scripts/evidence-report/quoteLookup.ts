import type { Json } from "./types";

/**
 * Cotización que hace el front: antes `POST /v1/transfers/feelookupV2` (API de transfers; toda la evidencia hasta el 2026-12-02)
 * y ahora `POST /v1/remittance/feelookup` (API de remesas, según QA el 2026-12-02). El reporte lee ambas.
 */
export const QUOTE_LOOKUP_RE = /\/(?:feelookupV2|remittance\/feelookup)$/;

/** `{ id, quotes }` de la respuesta: transfers lo trae en `data`; remesas lo envuelve una vez más en `data.data`. */
export function quoteLookupData(responseBody: Json): Json {
  const data = responseBody?.data;
  return data?.quotes || data?.id ? data : data?.data;
}
