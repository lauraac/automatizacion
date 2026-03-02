import "dotenv/config";
import { chromium } from "playwright";
import fs from "fs";
import path from "path";

// Uso:
// node .\open-fedex.mjs        -> U1
// node .\open-fedex.mjs U2     -> U2
// node .\open-fedex.mjs U3     -> U3
const ACCOUNT = (process.argv[2] || "U1").toUpperCase();

// ✅ Perfil por cuenta (para que no se mezclen sesiones)
const PROFILE_DIR = ACCOUNT === "U1" ? "./fedex-profile" : `./fedex-profile-${ACCOUNT}`;

console.log("👤 ACCOUNT:", ACCOUNT);
console.log("📁 PROFILE_DIR:", PROFILE_DIR);
// 1) Entramos directo a ENVIOS por URL (esto es lo más estable)
const SHIPMENTS_URL =
  "https://www.fedex.com/shippingplus/es-mx/shipments-overview/all-shipments";

// 2) Selector confiable (tú lo viste en el HTML)
const DOWNLOAD_BTN = '[data-test-id="report-toggle-button"]';
const PAUSE_ON_LOGIN = process.env.PAUSE_ON_LOGIN === "1";
const PAUSE_AFTER_DOWNLOAD = process.env.PAUSE_AFTER_DOWNLOAD === "1";

