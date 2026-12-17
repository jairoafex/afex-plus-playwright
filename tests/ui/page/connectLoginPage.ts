import { expect, Locator, Page } from "@playwright/test";
import { TEST_TIMEOUTS } from "../../../utils/constants/timeouts";

/** Pantalla «Inicio de sesión» de Connect (QA). */
export class ConnectLoginPage {
  private readonly page: Page;
  private readonly inputEmail: Locator;
  private readonly inputPassword: Locator;
  private readonly btnLogin: Locator;
  private readonly btnDenyCookies: Locator;

  constructor(page: Page) {
    this.page = page;
    this.inputEmail = page.getByPlaceholder("Ejemplo: correo@correo.com");
    this.inputPassword = page.getByPlaceholder("Ingresa 6 caracteres numéricos");
    this.btnLogin = page.getByRole("button", { name: "Ingresar" });
    this.btnDenyCookies = page.getByRole("button", { name: "Denegar" });
  }

  async goto(url: string): Promise<void> {
    await this.page.goto(url);
    await expect(this.inputEmail).toBeVisible({ timeout: TEST_TIMEOUTS.ELEMENT_VISIBLE });
  }

  /** Rechaza las cookies no esenciales si el banner aparece. */
  async denyCookiesIfShown(): Promise<void> {
    if (await this.btnDenyCookies.isVisible({ timeout: TEST_TIMEOUTS.OPTIONAL_MODAL }).catch(() => false)) {
      await this.btnDenyCookies.click();
    }
  }

  async login(user: string, password: string): Promise<void> {
    await this.inputEmail.fill(user);
    await this.inputPassword.fill(password);
    await this.btnLogin.click();
  }

  /** Ingreso exitoso: el formulario desaparece y no queda en la pantalla de login. */
  async expectLoggedIn(): Promise<void> {
    await expect(this.inputPassword).toBeHidden({ timeout: TEST_TIMEOUTS.LOADING_SPINNER });
    await expect(this.page.getByText("Inicio de sesión")).toBeHidden({ timeout: TEST_TIMEOUTS.NORMAL_OPERATION });
  }
}
