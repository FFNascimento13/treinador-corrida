const { chromium } = require('playwright');
const dir = '/tmp/claude-0/-home-user/de11bdb8-7a06-5ca6-a18f-8487f274f351/scratchpad/prof' + (process.argv[2] || '');
const U = 'https://claude.ai/artifact/B52YN9sHC5HQsr8svwXM8J';
async function app(page) { for (let i = 0; i < 24; i++) { for (const f of page.frames()) { try { if (await f.locator('#view').count()) return f; } catch (e) {} } await page.waitForTimeout(500); } throw new Error('app não carregou'); }
async function visit(label, act) {
  const ctx = await chromium.launchPersistentContext(dir, { viewport: { width: 420, height: 900 } }), page = await ctx.newPage();
  await page.goto(U, { timeout: 45000 }); console.log(label, 'página aberta'); const f = await app(page); await page.waitForTimeout(2500);
  const info = await f.evaluate(() => { let ls; try { ls = (localStorage.getItem('treinador-corrida-v1') || '').length; } catch (e) { ls = 'erro: ' + e.message; } return { origin: location.origin, href: location.href.slice(0, 60), ls, sync: document.querySelector('#sync').textContent, h1: document.querySelector('h1').textContent, lifted: document.body.className }; });
  console.log(label, JSON.stringify(info));
  if (act) await act(f, page);
  await ctx.close();
}
(async () => {
  await visit('1ª visita:', async (f, page) => {
    await f.click('[data-act=wizard]'); await f.click('#wz button[type=submit]'); await f.click('#wz button[type=submit]');
    await f.click('label[for=p-d1]'); for (let i = 0; i < 3; i++) await f.click('#wz button[type=submit]');
    await page.waitForTimeout(1500);
    console.log('após entrevista:', await f.evaluate(() => [document.querySelector('h1').textContent, (localStorage.getItem('treinador-corrida-v1') || '').length, location.origin]));
  });
  await visit('2ª visita (navegador fechado e reaberto):');
})().catch(e => console.log('ERRO', e.message.split('\n')[0]));
