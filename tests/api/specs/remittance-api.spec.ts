import { test, expect } from "@playwright/test";
import * as path from "path";
import {
  API_BRANCH,
  API_CUSTOMER,
  API_DEFAULT_USER_NAME,
  API_PERU_RECIPIENT,
  API_REMITTANCE_QUOTE,
  KNOWN_TRANSFER_CODE,
  REMITTANCE_PARTNER_CODE,
} from "../../data/api.data";
import { env, paths } from "../../../utils/config/env";
import { describeError, fetchGiroDetail, getAccessToken, remittanceApiConfigured } from "../../../utils/helpers/remittanceApi.helper";
import { RemittanceCallLog } from "../../../utils/helpers/remittanceCallLog.helper";
import { seededInt, seededPerson } from "../../../utils/helpers/seed.helper";
import { checkGiroInService, describeCheck } from "../../../utils/helpers/serviceCheck.helper";
import type { GiroDetail } from "../../../utils/helpers/remittanceApi.helper";
import type { ScenarioRecord } from "../../types/evidence.types";

/**
 * API de remesas (URL_REMITTANCE_API) con el flujo de autenticación bearer → access token.
 * La API de transfers ya no se usa. Requiere URL_REMITTANCE_API y API_BEARER_TOKEN en .env.
 * El test `@giro` crea un giro REAL en staging, solo hasta `create` (queda en PRE-GIRO; no se recauda).
 */

interface FeelookupBody {
  data?: { data?: { id?: string; quotes?: { id: number; agent?: { id?: string; name?: string } }[] } };
}
interface FieldsBody {
  data?: { data?: unknown };
}
interface CreateBody {
  status?: string;
  data?: { status?: string; message?: string; data?: GiroDetail };
}

/** Bearer inválido por definición (no es un secreto): el servicio debe rechazarlo. */
const INVALID_BEARER = "00000000-0000-0000-0000-000000000000";

/** Nombre con el que se firma el giro: API_USER_NAME de .env o, si falta, la firma de la automatización. */
const signerName = (): string => env.apiUserName ?? API_DEFAULT_USER_NAME;

