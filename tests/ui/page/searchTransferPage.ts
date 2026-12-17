import { expect, type Locator, type Page } from "@playwright/test";
import { TEST_TIMEOUTS } from "../../../utils/constants/timeouts";

/**
 * «Buscar giros» (menú Giros): abre el detalle de un giro por su código. Es la vía que el propio front indica para retomar
 * un giro tras un error de recaudación («puede volver a recaudar en pestaña "Buscar giros"») y la de `PRUEBAS.md` §1.4.
 */
export class SearchTransferPage {
  private readonly menuSwitch: Locator;
  private readonly menuLink: Locator;
  private readonly leaveConfirmModal: Locator;
  private readonly leaveConfirmButton: Locator;
  private readonly agentOther: Locator;
  private readonly inputSearch: Locator;
  private readonly inputGiroCode: Locator;

  constructor(page: Page) {
    this.menuSwitch = page.locator(".menu-switch button");
    // Solo el menú lateral: con un giro abierto, el breadcrumb («Giros / Buscar giros / ZB…») repite el texto
    this.menuLink = page.locator("aside a", { hasText: /^Buscar giros$/ });
    // Al salir del cotizador con una cotización activa, el front pide confirmar («¿Está seguro que desea salir…?»)
    this.leaveConfirmModal = page.getByRole("dialog").filter({ has: page.getByRole("heading", { name: "Confirmación" }) });
    this.leaveConfirmButton = this.leaveConfirmModal.getByRole("button", { name: "Aceptar" });
    this.agentOther = page.getByTestId("radio-collecting-agent-other");
    this.inputSearch = page.getByTestId("input-search-transfer");
    this.inputGiroCode = page.locator('input[label="Código del giro"]');
  }

  /** Abre el detalle del giro (agente «AFEX y Otros») y espera a que muestre ese código. */
  async openGiro(code: string): Promise<void> {
    if (!(await this.menuLink.isVisible())) await this.menuSwitch.click({ timeout: TEST_TIMEOUTS.NORMAL_OPERATION });
    await this.menuLink.click({ timeout: TEST_TIMEOUTS.NORMAL_OPERATION });
    // Aparece solo si el flujo de cotización seguía activo
    if (await this.leaveConfirmModal.waitFor({ state: "visible", timeout: TEST_TIMEOUTS.OPTIONAL_MODAL }).then(() => true, () => false)) {
      await this.leaveConfirmButton.click({ timeout: TEST_TIMEOUTS.NORMAL_OPERATION });
    }
    await this.agentOther.click({ timeout: TEST_TIMEOUTS.ELEMENT_VISIBLE });
    await this.inputSearch.fill(code);
    await this.inputSearch.press("Enter");
    await expect(this.inputGiroCode).toHaveValue(code, { timeout: TEST_TIMEOUTS.ELEMENT_VISIBLE });
  }
}
