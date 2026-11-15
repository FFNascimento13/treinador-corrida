const { chromium } = require('playwright'), path = require('path'), fs = require('fs');
const d = require(process.argv[2]);
(async () => {
  const br = await chromium.launch(), page = await br.newPage({ viewport: { width: 900, height: 900 } });
  page.on('pageerror', e => console.log('ERRO', e.message)); page.on('console', m => console.log('console', m.type(), m.text()));
  await page.addInitScript(d => {
    const docs = { 'data/users/u1/main': JSON.parse(JSON.stringify(d)) }; window.__docs = docs; window.__writes = [];
    const doc = p => ({ get: async () => ({ exists: p in docs, data: () => { const fr = o => { Object.values(o).forEach(v => v && typeof v === 'object' && fr(v)); return Object.freeze(o); }; return fr(JSON.parse(JSON.stringify(docs[p]))); } }), set: async b => { window.__writes.push(p); docs[p] = JSON.parse(JSON.stringify(b)); }, delete: async () => { delete docs[p]; } });
    const db = Object.freeze({ doc, collection: p => { const q = { limit: () => q, get: async () => ({ docs: Object.keys(docs).filter(k => k.startsWith(p + '/')).map(k => ({ data: () => docs[k] })) }), doc: id => doc(p + '/' + id) }; return q; } });
    window.claude = { use: n => new Promise(r => setTimeout(() => r(n === 'db' ? db : n === 'user' ? { id: async () => 'u1' } : null), 400)) };
  }, d);
  await page.goto('file://' + path.join(__dirname, '..', 'dist', 'treinador-corrida.html'));
  await page.waitForTimeout(1200);
  console.log(await page.textContent('#sync'), '|', await page.textContent('details.sess summary'));
  await page.click('[data-act=restore]'); await page.waitForTimeout(1500);
  console.log(await page.textContent('#toast'), '|', await page.textContent('details.sess summary'), '|', await page.textContent('#sync'));
  console.log(await page.evaluate(() => [window.__writes, window.__docs['data/users/u1/main'].plan.weeks[0].sessions.map(s => s.title)]));
  await page.reload(); await page.waitForTimeout(1200);
  console.log('após recarregar:', await page.textContent('details.sess summary'));
  await br.close();
})();