test.describe("Epic: Remittance API", { tag: ["@api", "@remittance-api"] }, () => {
  // eslint-disable-next-line playwright/no-skipped-test -- omisión condicional: sin URL y bearer no hay a quién llamar
  test.skip(!remittanceApiConfigured(), "Define URL_REMITTANCE_API y API_BEARER_TOKEN en .env");

  test.describe("Feature: Autenticación", () => {
    test("API | Access token con el bearer de .env", async ({ request }) => {
      const res = await request.post(`${env.remittanceApi}/v1/oauth/access-token`, {
        headers: { Authorization: `Bearer ${env.bearerToken}` },
        data: { partnerCode: REMITTANCE_PARTNER_CODE, branchCode: API_BRANCH.id },
      });
      expect(res.status(), await describeError(res)).toBe(200);
      const { data } = (await res.json()) as { data?: { accessToken?: string; sessionTTL?: number } };
      expect(typeof data?.accessToken).toBe("string");
      expect(data?.accessToken?.length).toBeGreaterThan(20);
      expect(data?.sessionTTL).toBeGreaterThan(0);

      // El helper reutiliza el access token mientras está vigente (una sola petición por corrida)
      const first = await getAccessToken(request);
      expect(await getAccessToken(request)).toBe(first);
    });

    test("API | Un bearer inválido no entrega access token", async ({ request }) => {
      const res = await request.post(`${env.remittanceApi}/v1/oauth/access-token`, {
        headers: { Authorization: `Bearer ${INVALID_BEARER}` },
        data: { partnerCode: REMITTANCE_PARTNER_CODE, branchCode: API_BRANCH.id },
      });
      expect([401, 403], await describeError(res)).toContain(res.status());
    });
  });

  test.describe("Feature: Consulta de giros", () => {
    test("API | Detalle de un giro existente", async ({ request }) => {
      const result = await fetchGiroDetail(request, KNOWN_TRANSFER_CODE);
      expect(result.ok, result.ok ? "" : result.reason).toBe(true);
      if (!result.ok) return;
      expect(result.detail.transferCode).toBe(KNOWN_TRANSFER_CODE);
      expect(typeof result.detail.collectedACW).toBe("boolean");
      expect(typeof result.detail.state).toBe("string");
    });

    test("API | El detalle exige la cabecera x-afex-branch-code", async ({ request }) => {
      const token = await getAccessToken(request);
      const res = await request.get(`${env.remittanceApi}/v1/remittance/${KNOWN_TRANSFER_CODE}/detail`, {
        headers: { Authorization: `Bearer ${token}` },
      });
      expect(res.status()).toBe(400);
      expect(((await res.json()) as { code?: string }).code).toBe("REM_TRANSFER_VALIDATION_FAILED");
    });
  });

  test.describe("Feature: Crear giro", () => {
    // Un reintento automático crearía otro giro real en staging
    test.describe.configure({ retries: 0 });

    // Crea un giro REAL en staging (@giro), solo hasta `create`: queda en PRE-GIRO, sin recaudar.
    test("API | Cotizar, completar campos y crear giro hasta PRE-GIRO", { tag: "@giro" }, async ({ request }) => {
      const { apiUserId } = env;
      if (!apiUserId) {
        // eslint-disable-next-line playwright/no-skipped-test -- omisión condicional: el create exige la cabecera x-afex-user-id (usuario que firma el giro)
        test.skip(true, "Define API_USER_ID (y API_USER_NAME) en .env: el create exige x-afex-user-id");
        return;
      }
      const id = "API-REM01";
      const dir = path.join(paths.runEvidence, env.runId, id);
      const log = new RemittanceCallLog();
      const quote = API_REMITTANCE_QUOTE;
      const recipient = seededPerson(`${id}:beneficiario`);
      const record: ScenarioRecord = {
        scenario: { id, name: "API remesas: cotizar, completar campos y crear giro hasta PRE-GIRO" },
        beneficiary: { name: recipient.name, surname: recipient.surname },
        chosenRow: "",
        giroCode: "",
        createdGiro: "",
        attempts: [],
        observations: ["Giro creado por API hasta `create`: queda en PRE-GIRO, sin recaudar."],
        error: "",
        failureKind: "",
        runId: env.runId,
      };

      const feelookup = await test.step("POST feelookup", () =>
        log.call(request, "POST", "/v1/remittance/feelookup", {
          data: {
            amount: seededInt(`${id}:monto`, quote.amountMin, quote.amountMax),
            branchId: API_BRANCH.id,
            branchCode: API_BRANCH.code,
            receiverCountry: quote.receiverCountry,
            receiverCity: quote.receiverCity,
            methodPayment: quote.methodPayment,
            originCurrency: quote.originCurrency,
            includeFee: quote.includeFee,
            partnerCode: REMITTANCE_PARTNER_CODE,
          },
        })
      );
      // 206 = hay cotizaciones, algunas excluidas por reglas de negocio (el front recibe lo mismo)
      expect([200, 206]).toContain(feelookup.status);
      const lookup = (feelookup.body as FeelookupBody).data?.data;
      const chosen = lookup?.quotes?.find((q) => q.agent?.id === quote.agentId);
      expect(lookup?.id, "feelookup sin id").toBeTruthy();
      expect(chosen, `la cotización no trae el agente ${quote.agentId}`).toBeDefined();
      record.chosenRow = `${chosen?.agent?.name ?? quote.agentId} · quoteId ${chosen?.id}`;

      const fields = await test.step("POST feelookup/fields", () =>
        log.call(request, "POST", "/v1/remittance/feelookup/fields", { data: { feelookupId: lookup?.id, quoteId: chosen?.id } })
      );
      expect(fields.status).toBe(200);
      const required = (fields.body as FieldsBody).data?.data;
      expect(Array.isArray(required), "fields debe devolver un arreglo").toBe(true);
      expect(required, `el agente ${quote.agentId} pidió campos extra que este test no completa`).toEqual([]);

      const create = await test.step("POST create", () =>
        log.call(request, "POST", "/v1/remittance/create", {
          headers: { "x-afex-user-id": apiUserId },
          data: {
            id: lookup?.id,
            quoteId: chosen?.id,
            sender: {
              corporateCode: API_CUSTOMER.corporateCode,
              identification: API_CUSTOMER.identification,
              identificationType: API_CUSTOMER.identificationType,
              isNotPresent: true,
            },
            agentFields: {
              recipientCityCode: API_PERU_RECIPIENT.cityCode,
              recipientCityDdi: API_PERU_RECIPIENT.cityDdi,
              recipientCountryAlpha2Code: API_PERU_RECIPIENT.countryAlpha2Code,
              recipientCountryDdi: API_PERU_RECIPIENT.countryDdi,
              recipientNames: recipient.name,
              recipientSurnames: recipient.surname,
            },
            userFullName: signerName(),
          },
        })
      );
      const created = (create.body as CreateBody).data?.data;
      const giroCode = typeof created?.transferCode === "string" ? created.transferCode : "";
      // El código del giro se guarda en cuanto existe: es el único registro del giro real que queda en staging
      record.giroCode = giroCode;
      record.createdGiro = giroCode;
      log.save(dir, record);
      test.info().annotations.push({ type: "giro", description: giroCode });

      expect(create.status, `create respondió ${JSON.stringify(create.body).slice(0, 300)}`).toBe(200);
      expect(giroCode).toMatch(new RegExp(`^${API_BRANCH.code}\\d+$`));
      expect(created?.state).toBe("PRE-GIRO");

      // Revisión en el servicio: el detalle debe ser el mismo que devolvió el create (salvo campos de avance)
      const check = await checkGiroInService(request, { giroCode, dir, source: "test", reference: { label: "create", detail: created as GiroDetail } });
      record.serviceCheck = check.summary;
      log.save(dir, record);
      test.info().annotations.push({ type: "service-check", description: describeCheck(check.summary) });
      expect(check.summary.status, describeCheck(check.summary)).toBe("ok");
      expect(check.summary.state).toBe("PRE-GIRO");
      expect(check.summary.collectedACW).toBe(false);
    });
  });
});
