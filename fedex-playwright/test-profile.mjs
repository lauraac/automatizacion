import { chromium } from 'playwright';

const PROFILE_DIR = './fedex-profile';

(async () => {
  const context = await chromium.launchPersistentContext(PROFILE_DIR, {
    headless: false,
    slowMo: 80,
    args: ['--disable-features=TranslateUI'],
    locale: 'es-MX',
    extraHTTPHeaders: { 'Accept-Language': 'es-MX,es;q=0.9,en;q=0.8' },
  });

  const page = context.pages()[0] ?? (await context.newPage());

  // Ruta que normalmente exige sesión
  await page.goto('https://www.fedex.com/shiponline/es-mx/', { waitUntil: 'domcontentloaded' });

  const url = page.url();
  const needsLogin = url.includes('/secure-login/');

  console.log(needsLogin ? '❌ PERFIL AÚN PIDE LOGIN' : '✅ PERFIL YA QUEDÓ LOGUEADO');
  console.log('URL:', url);

  await page.waitForTimeout(4000);
  await context.close();
})();