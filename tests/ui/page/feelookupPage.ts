import { expect, Locator, Page, test } from "@playwright/test";
import { AntSelectHelpers } from "../../../utils/helpers/antSelect.helper";
import { AfexModalHelper } from "../../../utils/helpers/afexModal.helper";
import { seededInt } from "../../../utils/helpers/seed.helper";
import { rowMatchesFilters } from "../../../utils/helpers/quoteRow.helper";
import { env } from "../../../utils/config/env";
import { TEST_TIMEOUTS } from "../../../utils/constants/timeouts";
import { AMOUNT_RANGES } from "../../data/common.data";
import {
  AmountType,
  MethodPayment,
  Currency,
  CurrencySelect,
} from "../../types/feelookup.types";

export class FeelookupPage {

  private readonly afexModal: AfexModalHelper;
  private readonly antSelect: AntSelectHelpers;
  private readonly page: Page;
  private readonly feelookupForm: Locator;
  private readonly countryInput: Locator;
  private readonly cityInput: Locator;
  private readonly methoPaymentAll: Locator;
  private readonly methodPaymentPickup: Locator;
  private readonly methodPaymentDeposit: Locator;
  private readonly amountToSend: Locator;
  private readonly amounttoReceive: Locator;
  private readonly inputAmountToSend: Locator;
  private readonly inputAmountToReceive: Locator;
  private readonly inputPromocode: Locator;
  private readonly optionReceiveCurrencyEUR: Locator;
  private readonly inputSearchClient: Locator;
  private readonly textClientFound: Locator;
  private readonly btnClientNotPresent: Locator;
  private readonly btnClientRefuse: Locator;
  private readonly btnSearchQuotations: Locator;
  private readonly tableAgents: Locator;
  private readonly tableAgentsRows:Locator;
  private readonly btnNext:Locator;
  private readonly checkIncludeFee: Locator;

  constructor(page: Page) {
    this.page = page;
    this.antSelect = new AntSelectHelpers(page);
    this.afexModal = new AfexModalHelper(page);
    this.feelookupForm = page.getByRole("link", { name: "Cotizar un envío" });
    this.countryInput = page.getByRole("combobox", {name: "* País de destino",});
    this.cityInput = page.getByRole("combobox", { name: "* Ciudad" });
    this.methoPaymentAll = page.locator("label").filter({ hasText: "Todos" });
    this.methodPaymentDeposit = page.locator("label").filter({ hasText: "Depósito" });
    this.methodPaymentPickup = page.locator("label").filter({ hasText: "Efectivo" });
    this.amountToSend = page.getByText("Monto a enviar");
    this.amounttoReceive = page.getByText("Monto a recibir");
    this.checkIncludeFee = page.getByRole('checkbox', { name: "Incluir tarifa  " });
    this.inputAmountToSend = page.locator("//input[contains(@id,'form_item_amount')]");
    this.inputAmountToReceive = page.locator("//input[contains(@id,'form_item_receiveAmount')]");
    this.inputPromocode = page.getByRole('textbox', { name: 'Promocode' })
    this.optionReceiveCurrencyEUR = page.locator("//input[contains(@id,'form_item_receiveAmount')]/ancestor::div[contains(@class,'ant-form-item')]//div[contains(@class,'ant-select-selector')]");
    this.inputSearchClient = page.locator("//input[contains(@placeholder,'Buscar..')]");
    this.textClientFound = page.locator("//span[contains(@class,'client-name')]");
    this.btnClientNotPresent = page.getByTestId("noPresentialClientButton");
    this.btnClientRefuse = page.getByTestId("rejectFingerprintClientButton");
    this.btnSearchQuotations = page.locator("//span[contains(.,'Buscar')]");
    this.tableAgents = page.locator("div.ant-table-content tbody.ant-table-tbody");
    this.tableAgentsRows= page.locator("tbody.ant-table-tbody tr")
    this.btnNext= page.getByTestId('vnavigator-next')
  }

  /** Puerta de arranque: el primer render de plus-web puede tardar más de los 5 s por defecto de `expect`. */
  async expectFeelookupFormVisible() {
    await expect(this.feelookupForm).toBeVisible({ timeout: TEST_TIMEOUTS.ELEMENT_VISIBLE });
  }

  async typeCountry(country: string) {
    await this.countryInput.waitFor({ state: 'attached', timeout: TEST_TIMEOUTS.ELEMENT_ATTACHED });
    await this.countryInput.click();
    await this.countryInput.fill(country);
    await this.antSelect.selectByText(country);
  }

  async typeCity(city: string) {
    await this.cityInput.fill(city);
    await this.antSelect.selectByText(city);
  }

  async clickOnMethodPickup() {
    await this.methodPaymentPickup.click();
  }
  async clickOnMethodDeposit() {
    await this.methodPaymentDeposit.click();
  }

