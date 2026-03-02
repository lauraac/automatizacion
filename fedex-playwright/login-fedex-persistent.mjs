import "dotenv/config";
import { chromium } from "playwright";

// Uso:
// node login-fedex-persistent.mjs        -> U1 (usa FEDEX_USER/FEDEX_PASS)
// node login-fedex-persistent.mjs U2     -> usa FEDEX_U2_USER/FEDEX_U2_PASS
// node login-fedex-persistent.mjs U3     -> usa FEDEX_U3_USER/FEDEX_U3_PASS
const ACCOUNT = (process.argv[2] || "U1").toUpperCase();
const PAUSE_ON_LOGIN = process.env.PAUSE_ON_LOGIN === "1";
// ✅ Compatibilidad: U1 usa las variables viejas
const USER =
  ACCOUNT === "U1" ? process.env.FEDEX_USER : process.env[`FEDEX_${ACCOUNT}_USER`];

const PASS =
  ACCOUNT === "U1" ? process.env.FEDEX_PASS : process.env[`FEDEX_${ACCOUNT}_PASS`];

if (!USER || !PASS) {
  throw new Error(
    `❌ No existe configuración para ${ACCOUNT} en .env.\n` +
      (ACCOUNT === "U1"
        ? "Necesitas FEDEX_USER y FEDEX_PASS"
        : `Necesitas FEDEX_${ACCOUNT}_USER y FEDEX_${ACCOUNT}_PASS`)
  );
}

// ✅ Perfil por cuenta (para que no se mezclen sesiones)
const PROFILE_DIR = ACCOUNT === "U1" ? "./fedex-profile" : `./fedex-profile-${ACCOUNT}`;

async function hideUsercentrics(page) {
  const accept = page.getByRole("button", {
    name: /accept all cookies|aceptar todas las cookies|aceptar todo/i,
  });

  if (await accept.isVisible().catch(() => false)) {
    await accept.click({ timeout: 5000 }).catch(() => {});
  }

  await page
    .addStyleTag({
      content: `
        #usercentrics-cmp-ui, #usercentrics-root, aside#usercentrics-cmp-ui,
        .uc-overlay, .uc-backdrop {
          display:none !important;
          visibility:hidden !important;
          pointer-events:none !important;
        }
      `,
    })
    .catch(() => {});
}

(async () => {
  const context = await chromium.launchPersistentContext(PROFILE_DIR, {
    headless: false,
    slowMo: 120,
    args: [
      "--disable-features=TranslateUI",
      "--disable-blink-features=AutomationControlled",
    ],
    locale: "es-MX",
    extraHTTPHeaders: { "Accept-Language": "es-MX,es;q=0.9,en;q=0.8" },
  });

  const page = context.pages()[0] ?? (await context.newPage());

  await page.goto("https://www.fedex.com/secure-login/es-mx/#/credentials", {
    waitUntil: "domcontentloaded",
  });

  await hideUsercentrics(page);

  const hasUsername = await page.locator("#username").isVisible().catch(() => false);

  if (hasUsername) {
    await page.locator("#username").fill(USER);

    const passById = page.locator("#password");
    if (await passById.count()) await passById.fill(PASS);
    else await page.locator('input[autocomplete="current-password"]').fill(PASS);

    await hideUsercentrics(page);

    const loginBtn = page.locator("#login_button");
    await loginBtn.click().catch(async () => loginBtn.click({ force: true }));

    // ✅ Después de click login:
    await page.waitForTimeout(1500);

    // 1) error de credenciales/bloqueo
    const badLoginMsg = page.getByText(
      /inicio de sesión incorrecto|combinación.*incorrecta|se ha bloqueado la cuenta/i
    );
    if (await badLoginMsg.isVisible().catch(() => false)) {
      await page
        .screenshot({ path: `debug-login-error-${ACCOUNT}.png`, fullPage: true })
        .catch(() => {});
      throw new Error(
        `❌ ${ACCOUNT}: credenciales incorrectas o cuenta bloqueada. Revisa debug-login-error-${ACCOUNT}.png`
      );
    }

    // 2) salir de secure-login
    const exited = await page
      .waitForURL(u => !u.toString().includes("/secure-login/"), { timeout: 45000 })
      .then(() => true)
      .catch(() => false);

    // 3) captcha/2FA -> manual
    if (!exited) {
      await page
        .screenshot({ path: `debug-still-login-${ACCOUNT}.png`, fullPage: true })
        .catch(() => {});
      console.log(`⚠️ ${ACCOUNT}: Sigo en login. Puede ser captcha/2FA.`);
      console.log("🟣 Haz login MANUAL y luego presiona Resume.");
      await page.pause();
    }

    // 4) si sigue en login, falla
    if (page.url().includes("/secure-login/")) {
      await page
        .screenshot({ path: `debug-still-login-after-pause-${ACCOUNT}.png`, fullPage: true })
        .catch(() => {});
      throw new Error(
        `❌ ${ACCOUNT}: Aún sigo en login. Revisa debug-still-login-after-pause-${ACCOUNT}.png`
      );
    }
  }

  await page.goto("https://www.fedex.com/es-mx/home.html", {
    waitUntil: "domcontentloaded",
  });

  await context.storageState({ path: `state-${ACCOUNT}.json` });

  console.log(`✅ PERFIL ${ACCOUNT} LISTO. URL:`, page.url());
  console.log(`✅ Backup: state-${ACCOUNT}.json`);
  console.log(`✅ Profile dir: ${PROFILE_DIR}`);

  await context.close();
})();