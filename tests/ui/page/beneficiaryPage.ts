import { expect, Locator, Page } from "@playwright/test";
import { TEST_TIMEOUTS } from "../../../utils/constants/timeouts";
import {
  AccountType,
  IdentificationType,
} from "../../types/beneficiary.types";
import { AntSelectHelpers } from "../../../utils/helpers/antSelect.helper";
import { AfexModalHelper } from "../../../utils/helpers/afexModal.helper";


export class BeneficiaryPage {
  private readonly antSelect: AntSelectHelpers;
  private readonly afexmodalHelper:AfexModalHelper;

  private readonly page: Page;
  private readonly beneficiaryListContainer: Locator;
  private readonly btnNewBeneficiary: Locator;
  private readonly inputBeneficiaryName: Locator;
  private readonly inputBeneficiarySurname: Locator;
  private readonly dropdownIdentificationType: Locator;
  private readonly inputBenficiaryId: Locator;
  private readonly inputBeneficiaryPhone: Locator;
  private readonly inputYapePhone: Locator;
  private readonly inputWalletPhone: Locator;
  private readonly inputAccountNumber: Locator;
  private readonly dropdownAccountType: Locator;
  private readonly dropdownBeneficiaryType: Locator;
  private readonly dropdownWallet: Locator;
  private readonly inputBankName: Locator;
  private readonly inputBankNameText: Locator;
  private readonly inputAddress: Locator;
  private readonly dropdownBeneficiaryRelation: Locator;
  private readonly dropdownSourceFunds: Locator;
  private readonly dropdownPurposeSelect: Locator;
  private readonly inputPurpose: Locator;
  private readonly btnContinue: Locator;
  private readonly summaryTransferContainer: Locator;

  constructor(page: Page) {
    this.page = page;
    this.antSelect = new AntSelectHelpers(page);
    this.afexmodalHelper= new AfexModalHelper(page);
    this.beneficiaryListContainer = page.locator("div .ant-spin-container");
    this.btnNewBeneficiary = page.locator("//button[.//span[normalize-space()='Nuevo Beneficiario']]");
    this.inputBeneficiaryName = page.getByRole("textbox", { name: "* Nombre", exact: true });
    this.inputBeneficiarySurname = page.getByRole("textbox", {name: "* Apellidos"});
    this.dropdownIdentificationType = page.getByRole("combobox", {name: "* Tipo de identificación"});
    this.inputBenficiaryId = page.getByRole("textbox", {name: "* Número de identificación"});
    this.inputBeneficiaryPhone = page.locator("//input[contains(@id,'form_item_recipientPhone')]");
    this.inputYapePhone = page.getByLabel("Teléfono asociado a Yape");
    this.inputWalletPhone = page.getByLabel("Teléfono asociado a la cuenta");
    this.inputAccountNumber = page.locator("//input[contains(@id,'form_item_receiverAccountNumber')]");
    this.dropdownAccountType = page.locator("//input[@id='form_item_accountType' or @id='form_item_receiverAccountType']");
    this.inputPurpose= page.getByRole('textbox', { name: '* Propósito de la transacción' })
    this.inputBankName = page.locator("//input[@id='form_item_receiverBankCode']/ancestor::div[contains(@class,'ant-select')][1]");
    this.inputBankNameText = page.getByPlaceholder("Ingrese nombre del banco");
    this.inputAddress = page.getByRole("textbox", { name: "* Dirección del beneficiario" });
    this.dropdownBeneficiaryRelation = page.locator("//input[@id='form_item_beneficiaryRelationship']/ancestor::div[contains(@class,'ant-select')][1]");
    this.dropdownSourceFunds = page.locator("//input[@id='form_item_fundsSource']/ancestor::div[contains(@class,'ant-select')][1]");
    this.dropdownPurposeSelect = page.locator("//input[@id='form_item_purpose']/ancestor::div[contains(@class,'ant-select')][1]");
    this.btnContinue = page.locator("(//span[contains(.,'Continuar')])[1]");
    this.summaryTransferContainer = page.locator(".summary-container");
    this.dropdownWallet = page.locator("//input[@id='form_item_providerCode']/ancestor::div[contains(@class,'ant-select')][1]");
    this.dropdownBeneficiaryType = page.locator("//input[@id='form_item_receiverType']/ancestor::div[contains(@class,'ant-select')][1]");
  }
  async checkBeneficiaryForm(): Promise<void> {
    await expect(this.beneficiaryListContainer).toHaveCount(1);
    await this.afexmodalHelper.waitForSpinnerToDisappear();
  }

