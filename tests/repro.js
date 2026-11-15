const { chromium } = require('playwright'), path = require('path');
const d = require(process.argv[2]);
(async () => {
  const br = await chromium.launch(), page = await br.newPage({ viewport: { width: 900, height: 900 } });
  page.on('pageerror', e => console.log('ERRO', e.message)); page.on('console', m => console.log('console', m.type(), m.text()));
  const f = 'file://' + path.join(__dirname, '..', 'dist', 'treinador-corrida.html');
  await page.goto(f);
  await page.evaluate(d => localStorage.setItem('treinador-corrida-v1', JSON.stringify(Object.assign({ v: 1, activities: [] }, d))), d);
  await page.reload();
  console.log(await page.textContent('details.sess summary'));
  console.log('botão:', await page.locator('[data-act=restore]').count());
  await page.click('[data-act=restore]');
  console.log(await page.textContent('#toast'), '|', await page.textContent('details.sess summary'));
  await br.close();
})();