  async clickOnMethodAll() {
    await this.methoPaymentAll.click();
  }
  async selectMethodPayment(method: MethodPayment) {
    switch (method) {
      case "Efectivo":
        await this.clickOnMethodPickup();
        return;
      case "Depósito":
        await this.clickOnMethodDeposit();
        return;
      case "Todos":
        await this.clickOnMethodAll();
        return;
      default:
        throw new Error(`Method payment invalid: ${method}`);
    }
  }
  async clickOnAmountType(type: AmountType) {
    switch (type) {
      case "Enviar":
        await this.amountToSend.click();
        break;

      case "Recibir":
        await this.amounttoReceive.click();
        break;

      default:
        throw new Error(`Amount type invalid: ${type}`);
    }
  }

  async typeAmountToSend(amount: string) {
    await this.inputAmountToSend.fill(amount);
  }
  async typeAmountToReceive(amount: string) {
    await this.inputAmountToReceive.fill(amount);
  }
  async typePromocode(code: string){
    await this.inputPromocode.fill(code)
  }

  async expectReceiveCurrencyIsEUR(): Promise<void> {
    await expect(this.optionReceiveCurrencyEUR).toContainText('EUR', { timeout: TEST_TIMEOUTS.NORMAL_OPERATION });
  }

  /** Monto de prueba de la moneda (rango en `AMOUNT_RANGES`), reproducible con SEED según el título del test; `TEST_AMOUNT` lo fija. */
  async typeRandomAmount(currency: Currency): Promise<void> {
    const [min, max] = AMOUNT_RANGES[currency];
    const amount = env.testAmount ?? String(seededInt(`${test.info().titlePath.join(" › ")}:monto`, min, max));
    if (currency === "USD" || currency === "CLP") {
      await this.typeAmountToSend(amount);
    } else {
      await this.typeAmountToReceive(amount);
    }
  }


  async selectReceiveCurrencyEUR(): Promise<void> {
    await this.optionReceiveCurrencyEUR.waitFor({ state: 'visible', timeout: TEST_TIMEOUTS.ELEMENT_ATTACHED });
    await this.optionReceiveCurrencyEUR.click();
    await this.page
      .locator('.ant-select-dropdown:visible .ant-select-item-option')
      .filter({ hasText: 'EUR' })
      .click();
  }

  async typeClient(client: string) {
    await this.inputSearchClient.waitFor({ state: 'attached', timeout: TEST_TIMEOUTS.ELEMENT_ATTACHED });
    await this.page.evaluate(() => window.scrollTo(0, 0));
    await this.inputSearchClient.click();
    await this.inputSearchClient.fill(client);
    await this.inputSearchClient.press("Enter");
  }

  async clickOnClientFound() {
    // El front marca al cliente como seleccionado solo cuando termina de cargar GET /clients/{id} y /client/{id}/documents:
    // antes de eso «Siguiente» no avanza y avisa «Seleccione cliente» (sin error visible). Con el cliente empresa, que no pasa por
    // «Cliente no presente», el test llegaba antes y se quedaba esperando el formulario del beneficiario.
    const clientLoaded = this.page.waitForResponse((r) => /\/client\/[^/]+\/documents(\?|$)/.test(r.url()), { timeout: 20_000 }).catch(() => undefined);
    await this.textClientFound.waitFor({ state: 'visible', timeout: TEST_TIMEOUTS.NORMAL_OPERATION });
    try {
      await this.textClientFound.click({ timeout: 5_000 });
    } catch {
      // La página puede desplazarse sola al cargar las cotizaciones y dejar el resultado
      // fuera del viewport: se vuelve arriba y se hace el click directo sobre el elemento.
      await this.page.evaluate(() => window.scrollTo(0, 0));
      await this.textClientFound.evaluate((el) => (el as HTMLElement).click());
    }
    await clientLoaded;
  }
  async clickOnClientNotPresent() {
    await this.btnClientNotPresent.click();
  }
  async clickOnClientRefuse() {
    await this.btnClientRefuse.click();
  }
  async clickOnSearchQuotations() {
    await this.btnSearchQuotations.click();
  }
  async clickOnIncludeFee(){
    await this.checkIncludeFee.click();
  }
  async checkAgentQuotes() {
    try {
      await expect(this.tableAgents).toBeVisible({ timeout: TEST_TIMEOUTS.NORMAL_OPERATION });
    } catch {
      throw new Error("No se encontraron cotizaciones disponibles");
    }
  }
  async hasAgentQuote(agents: string | string[],transaction?: MethodPayment): Promise<void> {
    // Normalizar a array para facilitar el procesamiento
    const agentList = Array.isArray(agents) ? agents : [agents];
    await expect(this.tableAgentsRows.first()).toBeVisible({ timeout: TEST_TIMEOUTS.NORMAL_OPERATION});
    const rowCount = await this.tableAgentsRows.count();

    const allRowsText = await Promise.all(
      Array.from({ length: rowCount }, (_, i) => 
        this.tableAgentsRows.nth(i).innerText()
      )
    );

    // Verifica si alguno de los agentes existe
    const foundAgent = agentList.find(agent => 
      allRowsText.some(rowText => {
        if (transaction) {
          return rowText.includes(agent) && rowText.includes(transaction);
        }
        return rowText.includes(agent);
      })
    );

    if (!foundAgent) {
      const agentNames = agentList.join(", ");
      const transactionText = transaction ? ` con transacción: ${transaction}` : "";
      throw new Error(
        `No se encontró cotización para ninguno de los agentes: ${agentNames}${transactionText}`
      );
    }
  }