async function acceptCookies(page) {
  const acceptAll = page.getByRole("button", {
    name: /accept all cookies|aceptar todas las cookies|aceptar todo/i,
  });

  if (await acceptAll.isVisible().catch(() => false)) {
    await acceptAll.click({ timeout: 15000 }).catch(() => {});
    await page.waitForTimeout(600);
  }

  // Oculta overlays que bloquean clicks (Usercentrics)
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

function isOnLogin(url) {
  return url.includes("/secure-login/");
}

const USER =
  ACCOUNT === "U1"
    ? process.env.FEDEX_USER
    : process.env[`FEDEX_${ACCOUNT}_USER`];

const PASS =
  ACCOUNT === "U1"
    ? process.env.FEDEX_PASS
    : process.env[`FEDEX_${ACCOUNT}_PASS`];

if (!USER || !PASS) {
  throw new Error(
    `❌ Faltan credenciales en .env para ${ACCOUNT}. ` +
    (ACCOUNT === "U1"
      ? "Necesitas FEDEX_USER y FEDEX_PASS"
      : `Necesitas FEDEX_${ACCOUNT}_USER y FEDEX_${ACCOUNT}_PASS`)
  );
}
async function tryAutoLogin(page) {
  if (!USER || !PASS) return false;
  if (!isOnLogin(page.url())) return true;

  await acceptCookies(page);

  const hasUsername = await page.locator("#username").isVisible().catch(() => false);
  if (!hasUsername) return false;

  await page.locator("#username").fill(USER);

  const passById = page.locator("#password");
  if ((await passById.count().catch(() => 0)) > 0) await passById.fill(PASS);
  else await page.locator('input[autocomplete="current-password"]').fill(PASS);

  const loginBtn = page.locator("#login_button");
  await loginBtn.click({ timeout: 15000 }).catch(async () => {
    await loginBtn.click({ force: true }).catch(() => {});
  });

  const ok = await page
    .waitForURL(u => !u.toString().includes("/secure-login/"), { timeout: 60000 })
    .then(() => true)
    .catch(() => false);

  return ok;
}
(async () => {
 const context = await chromium.launchPersistentContext(PROFILE_DIR, {
  headless: false,
  slowMo: 80,
  acceptDownloads: true,
  downloadsPath: path.resolve("./downloads"),
  args: [
    "--disable-features=TranslateUI",
    "--disable-features=Translate",
    "--restore-last-session=false",
    "--disable-session-crashed-bubble",
    "--no-default-browser-check",
    "--disable-infobars",
  ],
  locale: "es-MX",
  extraHTTPHeaders: { "Accept-Language": "es-MX,es;q=0.9,en;q=0.8" },
});

  // Cerrar bonito con Ctrl+C
  process.on("SIGINT", async () => {
    console.log("🛑 Ctrl+C recibido. Cerrando Chromium limpio...");
    try { await context.close(); } catch {}
    process.exit(0);
  });

 // ✅ Agarra la pestaña de FedEx si ya existe, si no crea una nueva
// ✅ Siempre trabaja con una página VIVA (FedEx a veces cierra tabs)
function pickUsablePage() {
  const pages = context.pages();

  // 1) si hay alguna de fedex, usa esa
  const fedex = pages.find(p => ((p.url() || "").includes("fedex.com")) && !p.isClosed());
  if (fedex) return fedex;

  // 2) si hay alguna viva, úsala
  const alive = pages.find(p => !p.isClosed());
  if (alive) return alive;

  return null;
}

let page = pickUsablePage();
if (!page) page = await context.newPage();

page.on("close", () => {
  console.log("⚠️ La pestaña se cerró sola (FedEx a veces hace esto).");
});
context.on("close", () => {
  console.log("⚠️ El contexto del browser se cerró.");
});

  // 1) Ir directo a ENVIOS
  await page.goto(SHIPMENTS_URL, { waitUntil: "domcontentloaded" });
  await acceptCookies(page);

 // 2) Si por alguna razón pidió login, aquí controlamos el flujo
if (isOnLogin(page.url())) {
  console.log("🔐 FedEx pidió login. Intentando auto-login...");
  await tryAutoLogin(page);

  if (isOnLogin(page.url())) {
    const shot = `debug-still-login-${ACCOUNT}.png`;
    await page.screenshot({ path: shot, fullPage: true }).catch(() => {});
    console.log(`⚠️ No pude pasar login (posible captcha/2FA). Screenshot: ${shot}`);

    // ✅ Modo debug: te dejo pausar y hacer login manual
    if (PAUSE_ON_LOGIN) {
      console.log("🟣 Haz login manual y presiona Resume.");
      await page.pause();
    } else {
      // ✅ Modo panel/automático: NO pausamos, salimos con error controlado
      await context.close().catch(() => {});
      process.exit(2);
    }
  }

  // ya logueada, vuelve a envíos
  await page.goto(SHIPMENTS_URL, { waitUntil: "domcontentloaded" });
  await acceptCookies(page);
}

console.log("✅ Ya estoy en ENVIOS. URL:", page.url());

  // 3) Click en DESCARGA
  await page.locator(DOWNLOAD_BTN).waitFor({ state: "visible", timeout: 60000 });
  await page.locator(DOWNLOAD_BTN).click({ timeout: 15000 }).catch(async () => {
    await page.locator(DOWNLOAD_BTN).click({ force: true }).catch(() => {});
  });

  // 4) Validar panel de Descarga visible
  await page.getByText(/Descarga un informe/i).first().waitFor({ state: "visible", timeout: 60000 });

  await page.screenshot({ path: "ok-descarga-panel.png", fullPage: true });
  console.log("✅ Panel DESCARGA ya visible.");
  console.log("📸 Screenshot: ok-descarga-panel.png");

// ===============================
// SELECCIONAR "ESPECIFICA UN RANGO DE FECHAS"
// ===============================
const rangeOption = page.locator('[data-test-id="download-report-range-option-label-false"]');
await rangeOption.waitFor({ state: "visible", timeout: 60000 });
await rangeOption.click();


// ===============================
// FUNCIONES DE FECHA
// ===============================
function toYYYYMMDD(d) {
  const pad = n => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

function getLastMonday(fromDate = new Date()) {
  const d = new Date(fromDate);
  d.setHours(12,0,0,0);

  const day = d.getDay();     // 0 dom ... 1 lun
  const diff = (day + 6) % 7; // lunes = 0

  d.setDate(d.getDate() - diff);
  return d;
}


// ===============================
// CALCULAR RANGO
// ===============================
const today = new Date();
const lastMonday = getLastMonday(today);

const startStr = toYYYYMMDD(lastMonday);
const endStr   = toYYYYMMDD(today);

console.log("📅 Rango:", startStr, "->", endStr);


// ===============================
// LLENAR INPUTS
// ===============================
const startInput = page.locator('[data-test-id="report-start-date"] input');
const endInput   = page.locator('[data-test-id="report-end-date"] input');

await startInput.waitFor({ state: "visible", timeout: 60000 });
await endInput.waitFor({ state: "visible", timeout: 60000 });

await startInput.fill(startStr);
await endInput.fill(endStr);

// 📁 carpeta de descargas
const DOWNLOADS_DIR = path.resolve("./downloads");
fs.mkdirSync(DOWNLOADS_DIR, { recursive: true });

// ⬇️ CLICK DESCARGA + esperar archivo
const [download] = await Promise.all([
  page.waitForEvent("download", { timeout: 120000 }),
  page.locator('[data-test-id="download-report-btn"]').click(),
]);

// Nombre final (usa tu rango)
const suggested = download.suggestedFilename();
const ext = path.extname(suggested) || ".xlsx";
const finalName = `fedex_${ACCOUNT}_envios_${startStr}_a_${endStr}${ext}`;
const savePath = path.join(DOWNLOADS_DIR, finalName);

await download.saveAs(savePath);

console.log("✅ Excel descargado en:", savePath);
// 🟣 NOS DETENEMOS AQUÍ (YA DESCARGÓ)
if (PAUSE_AFTER_DOWNLOAD) {
  await page.pause();
}

  // dejar abierto si quieres
await context.close();
process.exit(0);
})();