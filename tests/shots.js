const { chromium } = require('playwright'), path = require('path'), fs = require('fs');
const base = '/tmp/claude-0/-home-user/de11bdb8-7a06-5ca6-a18f-8487f274f351/scratchpad/';
const main = require(base + 'db5/main-fix.json'), adir = base + 'db2/data/users/me/main/acts/';
const acts = fs.readdirSync(adir).map(f => require(adir + f)), out = path.join(__dirname, 'tmp');
(async () => {
  const br = await chromium.launch();
  for (const scheme of ['dark', 'light']) {
    const ctx = await br.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, colorScheme: scheme }), page = await ctx.newPage();
    page.on('pageerror', e => console.log('ERRO', e.message));
    await page.addInitScript(({ main, acts }) => localStorage.setItem('treinador-corrida-v1', JSON.stringify(Object.assign({ v: 1 }, main, { activities: acts }))), { main, acts });
    const f = 'file://' + path.join(__dirname, '..', 'dist', 'treinador-corrida.html');
    for (const v of ['inicio', 'plano', 'registrar', 'evolucao']) {
      await page.goto(f + '#' + v); await page.reload(); await page.waitForTimeout(150);
      console.log(scheme, v, 'overflow:', await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth));
      await page.screenshot({ path: path.join(out, scheme + '-' + v + '.png'), fullPage: v !== 'inicio' && v !== 'plano' ? false : false });
    }
    await page.goto(f + '#evolucao'); await page.reload(); await page.click('[data-act=open-act]'); await page.waitForTimeout(150);
    await page.screenshot({ path: path.join(out, scheme + '-treino.png') });
    await ctx.close();
  }
  await br.close();
})();