   async selectAgentQuote(
    agent: string,
    transaction: MethodPayment
  ): Promise<void> {
    // Espera a que la tabla tenga filas
    await expect(this.tableAgentsRows.first()).toBeVisible({ timeout: TEST_TIMEOUTS.NORMAL_OPERATION });
    const rowCount = await this.tableAgentsRows.count();

    for (let i = 0; i < rowCount; i++) {
      const row = this.tableAgentsRows.nth(i);
      const rowText = await row.innerText();

      if (rowText.includes(agent) && rowText.includes(transaction)) {
        const radio = row.locator('input.ant-radio-input');
        const radioWrapper = row.locator('label.ant-radio-wrapper');
        await radioWrapper.click();
        await expect(radio).toBeChecked();
        if (await this.afexModal.isVisible()) {
          await this.afexModal.closeIfVisible();
        }
        return;
      }
    }

    throw new Error(
      `Cotización no disponible para agente: ${agent} y transacción: ${transaction}`
    );
  }
  async selectAgentByName(agent: string): Promise<void> {
    await expect(this.tableAgentsRows.first()).toBeVisible({ timeout: TEST_TIMEOUTS.NORMAL_OPERATION });

    while (true) {
      const rowCount = await this.tableAgentsRows.count();
      for (let i = 0; i < rowCount; i++) {
        const row = this.tableAgentsRows.nth(i);
        const rowText = await row.innerText();
        if (rowText.includes(agent)) {
          const radio = row.locator('input.ant-radio-input');
          const radioWrapper = row.locator('label.ant-radio-wrapper');
          await radioWrapper.click();
          await expect(radio).toBeChecked();
          if (await this.afexModal.isVisible()) {
            await this.afexModal.closeIfVisible();
          }
          return;
        }
      }

      const nextBtn = this.page.locator('.ant-pagination-next button');
      const isDisabled = await nextBtn.isDisabled();
      if (isDisabled) {
        throw new Error(`Cotización no disponible para agente: ${agent}`);
      }
      await nextBtn.click();
      await this.tableAgentsRows.first().waitFor({ state: 'visible', timeout: TEST_TIMEOUTS.NORMAL_OPERATION });
    }
  }

  /** Moneda del monto a enviar (USD o CLP) junto al campo «Envía». */
  async selectSendCurrency(currency: CurrencySelect): Promise<void> {
    const selector = this.page.locator(
      "//input[contains(@id,'form_item_amount')]/ancestor::div[contains(@class,'ant-form-item')]//div[contains(@class,'ant-select-selector')]"
    );
    await selector.click();
    await this.page.locator(".ant-select-dropdown:visible .ant-select-item-option").filter({ hasText: currency }).first().click();
  }

  /** «Moneda a recaudar» (CLP o USD) que aparece al cotizar por «Monto a recibir». */
  async selectCollectCurrency(currency: CurrencySelect): Promise<void> {
    await this.page.locator(`input[type='radio'][value='${currency}']`).locator("xpath=ancestor::label").click();
  }

  /**
   * Elige la fila de cotización que contiene TODOS los textos indicados (sin distinguir
   * mayúsculas ni tildes), recorriendo las páginas de la tabla. Un texto que empieza con «!» NO debe
   * aparecer en la fila. Devuelve el texto de la fila.
   * Ej.: selectQuoteRow("Interbank", "Efectivo", "PEN") · selectQuoteRow("Afex Pay", "Depósito", "!Wallet").
   */
  async selectQuoteRow(...filters: string[]): Promise<string> {
    await expect(this.tableAgentsRows.first()).toBeVisible({ timeout: TEST_TIMEOUTS.NORMAL_OPERATION });
    const firstPageButton = this.page.locator(".ant-pagination-item-1");
    if ((await firstPageButton.count()) > 0) await firstPageButton.click().catch(() => {});

    for (let guard = 0; guard < 15; guard++) {
      const rowCount = await this.tableAgentsRows.count();
      for (let i = 0; i < rowCount; i++) {
        const row = this.tableAgentsRows.nth(i);
        const rowText = (await row.innerText()).replace(/\s+/g, " ").trim();
        if (rowMatchesFilters(rowText, filters)) {
          await row.locator("label.ant-radio-wrapper").click();
          await expect(row.locator("input.ant-radio-input")).toBeChecked();
          if (await this.afexModal.isVisible()) await this.afexModal.closeIfVisible();
          return rowText;
        }
      }
      const nextBtn = this.page.locator(".ant-pagination-next button");
      if ((await nextBtn.count()) === 0 || (await nextBtn.isDisabled())) break;
      await nextBtn.click();
      await this.tableAgentsRows.first().waitFor({ state: "visible", timeout: TEST_TIMEOUTS.NORMAL_OPERATION });
    }
    throw new Error(`Cotización no disponible para: ${filters.join(" + ")}`);
  }

  async clickOnBtnNext(){
   await this.btnNext.click()
  }
}
