import { test } from "../../fixtures";
import { CHILE_SCENARIOS } from "../../data/chile.data";
import { scenarioOptions } from "../../data/scenario-defaults";
import { COLLECT_POLICY } from "../../../utils/constants/timeouts";

// Giros nacionales (AGR-13030, PRUEBAS.md §3.11): Chile, envía y recibe CLP con «Afex Giros Matriz» (Casa Matriz).
test.describe("Chile — giros nacionales (Casa Matriz)", { tag: ["@chile", "@cotizador", "@agr-13030", "@giro"] }, () => {
  // Cada corrida crea un giro real en staging: un reintento automático crearía otro.
  test.describe.configure({ retries: 0, timeout: COLLECT_POLICY.TEST_TIMEOUT });

  for (const sc of CHILE_SCENARIOS) {
    test(`${sc.id} | ${sc.name}`, scenarioOptions(sc), async ({ scenarioFlow }) => {
      await scenarioFlow.run(sc);
    });
  }
});