  async clickOnRegisterNewBeneficiary(): Promise<void> {
    await this.btnNewBeneficiary.click();
  }

  async typeRealBeneficiaryName(name:string): Promise<void> {
    await this.inputBeneficiaryName.fill(name);
  }

  async typeRealBeneficiarySurname(surname:string): Promise<void> {
    await this.inputBeneficiarySurname.fill(surname);
  }

  async typeBeneficiaryIdentification(identification: string): Promise<void> {
    await this.inputBenficiaryId.fill(identification);
  }

  async selectIdentificationType(type: IdentificationType): Promise<void> {
    await this.dropdownIdentificationType.waitFor({ state: 'attached', timeout: TEST_TIMEOUTS.ELEMENT_ATTACHED });
    await this.dropdownIdentificationType.click();
    await this.antSelect.selectByText(type);
  }

  async typeBeneficiaryPhone(phone: string): Promise<void> {
    await this.inputBeneficiaryPhone.fill(phone);
  }

  async typeYapePhone(phone: string): Promise<void> {
    await this.inputYapePhone.waitFor({ state: 'attached', timeout: TEST_TIMEOUTS.ELEMENT_ATTACHED });
    await this.inputYapePhone.fill(phone);
  }

  async typeWalletPhone(phone: string): Promise<void> {
    await this.inputWalletPhone.waitFor({ state: 'attached', timeout: TEST_TIMEOUTS.ELEMENT_ATTACHED });
    await this.inputWalletPhone.fill(phone);
  }

  /** Selector «Billetera» del formulario de Afex Pay Wallet (YAPE / PLIN). */
  async selectWallet(wallet: "YAPE" | "PLIN"): Promise<void> {
    await this.dropdownWallet.waitFor({ state: 'attached', timeout: TEST_TIMEOUTS.ELEMENT_ATTACHED });
    await this.dropdownWallet.click();
    await this.antSelect.selectByText(wallet);
    await this.page.locator('.ant-select-dropdown:visible').waitFor({ state: 'hidden', timeout: TEST_TIMEOUTS.NORMAL_OPERATION });
  }

  async typeAccountType(accountType: AccountType): Promise<void> {
    await this.dropdownAccountType.waitFor({ state: 'attached', timeout: TEST_TIMEOUTS.ELEMENT_ATTACHED });
    await this.dropdownAccountType.click();
    await this.antSelect.selectByText(accountType);
  }

  /** «Ciudad del beneficiario» (obligatoria en Terrapay): texto libre. */
  async typeBeneficiaryCity(city: string): Promise<void> {
    await this.fillById("receiverCity", city);
  }

  async typeAccountNumber(accountNumber: string): Promise<void> {
    await this.inputAccountNumber.fill(accountNumber);
  }
  async typeAddress(address: string): Promise<void> {
    await this.inputAddress.fill(address);
  }

  async typeBankNameFreeText(bank: string): Promise<void> {
    await this.inputBankNameText.fill(bank);
  }

  /** «Banco»: según el país es un selector (`receiverBankCode`: España, Alemania) o un texto libre (`bankName`: Estonia, Rumania, Chipre, Finlandia, Hungría). */
  async typeBankAuto(bank: string): Promise<void> {
    const field = this.page.locator("#form_item_receiverBankCode, #form_item_bankName").first();
    await field.waitFor({ state: "attached", timeout: TEST_TIMEOUTS.ELEMENT_VISIBLE });
    if ((await field.getAttribute("id")) === "form_item_receiverBankCode") await this.typeBankName(bank);
    else await this.typeBankNameFreeText(bank);
  }

  async typeBankName(bank: string): Promise<void> {
    await this.searchSelectById("receiverBankCode", bank);
  }

