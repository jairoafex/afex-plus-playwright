import { test } from "../../fixtures";
import { TRANSFERENCIA_SCENARIOS } from "../../data/transferencia.data";
import { scenarioOptions } from "../../data/scenario-defaults";
import { COLLECT_POLICY } from "../../../utils/constants/timeouts";

/**
 * Recaudación por transferencia bancaria: crea un giro real, queda PRE-GIRO con los datos bancarios y el test acepta la
 * transferencia en «Transferencias» (SVT). Todo automático; debe terminar dentro de los 15 minutos que se le informan al cliente.
 */
test.describe("Transferencia bancaria — recaudación a verificar (SVT)", { tag: ["@transferencia", "@svt", "@peru", "@agr-13030", "@giro"] }, () => {
  // Cada corrida crea un giro real en staging: un reintento automático crearía otro.
  test.describe.configure({ retries: 0, timeout: COLLECT_POLICY.TEST_TIMEOUT });

  for (const sc of TRANSFERENCIA_SCENARIOS) {
    test(`${sc.id} | ${sc.name}`, scenarioOptions(sc), async ({ scenarioFlow }) => {
      await scenarioFlow.run(sc);
    });
  }
});
