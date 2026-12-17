import { Page } from '@playwright/test';

export class AntSelectHelpers {
  private readonly page: Page;

  constructor(page: Page) {
    this.page = page;
  }

  /**
   * Selecciona una opción del dropdown de Ant Design buscando por texto exacto.
   * La lista es virtual (solo pinta ~8 opciones), así que se desplaza hasta encontrarla; si no existe, falla a los `timeout` ms
   * con las opciones que alcanzó a ver (antes giraba sin fin hasta vencer el test).
   */
  async selectByText(text: string, timeout = 15_000): Promise<void> {
    const dropdown = this.page.locator('.ant-select-dropdown:visible .rc-virtual-list-holder').last();
    const rendered = this.page.locator('.ant-select-dropdown:visible .ant-select-item-option');
    const option = this.page.locator(`.ant-select-dropdown:visible .ant-select-item-option[title="${text}"]`);
    const seen = new Set<string>();
    const deadline = Date.now() + timeout;
    // Ant Design abre la lista desplazada hasta el valor ya elegido o por defecto (Terrapay Estonia empresa: «Propósito» se abrió al final y la
    // primera opción quedó arriba): se parte siempre desde arriba, porque el desplazamiento de abajo solo avanza.
    await dropdown.evaluate((el) => { el.scrollTop = 0; }, undefined, { timeout: 5_000 }).catch(() => undefined);
    // Scroll dentro del dropdown hasta que la opción sea visible (virtual list). El desplazamiento es instantáneo (sin la animación
    // suave) y, si entre «visible» y el clic la lista se repinta y la opción sale de la ventana, se sigue buscando en vez de esperar.
    for (;;) {
      if (await option.isVisible()) {
        const clicked = await option.click({ timeout: 2_000 }).then(() => true, () => false);
        if (clicked) break;
      }
      for (const t of await rendered.allInnerTexts()) seen.add(t.trim());
      if (Date.now() > deadline) {
        throw new Error(`No existe la opción «${text}» en el selector (se desplazó ${timeout / 1000} s). Opciones vistas: ${[...seen].join(" | ") || "ninguna"}`);
      }
      await dropdown.evaluate((el) => { el.scrollBy({ top: 80, behavior: "instant" }); }, undefined, { timeout: 5_000 });
      await this.page.waitForTimeout(80);
    }
    // Espera a que se cierre: si el desplegable sigue abierto cuando se abre el del campo siguiente, una misma opción («Salario»)
    // aparece en los dos y el localizador deja de ser único. En selectores múltiples no se cierra: se sigue tras 3 s.
    await this.page.locator('.ant-select-dropdown:visible').first().waitFor({ state: 'hidden', timeout: 3_000 }).catch(() => undefined);
  }

  /**
   * Selecciona una opción del dropdown de Ant Design buscando por texto parcial.
   */
  async selectByPartialText(text: string): Promise<void> {
    await this.page
      .locator(`.ant-select-dropdown:visible .ant-select-item-option`)
      .filter({ hasText: text })
      .first()
      .click();
  }
}
