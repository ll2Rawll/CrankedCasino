import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { resolve, join } from 'node:path';
const { chromium } = createRequire(import.meta.url)('playwright-core'),
  browser = await chromium.launch({ executablePath: '/usr/bin/chromium' });
const root = resolve(new URL('..', import.meta.url).pathname),
  errors = [],
  requests = [];
let brokenChrome = false;
try {
  const p = await browser.newPage({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });
  p.on('pageerror', (e) => errors.push(e.message));
  await p.route('https://beat-recover.test/**', (route) => {
    const path = new URL(route.request().url()).pathname;
    requests.push(path);
    if (path === '/js/config.js')
      return route.fulfill({
        contentType: 'text/javascript',
        body: "export const CONFIG={supabaseUrl:'',supabaseKey:'',ads:{}};",
      });
    if (path.endsWith('bloom-current-v2.opus') || (brokenChrome && /chrome-bounce-v2\.(opus|flac)$/.test(path)))
      return route.fulfill({ status: 503, body: 'test network interruption' });
    return route.fulfill({ path: join(root, path === '/' ? 'index.html' : path) });
  });
  await p.addInitScript(() => {
    localStorage.setItem('cc:seen', 'true');
    localStorage.setItem('cc:beat:prefs', '{"keys":["KeyF","KeyF"],"input":"broken"}');
    localStorage.setItem('cc:beat:progress:guest', '{"garden-chill":{"score":"bad","plays":-1}}');
  });
  await p.goto('https://beat-recover.test/#/beat');
  await p.locator('[data-act=play]:not([disabled])').waitFor({ timeout: 45000 });
  assert(requests.some((x) => x.endsWith('bloom-current-v2.flac')));
  await p.locator('.bb-heading [data-act=settings]').click();
  assert.equal(await p.locator('[data-setting=input]').inputValue(), '0');
  assert.match(await p.locator('[data-remap="0"]').textContent(), /D$/);
  await p.locator('[data-panel=settings] [data-act=menu]').click();
  brokenChrome = true;
  await p.locator('[data-track=chrome]').click();
  await p.locator('[data-act=reload]').waitFor();
  assert(await p.locator('[data-act=play]').isDisabled());
  brokenChrome = false;
  await p.locator('[data-act=reload]').click();
  await p.locator('[data-act=play]:not([disabled])').waitFor({ timeout: 45000 });
  await p.locator('[data-track=sugar]').click();
  await p.locator('[data-track=garden]').click();
  await p.locator('[data-track=chrome]').click();
  await p.locator('[data-act=play]:not([disabled])').waitFor({ timeout: 45000 });
  assert.match(await p.locator('[data-load]').textContent(), /Hip-hop/);
  // Storage can be unavailable after initial load (quota/private browsing).
  await p.evaluate(() => {
    Storage.prototype.setItem = () => {
      throw new DOMException('Quota full', 'QuotaExceededError');
    };
    Storage.prototype.getItem = () => {
      throw new DOMException('Blocked', 'SecurityError');
    };
  });
  await p.locator('.bb-heading [data-act=settings]').click();
  await p.locator('[data-remap="0"]').click();
  await p.keyboard.press('KeyA');
  await p.locator('[data-panel=settings] [data-act=menu]').click();
  await p.locator('.bb-nav a').click();
  await p.waitForFunction(() => !document.querySelector('.bb'));
  await p.evaluate(() => (location.hash = '#/beat'));
  await p.locator('[data-act=play]:not([disabled])').waitFor({ timeout: 45000 });
  await p.locator('.bb-heading [data-act=settings]').click();
  assert.match(await p.locator('[data-remap="0"]').textContent(), /A$/);
  await p.locator('[data-panel=settings] [data-act=menu]').click();
  await p.locator('[data-act=play]').click();
  await p.locator('.bb[data-phase=play]').waitFor();
  await p.keyboard.press('Escape');
  await p.locator('[data-act=quit]').click();
  await p.locator('[data-panel=over]').waitFor();
  assert.deepEqual(errors, []);
  console.log(
    'Opus failure -> lossless fallback, total asset failure/retry, rapid song selection, corrupt preferences and records, blocked/quota storage, remount and playable recovery passed.',
  );
} finally {
  await browser.close();
}
