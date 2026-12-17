import { test as base } from "@playwright/test";
import * as path from "path";
import { FeelookupPage } from "../ui/page/feelookupPage";
import { BeneficiaryPage } from "../ui/page/beneficiaryPage";
import { TransferCollectionPage } from "../ui/page/transferCollectionPage";
import { TransferDetailsPage } from "../ui/page/transferDetailsPage";
import { CompliancePage } from "../ui/page/compliancePage";
import { SvtTransfersPage } from "../ui/page/svtTransfersPage";
import { CollectionFlow } from "../ui/flows/collection.flow";
import { ScenarioFlow } from "../ui/flows/scenario.flow";
import { AfexModalHelper } from "../../utils/helpers/afexModal.helper";
import { NetworkEvidence } from "../../utils/helpers/networkEvidence.helper";
import { env, paths } from "../../utils/config/env";
import { evidenceId, finalizeEvidence } from "./finalizeEvidence";

interface UiFixtures {
  feelookupPage: FeelookupPage;
  beneficiaryPage: BeneficiaryPage;
  transferCollectionPage: TransferCollectionPage;
  transferDetailsPage: TransferDetailsPage;
  compliancePage: CompliancePage;
  svtTransfersPage: SvtTransfersPage;
  afexModal: AfexModalHelper;
  /** Red capturada + capturas de etapa; ver finalizeEvidence para la política de escritura. */
  evidence: NetworkEvidence;
  collectionFlow: CollectionFlow;
  scenarioFlow: ScenarioFlow;
  /** Abre plus-web y deja listo el cotizador; omite el test si la app no responde. */
  app: void;
}

export const test = base.extend<UiFixtures>({
  feelookupPage: async ({ page }, use) => use(new FeelookupPage(page)),
  beneficiaryPage: async ({ page }, use) => use(new BeneficiaryPage(page)),
  transferCollectionPage: async ({ page }, use) => use(new TransferCollectionPage(page)),
  transferDetailsPage: async ({ page }, use) => use(new TransferDetailsPage(page)),
  compliancePage: async ({ page }, use) => use(new CompliancePage(page)),
  svtTransfersPage: async ({ page }, use) => use(new SvtTransfersPage(page)),
  afexModal: async ({ page }, use) => use(new AfexModalHelper(page)),

  evidence: async ({ page }, use, testInfo) => {
    const id = evidenceId(testInfo.titlePath.slice(1), testInfo.annotations);
    const evidence = new NetworkEvidence(page, path.join(paths.runEvidence, env.runId, id), { id, name: testInfo.title });
    await use(evidence);
    await finalizeEvidence(evidence, testInfo, page.request);
  },

  collectionFlow: async ({ page, transferCollectionPage, afexModal, evidence }, use) =>
    use(new CollectionFlow(page, transferCollectionPage, afexModal, evidence)),

  scenarioFlow: async (
    { page, feelookupPage, beneficiaryPage, transferCollectionPage, transferDetailsPage, compliancePage, svtTransfersPage, afexModal, collectionFlow, evidence },
    use
  ) =>
    use(
      new ScenarioFlow({
        page,
        feelookupPage,
        beneficiaryPage,
        transferCollectionPage,
        transferDetailsPage,
        compliancePage,
        svtTransfersPage,
        afexModal,
        collectionFlow,
        evidence,
      })
    ),

  // `evidence` va primero para que la red se registre desde la carga inicial
  app: [
    async ({ page, evidence: _evidence, feelookupPage }, use) => {
      if (env.faultConfirmCut) {
        // Simula el corte del `confirm`: la petición completa en el backend y el navegador la ve fallar (status 0). Solo la primera vez.
        let cut = false;
        await page.route(/\/proxy-remittance-v1\/confirm$/, async (route) => {
          if (cut) return route.continue();
          cut = true;
          await route.fetch();
          return route.abort("failed");
        });
      }
      const response = await page.goto(env.baseUrl).catch(() => null);
      // eslint-disable-next-line playwright/no-skipped-test -- omisión condicional: sin plus-web no hay qué probar
      base.skip(!response?.ok(), `No se puede conectar a ${env.baseUrl}. Levanta plus-web antes de ejecutar.`);
      await feelookupPage.expectFeelookupFormVisible();
      await use();
    },
    { auto: true },
  ],
});

export { expect } from "@playwright/test";