  /** Selector con buscador por su id (listas largas, p. ej. bancos): escribe el texto para filtrar y elige la opción por texto parcial. */
  async searchSelectById(id: string, optionText: string): Promise<void> {
    const select = this.page.locator(`//input[@id='form_item_${id}']/ancestor::div[contains(@class,'ant-select')][1]`);
    await select.waitFor({ state: "attached", timeout: TEST_TIMEOUTS.ELEMENT_ATTACHED });
    await select.click();
    await this.page.locator(`input#form_item_${id}`).fill(optionText);
    await this.antSelect.selectByPartialText(optionText);
    await this.page.locator(".ant-select-dropdown:visible").waitFor({ state: "hidden", timeout: TEST_TIMEOUTS.NORMAL_OPERATION });
  }

  async typeBeneficiaryRelation(relation: string): Promise<void> {
    await this.dropdownBeneficiaryRelation.waitFor({ state: 'attached', timeout: TEST_TIMEOUTS.ELEMENT_ATTACHED });
    await this.dropdownBeneficiaryRelation.click();
    await this.antSelect.selectByText(relation);
  }

  async typeSourceFunds(source: string): Promise<void> {
    await this.dropdownSourceFunds.waitFor({ state: 'attached', timeout: TEST_TIMEOUTS.ELEMENT_ATTACHED });
    await this.dropdownSourceFunds.click();
    await this.antSelect.selectByText(source);
  }

  async typePurpose(purpose: string): Promise<void> {
    await this.inputPurpose.fill(purpose);
  }

  async typePurposeSelect(purpose: string): Promise<void> {
    await this.dropdownPurposeSelect.waitFor({ state: 'attached', timeout: TEST_TIMEOUTS.ELEMENT_ATTACHED });
    await this.dropdownPurposeSelect.click();
    await this.antSelect.selectByText(purpose);
  }

  async typeBeneficiaryType(beneficiary: string): Promise<void> {
    await this.dropdownBeneficiaryType.waitFor({ state: 'attached', timeout: TEST_TIMEOUTS.ELEMENT_ATTACHED });
    await this.dropdownBeneficiaryType.click();
    await this.antSelect.selectByText(beneficiary);
    await this.page.locator('.ant-select-dropdown:visible').waitFor({ state: 'hidden', timeout: TEST_TIMEOUTS.NORMAL_OPERATION });
  }

  /** Escribe en un input del formulario por su id (sin el prefijo form_item_). Ej.: fillById("recipientPhone", "5191..."). */
  async fillById(id: string, value: string): Promise<void> {
    const input = this.page.locator(`#form_item_${id}`);
    await input.waitFor({ state: "visible", timeout: TEST_TIMEOUTS.ELEMENT_VISIBLE });
    await input.fill(value);
  }

  /** Marca una casilla del formulario por su id (declaraciones, por ejemplo `fraudConsent` de MoneyGram). */
  async checkById(id: string): Promise<void> {
    const box = this.page.locator(`#form_item_${id}`);
    await box.waitFor({ state: "attached", timeout: TEST_TIMEOUTS.ELEMENT_VISIBLE });
    await box.check();
  }

  /** Elige una opción (por texto parcial) de un selector del formulario por su id. */
  async selectById(id: string, optionText: string): Promise<void> {
    const select = this.page.locator(`//input[@id='form_item_${id}']/ancestor::div[contains(@class,'ant-select')][1]`);
    await select.waitFor({ state: "attached", timeout: TEST_TIMEOUTS.ELEMENT_ATTACHED });
    await select.click();
    await this.antSelect.selectByPartialText(optionText);
    await this.page.locator(".ant-select-dropdown:visible").waitFor({ state: "hidden", timeout: TEST_TIMEOUTS.NORMAL_OPERATION }).catch(() => {});
  }

  async clickOnContinue(): Promise<void> {
    await this.btnContinue.click();
  }

  async expectSummaryTransferVisible(): Promise<void> {
    await expect(this.summaryTransferContainer).toBeVisible();
  }

  /**
   * Resumen de la transacción: verifica que se vea, cancela el aviso de giro duplicado si aparece y continúa.
   * `onSummary` permite tomar evidencia con el resumen en pantalla.
   */
  async continueFromSummary(onSummary?: () => Promise<void>): Promise<void> {
    await this.expectSummaryTransferVisible();
    await onSummary?.();
    await this.afexmodalHelper.dismissErrorWithCancelIfVisible();
    await this.clickOnContinue();
  }
}
