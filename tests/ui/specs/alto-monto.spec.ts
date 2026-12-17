import { test } from "../../fixtures";
import { ALTO_MONTO_SCENARIOS } from "../../data/alto-monto.data";
import { COLLECT_POLICY, COMPLIANCE_POLICY } from "../../../utils/constants/timeouts";
import { recaudacionTag, slug } from "../../data/flow-taxonomy";

/**
 * Monto alto con MoneyGram: crea un giro real y una tarea de Cumplimiento que debe APROBAR UNA PERSONA mientras el test
 * espera (hasta COMPLIANCE_POLICY.APPROVAL_WAIT). El código de la tarea sale en la consola como «[CUMPLIMIENTO] …» y queda
 * como anotación del test. Ejecutar solo con alguien listo para aprobar: `npm run tags -- alto-monto`.
 * No lleva `@agr-13030` para que `npm run tags -- agr-13030` no quede esperando una aprobación.
 */
test.describe("Monto alto — MoneyGram con Cumplimiento", { tag: ["@alto-monto", "@cumplimiento", "@moneygram", "@giro"] }, () => {
  // Cada corrida crea un giro real en staging: un reintento automático crearía otro.
  test.describe.configure({ retries: 0, timeout: COLLECT_POLICY.TEST_TIMEOUT + COMPLIANCE_POLICY.APPROVAL_WAIT });

  for (const sc of ALTO_MONTO_SCENARIOS) {
    test(`${sc.id} | ${sc.name}`, { tag: [`@${sc.id.toLowerCase()}`, `@${slug(sc.country)}`, `@${slug(sc.method)}`, `@${recaudacionTag(sc.collectForm)}`, ...(sc.regression ? ["@regression"] : [])] }, async ({ scenarioFlow }) => {
      await scenarioFlow.run(sc);
    });
  }
});
