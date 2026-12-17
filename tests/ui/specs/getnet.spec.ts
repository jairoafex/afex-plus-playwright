import { test } from "../../fixtures";
import { GETNET_SCENARIOS } from "../../data/getnet.data";
import { scenarioOptions } from "../../data/scenario-defaults";
import { COLLECT_POLICY, GETNET_POLICY } from "../../../utils/constants/timeouts";

/**
 * Recaudación con GetNet: crea un giro real y espera (hasta GETNET_POLICY.PAYMENT_WAIT) a que UNA PERSONA pague en la terminal.
 * El aviso sale en la consola como «[GETNET] … PAGUE AHORA …» y queda como anotación del test. Ejecutar solo con alguien frente a la
 * terminal: `npm run tags -- getnet`. No lleva `@agr-13030` para que `npm run tags -- agr-13030` no quede esperando un pago.
 */
test.describe("GetNet — recaudación con terminal", { tag: ["@getnet", "@terminal", "@peru", "@giro"] }, () => {
  // Cada corrida crea un giro real en staging: un reintento automático crearía otro.
  test.describe.configure({ retries: 0, timeout: COLLECT_POLICY.TEST_TIMEOUT + GETNET_POLICY.PAYMENT_WAIT });

  for (const sc of GETNET_SCENARIOS) {
    test(`${sc.id} | ${sc.name}`, scenarioOptions(sc), async ({ scenarioFlow }) => {
      await scenarioFlow.run(sc);
    });
  }
});
