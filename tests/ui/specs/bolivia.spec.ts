import { test } from "../../fixtures";
import { BOLIVIA_SCENARIOS } from "../../data/bolivia.data";
import { scenarioOptions } from "../../data/scenario-defaults";
import { COLLECT_POLICY } from "../../../utils/constants/timeouts";

// Cotizador y cadena de montos (AGR-13030): cotización → resumen → recaudación → giro → detalle.
test.describe("Bolivia — cotizador y cadena de montos", { tag: ["@bolivia", "@cotizador", "@agr-13030", "@giro"] }, () => {
  // Cada corrida crea un giro real en staging: un reintento automático crearía otro.
  test.describe.configure({ retries: 0, timeout: COLLECT_POLICY.TEST_TIMEOUT });

  for (const sc of BOLIVIA_SCENARIOS) {
    test(`${sc.id} | ${sc.name}`, scenarioOptions(sc), async ({ scenarioFlow }) => {
      await scenarioFlow.run(sc);
    });
  }
});
