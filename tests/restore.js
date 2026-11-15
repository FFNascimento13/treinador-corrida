const { chromium } = require('playwright'), path = require('path'), fs = require('fs'), http = require('http'), mock = require('./mock-supabase.js');
(async () => {
  const api = await mock(8791), dir = path.join(__dirname, 'tmp', 'site8791');
  const web = http.createServer((q, r) => { const f = path.join(dir, q.url === '/' ? 'index.html' : q.url.slice(1)); if (!fs.existsSync(f)) { r.writeHead(404); return r.end(); } r.writeHead(200, { 'Content-Type': f.endsWith('.html') ? 'text/html; charset=utf-8' : 'application/octet-stream' }); r.end(fs.readFileSync(f)); });
  await new Promise(r => web.listen(8790, '127.0.0.1', r));
  const br = await chromium.launch(), p = await br.newPage({ viewport: { width: 390, height: 820 } }); p.on('pageerror', e => console.log('ERRO', e.message));
  await p.goto('http://127.0.0.1:8790/'); await p.fill('#lg-email', 'a@b.co'); await p.fill('#lg-pw', 'senha-boa-1'); await p.click('[data-act=signup]'); await p.waitForTimeout(800);
  await p.click('#btn-perfil'); await p.setInputFiles('#bk-file', process.argv[2]); await p.click('[data-act=confirm-yes]'); await p.waitForTimeout(2500);
  console.log(await p.evaluate(() => [window.__app.state.activities.length, !!window.__app.state.plan, window.__app.Store.err, document.querySelector('h1').textContent]), 'na nuvem:', api.rows.tc_estado.length, api.rows.tc_treinos.length);
  const q = await (await br.newContext()).newPage(); await q.goto('http://127.0.0.1:8790/'); await q.fill('#lg-email', 'a@b.co'); await q.fill('#lg-pw', 'senha-boa-1'); await q.click('#login button[type=submit]'); await q.waitForTimeout(1500);
  console.log('outro aparelho:', await q.evaluate(() => [window.__app.state.activities.length, !!window.__app.state.plan]));
  await br.close(); web.close(); api.srv.close();
})();
