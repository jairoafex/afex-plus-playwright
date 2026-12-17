import { Page, Locator } from '@playwright/test';
import { TEST_TIMEOUTS } from '../constants/timeouts';

export class AfexModalHelper {
  private readonly page: Page;
  private readonly modal: Locator;
  private readonly closeButton: Locator;
  private readonly modalMain:Locator;
  private readonly modalWithSuggestions:Locator;
  private readonly modalBtnConfirm:Locator
  private readonly modalBtnDismiss:Locator
  private readonly modaldefaultError:Locator;
  private readonly antSpinSpinning:Locator;
  private readonly unexpectedErrorModal:Locator;

  constructor(page: Page) {
    this.page = page;
    this.modal = page.locator('#afex-modal');
    this.closeButton = this.modal.locator('button.close');
    this.modalMain= this.page.locator('.afex-modal__main')
    this.modalWithSuggestions= page.locator("//div[contains(@class,'afex-modal-with-suggestions')]")
    this.modalBtnConfirm= page.getByTestId('afex-modal-button-confirm')
    this.modalBtnDismiss= page.getByTestId('afex-modal-button-dismiss')
    this.modaldefaultError =page.locator("//div[contains(@class,'error-modal')]")
    this.antSpinSpinning= this.page.locator(".ant-spin-spinning")
    this.unexpectedErrorModal = page.locator("#afex-modal, .ant-modal, .error-modal").filter({ hasText: /Ocurri[oó] un error/ }).first();
  }

  async isVisible(): Promise<boolean> {
    return this.modal.isVisible().catch(() => false);
  }

  async closeIfVisible(): Promise<void> {
    if (await this.isVisible()) {
      await this.closeButton.click();
    }
  }

  async expectModalWithSuggestionsNotVisible(): Promise<void> {
    await this.modalWithSuggestions.waitFor({ state: 'hidden', timeout: TEST_TIMEOUTS.LOADING_SPINNER });
  }
  async expectModalMainNotVisible(): Promise<void> {
    try {
      await this.modalMain.waitFor({ state: 'hidden', timeout: TEST_TIMEOUTS.MODAL_OPERATION });
    } catch {
      console.warn('Modal tardó más de lo esperado en desaparecer');
    }
  }
  async clickConfirmButton(): Promise<void> {
    await this.modalBtnConfirm.click();
  }

  async expectModalErrorVisible(): Promise<boolean> {
    try {
      await this.modaldefaultError.waitFor({ state: 'visible', timeout: TEST_TIMEOUTS.MODAL_OPERATION });
      return true;
    } catch {
      return false;
    }
  }

  async waitForSpinnerToDisappear(): Promise<void> {
    try {
      await this.antSpinSpinning.waitFor({ state: 'visible', timeout: TEST_TIMEOUTS.ELEMENT_VISIBLE }).catch(() => {});
      await this.antSpinSpinning.waitFor({ state: 'hidden', timeout: TEST_TIMEOUTS.LOADING_SPINNER });
    } catch  {
      throw new Error('El spinner tardó más de lo esperado en desaparecer');
    }
  }

  async dismissErrorWithCancelIfVisible(timeout = 5_000): Promise<void> {
    try {
      await this.modaldefaultError.waitFor({ state: 'visible', timeout });
      await this.modalBtnDismiss.click();
      await this.modaldefaultError.waitFor({ state: 'hidden', timeout: TEST_TIMEOUTS.MODAL_OPERATION });
    } catch {
      // No apareció error
    }
  }

  /**
   * Cierra con «Aceptar» los modales de error que aparezcan (hasta 3 seguidos) y devuelve
   * el texto de cada uno, para dejarlos como observación en la evidencia.
   */
  async dismissErrorIfVisible(timeout = 8_000): Promise<string[]> {
    const messages: string[] = [];
    let wait = timeout;
    for (let i = 0; i < 3; i++) {
      try {
        await this.modaldefaultError.first().waitFor({ state: 'visible', timeout: wait });
      } catch {
        break;
      }
      const text = (await this.modaldefaultError.first().innerText().catch(() => '')).replace(/\s+/g, ' ').trim();
      if (text) messages.push(text);
      await this.modalBtnConfirm.click();
      await this.modaldefaultError.first().waitFor({ state: 'hidden', timeout: TEST_TIMEOUTS.MODAL_OPERATION }).catch(() => {});
      wait = 3_000;
    }
    return messages;
  }

  /** Espera el modal «Ocurrió un error» (p. ej. tras un fallo de recaudación). Rechaza si no aparece a tiempo. */
  async waitForUnexpectedError(timeout: number): Promise<void> {
    await this.unexpectedErrorModal.waitFor({ state: 'visible', timeout });
  }

  async readUnexpectedErrorText(): Promise<string> {
    return (await this.unexpectedErrorModal.innerText().catch(() => '')).replace(/\s+/g, ' ').trim();
  }

  /**
   * Texto del botón del modal de error de recaudación: «Reintentar» (el giro sigue en PREGIRO y el front vuelve a
   * confirmar) o «Entendido» (el giro ya no está en PREGIRO: el front cierra la recaudación y vuelve al resumen).
   */
  async readUnexpectedErrorButton(): Promise<string> {
    return (await this.modalBtnConfirm.innerText({ timeout: 3_000 }).catch(() => '')).trim();
  }

  /** Acepta (cierra) el modal de error si sigue abierto. */
  async acceptUnexpectedError(): Promise<void> {
    await this.modalBtnConfirm.click({ timeout: 3_000 }).catch(() => {});
  }
}
