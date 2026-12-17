import { test } from "@playwright/test";
import { ConnectLoginPage } from "../page/connectLoginPage";
import { env } from "../../../utils/config/env";

// No usa las fixtures del repo: su fixture `app` abre plus-web. Solo inicia sesión; no crea giros.
test.describe("Connect (QA) — Inicio de sesión", { tag: ["@connect", "@login"] }, () => {
  test("Ingresar con usuario de prueba", async ({ page }, testInfo) => {
    test.setTimeout(90_000);
    // eslint-disable-next-line playwright/no-skipped-test -- omisión condicional: sin .env no hay con qué ingresar
    test.skip(!env.connectUrl || !env.connectUser || !env.connectPassword, "Define CONNECT_URL, CONNECT_USER y CONNECT_PASSWORD en .env");

    const login = new ConnectLoginPage(page);
    await login.goto(env.connectUrl!);
    await login.denyCookiesIfShown();
    await login.login(env.connectUser!, env.connectPassword!);
    await login.expectLoggedIn();

    await testInfo.attach("post-login", { body: await page.screenshot({ type: "jpeg", quality: 70 }), contentType: "image/jpeg" });
  });
});
