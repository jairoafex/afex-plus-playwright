---
name: slack-notifier
description: Notificaciones de Slack con el reporte Allure en red local. Cargar solo al implementar, modificar o depurar esa integración.
---

# Slack Notifier — AFEX Playwright

> Documentación de la integración de notificaciones Slack con reporte Allure en red local.

---

## Archivos de la integración

```
utils/
  helpers/
    slackNotifier.helper.ts   ← envía el resumen a Slack
    localIp.helper.ts         ← detecta la IP local de la máquina
scripts/
  notify-slack.ts             ← orquesta todo post-ejecución
.env
  SLACK_WEBHOOK_URL=          ← URL del Incoming Webhook de Slack
  REPORT_PORT=4040            ← puerto donde se sirve el reporte
```

---

## Scripts disponibles

```bash
# Correr tests en chromium + generar reporte + notificar Slack
npm run test:notify

# Correr tests en todos los browsers + generar reporte + notificar Slack
npm run test:full

# Solo servir el reporte Allure en red local (sin correr tests)
npm run report:serve

# Solo generar el reporte Allure y notificar con lo último que haya en allure-results/ (test-results/results.json)
npm run notify
```

Allure es **opcional**: Playwright solo escribe `allure-results/` con `ALLURE=1` (los scripts `test:notify`, `test:full` y `test:sepa-eur` ya lo ponen). Sin esa variable los tests no generan Allure; el reporte principal es el HTML nativo (`npm run report:html`). Estos scripts notifican **aunque haya fallos** y terminan con el código de salida de los tests. El CLI de Allure (`npx allure`) no está declarado en `package.json`: `npx` lo descarga al usarlo.

---

## Flujo completo al ejecutar test:notify

```
1. Playwright corre los tests (ALLURE=1) → genera test-results/results.json y allure-results/
2. Allure genera el reporte   → genera allure-report/ (el paso 3 corre aunque falle algún test o este paso)
3. notify-slack.ts            → lee results.json
                              → detecta IP local (ej: 192.168.1.45)
                              → construye reportUrl: http://192.168.1.45:4040
                              → envía resumen a Slack
4. report:serve               → sirve allure-report/ en el puerto 4040
```

---

## Mensaje que llega a Slack

```
AFEX Plus — Reporte de Tests ❌ HAY FALLOS

✅ Pasaron   8     ❌ Fallaron  2
⏭ Omitidos  0     📊 Total    10
⏱ Duración  47s

• Crear giro Yape con 100 PEN nuevo beneficiario
  Error: locator.click timeout exceeded
• Terrapay Colombia Depósito
  Error: Destination country inactive

📊 Ver reporte completo → http://192.168.1.45:4040
```

---

## Prerequisitos

```bash
# Instalar serve como devDependency
npm install -D serve

# Crear el webhook en Slack:
# Slack → Ajustes → Aplicaciones → Incoming Webhooks → Agregar
# Seleccionar canal → copiar URL → pegar en .env como SLACK_WEBHOOK_URL
```

---

## Notas

- La URL del reporte funciona para cualquier persona en la **misma red local**
- El reporte permanece disponible mientras `report:serve` esté corriendo
- Si la máquina cambia de red la IP cambia — relanzar `test:notify`
- `SLACK_WEBHOOK_URL` nunca debe commitearse — agregar a `.gitignore`
- Sin dependencias externas — usa solo módulos nativos de Node.js (https, os, fs)
- No consume tokens — corre de forma nativa en la máquina después de que Playwright termina
