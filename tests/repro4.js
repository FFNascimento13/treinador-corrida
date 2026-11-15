const { chromium } = require('playwright'), path = require('path');
(async () => {
  const br = await chromium.launch(), page = await br.newPage({ viewport: { width: 390, height: 800 } });
  page.on('pageerror', e => console.log('ERRO', e.message));
  await page.goto('file://' + path.join(__dirname, '..', 'dist', 'treinador-corrida.html'));
  await page.click('[data-act=wizard]'); await page.click('#wz button[type=submit]'); await page.click('#wz button[type=submit]');
  await page.click('label[for=p-d1]'); await page.selectOption('#p-str', '2');
  for (let i = 0; i < 3; i++) await page.click('#wz button[type=submit]');
  const n = () => page.locator('#view .note').count();
  const a = await n(); await page.click('[data-act=hide-note]'); await page.click('[data-act=hide-note]');
  const b = await n(); await page.reload(); await page.click('nav [data-go=plano]'); const c = await n();
  await page.click('[data-act=show-notes]'); console.log(a, b, c, await n());
  await br.close();
})();
