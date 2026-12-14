// Testa a versão com login contra um servidor que imita o Supabase. Uso: node tests/site.js
const { chromium } = require('playwright'), path = require('path'), fs = require('fs'), http = require('http'), { execSync } = require('child_process');
const mock = require('./mock-supabase.js'), out = path.join(__dirname, 'tmp', 'site');
let pass = 0, fail = 0; const ok = (n, c, x) => { if (c) pass++; else { fail++; console.log('FALHOU: ' + n + (x !== undefined ? ' -> ' + JSON.stringify(x) : '')); } };
(async () => {
  const api = await mock(8791), api2 = await mock(8792, { confirm: true });
  const cfg = path.join(__dirname, 'tmp', 'supa.json'); fs.mkdirSync(path.dirname(cfg), { recursive: true });
  const build = port => { fs.writeFileSync(cfg, JSON.stringify({ url: 'http://127.0.0.1:' + port, key: 'chave-publica' })); execSync('node build.js', { cwd: path.join(__dirname, '..'), env: Object.assign({}, process.env, { SUPA_CFG: cfg, SITE_OUT: 'tests/tmp/site' + port }) }); };
  build(8791); build(8792);
  const web = http.createServer((q, r) => { const m = q.url.match(/^\/(\d+)\/(.*)$/), f = m && path.join(__dirname, 'tmp', 'site' + m[1], (m[2].split('?')[0]) || 'index.html'); if (!f || !fs.existsSync(f)) { r.writeHead(404); return r.end(); } r.writeHead(200, { 'Content-Type': f.endsWith('.html') ? 'text/html; charset=utf-8' : f.endsWith('.png') ? 'image/png' : 'application/json' }); r.end(fs.readFileSync(f)); });
  await new Promise(r => web.listen(8790, '127.0.0.1', r));
  const U = 'http://127.0.0.1:8790/8791/', br = await chromium.launch(), errs = [];
  const dev = async () => { const c = await br.newContext({ viewport: { width: 390, height: 820 } }), p = await c.newPage(); p.on('pageerror', e => errs.push(e.message)); await p.goto(U); return p; };
  const idle = p => p.waitForTimeout(1300), st = p => p.evaluate(() => ({ n: window.__app.state.activities.length, plan: !!window.__app.state.plan, cloud: window.__app.Store.cloud, err: window.__app.Store.err }));
  const login = async (p, e, pw, btn) => { await p.fill('#lg-email', e); await p.fill('#lg-pw', pw); await p.click(btn || '#login button[type=submit]'); await p.waitForTimeout(500); };
  const addRun = async (p, date, dur) => { await p.click('nav [data-go=registrar]'); await p.fill('#f-date', date); await p.fill('#f-dist', '5'); await p.fill('#f-dur', dur); await p.check('#lk-x'); await p.click('[data-act=reg-next]'); await p.click('#f button[type=submit]'); await idle(p); };

  const A = await dev();
  ok('pede login e esconde as abas', await A.isVisible('#login') && !(await A.isVisible('nav.tabs')));
  await login(A, 'ana@exemplo.com', 'senha-errada');
  ok('login inválido', (await A.textContent('#login-msg')).includes('incorretos'));
  await login(A, 'ana@exemplo.com', '123', '[data-act=signup]');
  ok('senha curta', (await A.textContent('#login-msg')).includes('8 caracteres'));
  await login(A, 'sem-arroba', 'senha-boa-1', '[data-act=signup]');
  ok('e-mail inválido', (await A.textContent('#login-msg')).includes('e-mail válido'));
  await login(A, 'ana@exemplo.com', 'senha-boa-1', '[data-act=signup]');
  ok('conta criada, entrevista em branco', await A.isVisible('[data-act=wizard]') && await A.isVisible('nav.tabs'));
  await A.click('[data-act=wizard]'); ok('sem valores de outra pessoa', (await A.inputValue('#p-pace')) === '');
  await A.fill('#p-dist', '5'); await A.fill('#p-pace', '6:30');
  await A.click('#wz button[type=submit]'); await A.click('#wz button[type=submit]'); await A.click('label[for=p-d1]'); await A.click('label[for=p-d3]');
  for (let i = 0; i < 3; i++) await A.click('#wz button[type=submit]');
  await addRun(A, '2026-11-10', '32:30');
  ok('salvou na nuvem', api.rows.tc_estado.length === 1 && api.rows.tc_treinos.length === 1 && (await A.textContent('#sync')).includes('Salvo na sua conta'), [api.rows.tc_estado.length, api.rows.tc_treinos.length]);
  await A.reload(); await idle(A);
  ok('continua logada depois de recarregar', !(await A.isVisible('#login')) && (await st(A)).n === 1);

  const B = await dev();
  await login(B, 'ana@exemplo.com', 'senha-boa-1'); await idle(B);
  ok('outro aparelho recebe plano e treino', JSON.stringify(await st(B)) === JSON.stringify({ n: 1, plan: true, cloud: true, err: false }), await st(B));
  await addRun(B, '2026-11-12', '31:50');
  await A.reload(); await idle(A);
  ok('treino do outro aparelho aparece', (await st(A)).n === 2 && api.rows.tc_treinos.length === 2, await st(A));
  await A.click('nav [data-go=evolucao]'); await A.click('[data-act=open-act]'); await A.click('[data-act=del-act]'); await A.click('[data-act=confirm-yes]'); await idle(A);
  await B.reload(); await idle(B);
  ok('exclusão chega ao outro aparelho', (await st(B)).n === 1 && api.rows.tc_treinos.length === 1, [await st(B), api.rows.tc_treinos.length]);

  const Cc = await dev();
  await login(Cc, 'bia@exemplo.com', 'outra-senha-2', '[data-act=signup]'); await idle(Cc);
  ok('segunda pessoa começa do zero', (await st(Cc)).n === 0 && !(await st(Cc)).plan && await Cc.isVisible('[data-act=wizard]'));
  await Cc.click('[data-act=wizard]'); await Cc.click('#wz button[type=submit]'); await Cc.click('#wz button[type=submit]'); await Cc.click('label[for=p-d2]');
  for (let i = 0; i < 3; i++) await Cc.click('#wz button[type=submit]'); await idle(Cc);
  const owners = api.rows.tc_estado.map(r => r.user_id).sort();
  ok('dados separados por conta', owners.length === 2 && owners[0] !== owners[1] && api.rows.tc_treinos.every(r => r.user_id === api.users['ana@exemplo.com'].id), owners);
  // offline: salva no aparelho e envia quando a conexão volta
  await B.context().setOffline(true); await addRun(B, '2026-11-14', '33:00');
  ok('offline guarda no aparelho', (await st(B)).n === 2 && api.rows.tc_treinos.length === 1 && (await st(B)).err === true, await st(B));
  await B.context().setOffline(false); await B.reload(); await idle(B);
  ok('envia ao voltar a conexão', api.rows.tc_treinos.length === 2 && (await st(B)).n === 2 && !(await st(B)).err, [api.rows.tc_treinos.length, await st(B)]);
  // sair e entrar
  await A.click('#btn-perfil'); ok('perfil mostra a conta', (await A.textContent('#view')).includes('ana@exemplo.com'));
  await A.click('[data-act=logout]'); await A.click('[data-act=confirm-yes]');
  ok('sair volta ao login e limpa o aparelho', await A.isVisible('#login') && await A.evaluate(() => Object.keys(localStorage).length === 0));
  await login(A, 'ana@exemplo.com', 'senha-boa-1'); await idle(A);
  ok('entrar de novo traz os dados', (await st(A)).n === 2 && (await st(A)).plan);
  await A.screenshot({ path: path.join(__dirname, 'tmp', 'site-inicio.png') });
  // projeto que exige confirmação por e-mail
  const D = await (await br.newContext({ viewport: { width: 390, height: 820 } })).newPage(); await D.goto('http://127.0.0.1:8790/8792/');
  await D.screenshot({ path: path.join(__dirname, 'tmp', 'site-login.png') });
  await login(D, 'cris@exemplo.com', 'senha-boa-3', '[data-act=signup]');
  ok('avisa do link de confirmação', (await D.textContent('#login-msg')).includes('link de confirmação') && await D.isVisible('#login'));
  ok('sem erros no console', errs.length === 0, errs);
  await br.close(); web.close(); api.srv.close(); api2.srv.close();
  console.log(pass + ' ok, ' + fail + ' falharam'); process.exit(fail ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });
