import { test, expect } from "@playwright/test";
import { compareDetails, createDetail, describeCheck, frontDetail, PROGRESS_FIELDS } from "../../../utils/helpers/serviceCheck.helper";
import type { CapturedCall, ServiceCheckSummary } from "../../types/evidence.types";

/**
 * Lógica de la revisión de giros en el servicio (sin red): qué se considera avance del giro y qué una posible inconsistencia.
 * La revisión real contra staging está en remittance-api.spec.ts y en `npm run service:check`.
 */
test.describe("Revisión de giros en el servicio: comparación", { tag: ["@api", "@service-check"] }, () => {
  const base = { transferCode: "ZB1", amount: 70, collectedACW: true, state: "CAPTACION", history: ["a"], pin: "0", tokenLike: "***" };

  test("Detalles iguales no producen diferencias, aunque el front tenga un campo enmascarado", () => {
    const { differences, progress } = compareDetails(base, { ...base, tokenLike: "valor-real-del-servicio" });
    expect(differences).toEqual([]);
    expect(progress).toEqual([]);
  });

  test("Los campos de avance del giro no cuentan como inconsistencia", () => {
    const { differences, progress } = compareDetails(base, { ...base, state: "ENVIO", history: ["a", "b"], pin: "a-new-pin-generated-when-sent" });
    expect(differences).toEqual([]);
    expect(progress.sort()).toEqual(["history", "pin", "state"]);
  });

  test("Un monto distinto se reporta como inconsistencia con ambos valores", () => {
    const { differences, progress } = compareDetails(base, { ...base, amount: 71, state: "ENVIO" });
    expect(differences).toEqual([{ field: "amount", reference: 70, service: 71 }]);
    expect(progress).toEqual(["state"]);
  });

  test("Un campo que solo existe en un lado se reporta", () => {
    const { differences } = compareDetails(base, { ...base, extra: true });
    expect(differences.map((d) => d.field)).toEqual(["extra"]);
  });

  test("El detalle del front es el último GET /remittance/{giro}/detail con 200", () => {
    const call = (seq: number, status: number, amount: number, giro = "ZB1"): CapturedCall => ({
      seq, at: "", method: "GET", url: `https://x/staging/v1/remittance/${giro}/detail`, status, requestBody: null, responseBody: { data: { data: { amount } } }, ms: 1,
    });
    const calls = [call(1, 200, 10), call(2, 200, 20), call(3, 500, 30), call(4, 200, 99, "ZB2")];
    expect(frontDetail(calls, "ZB1")).toEqual({ amount: 20 });
    expect(frontDetail(calls, "ZB3")).toBeUndefined();
  });

  test("El detalle de referencia de un PRE-GIRO es la respuesta del create de ese giro", () => {
    const create = (seq: number, status: number, transferCode: string): CapturedCall => ({
      seq, at: "", method: "POST", url: "https://x/staging/v1/remittance/create", status, requestBody: {}, responseBody: { data: { data: { transferCode, amount: seq } } }, ms: 1,
    });
    const calls = [create(1, 400, "ZB1"), create(2, 200, "ZB1"), create(3, 200, "ZB2")];
    expect(createDetail(calls, "ZB1")).toEqual({ transferCode: "ZB1", amount: 2 });
    expect(createDetail(calls, "ZB3")).toBeUndefined();
  });

  test("La descripción de una revisión solo lleva nombres de campos y estado", () => {
    const summary: ServiceCheckSummary = {
      at: "", source: "test", status: "diferencias", state: "ENVIO", collectedACW: true, comparedWith: "detalle-front", differences: ["amount"], progress: ["state"], ms: 1,
    };
    expect(describeCheck(summary)).toBe("DIFERENCIAS · estado ENVIO · collectedACW=true · diferencias: amount · avance: state");
    expect(describeCheck({ ...summary, status: "no-disponible", reason: "HTTP 400" })).toBe("no disponible: HTTP 400");
    expect(PROGRESS_FIELDS.has("amount")).toBe(false);
  });
});
