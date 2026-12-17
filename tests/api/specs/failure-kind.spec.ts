import { test, expect } from "@playwright/test";
import { classifyFailure } from "../../../utils/helpers/failureKind.helper";
import type { CapturedCall } from "../../types/evidence.types";

/** Clasificación de fallos (sin red): una falla conocida de staging no se reporta como defecto funcional. */
test.describe("Clasificación de fallos", { tag: ["@api", "@failure-kind"] }, () => {
  const call = (url: string, status: number, responseBody: unknown): CapturedCall => ({
    seq: 1, at: "", method: "POST", url: `https://x/staging${url}`, status, requestBody: {}, responseBody, ms: 1,
  });
  const cafError = {
    code: "AAG_INTERNAL_ERROR",
    details: { error: "Error:GenerarDTEBoleta. No es posible generar DTE.Error Servicio Boletas. Error: No se pudo obtener el archivo caf config/Caf/Folios_39_9000301_10000300.xml" },
  };

  test("El 400 del confirm por folios CAF se clasifica como ambiente, no como funcional", () => {
    const diagnosis = classifyFailure("La UI mostró un error de recaudación", [call("/proxy-remittance-v1/confirm", 400, cafError)]);
    expect(diagnosis.kind).toBe("infraestructura");
    expect(diagnosis.reason).toContain("CAF");
  });

  test("Otro 400 de negocio del confirm sigue siendo funcional", () => {
    const diagnosis = classifyFailure("error", [call("/proxy-remittance-v1/confirm", 400, { code: "AAG_VALIDATION", message: "monto inválido" })]);
    expect(diagnosis.kind).toBe("funcional");
  });

  test("Sin respuesta del create sigue siendo infraestructura", () => {
    const diagnosis = classifyFailure("error", [call("/v1/remittance/create", 0, "Falló: net::ERR_FAILED")]);
    expect(diagnosis.kind).toBe("infraestructura");
    expect(diagnosis.reason).toContain("Sin respuesta");
  });
});
