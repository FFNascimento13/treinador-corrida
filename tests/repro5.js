const { chromium } = require('playwright'), path = require('path'), fs = require('fs');
const base = '/tmp/claude-0/-home-user/de11bdb8-7a06-5ca6-a18f-8487f274f351/scratchpad/';
const main = require(base + 'db4/data/users/me/main.json'), adir = base + 'db2/data/users/me/main/acts/';
const acts = fs.readdirSync(adir).map(f => require(adir + f));
(async () => {
  const br = await chromium.launch(), page = await br.newPage({ viewport: { width: 900, height: 900 } });
  page.on('pageerror', e => console.log('ERRO', e.message, e.stack)); page.on('console', m => console.log('console', m.type(), m.text()));
  await page.addInitScript(({ main, acts }) => {
    const docs = { 'data/users/u1/main': main }; acts.forEach(a => { docs['data/users/u1/main/acts/' + a.id] = a; }); window.__docs = docs; window.__notOwner = true; window.__writes = [];
    const doc = p => ({ get: async () => ({ exists: p in docs, data: () => { const fr = o => { Object.values(o).forEach(v => v && typeof v === 'object' && fr(v)); return Object.freeze(o); }; return fr(JSON.parse(JSON.stringify(docs[p]))); } }), set: async b => { window.__writes.push(p); docs[p] = JSON.parse(JSON.stringify(b)); }, delete: async () => { delete docs[p]; } });
    const db = Object.freeze({ doc, collection: p => { const q = { limit: () => q, get: async () => ({ docs: Object.keys(docs).filter(k => k.startsWith(p + '/')).map(k => ({ data: () => docs[k] })) }), doc: id => doc(p + '/' + id) }; return q; } });
    window.claude = { use: n => new Promise(r => setTimeout(() => r(n === 'db' ? db : n === 'user' ? { id: async () => 'u1', isOwner: async () => !window.__notOwner, can: async () => !window.__notOwner } : null), 400)) };
  }, { main, acts });
  await page.goto('file://' + path.join(__dirname, '..', 'dist', 'treinador-corrida.html') + '#perfil');
  await page.waitForTimeout(1200);
  console.log('botões:', await page.locator('[data-act=calib-on]').allTextContents());
  console.log('convidado:', await page.textContent('#sync'), '| vê dados do dono:', await page.evaluate(() => !!window.__app.state.profile)); await br.close(); return;
  console.log(await page.textContent('#toast'), '|', await page.locator('[data-act=calib-on]').allTextContents(), '|', await page.evaluate(() => [window.__writes, JSON.stringify(window.__app.state.profile.calib)]));
  await br.close();
})();
