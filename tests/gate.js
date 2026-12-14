// Testa a trava de acesso e o painel da administradora. Uso: node tests/gate.js
const { chromium } = require('playwright'), path = require('path'), fs = require('fs'), http = require('http'), { execSync } = require('child_process');
const mock = require('./mock-supabase.js');
let pass = 0, fail = 0; const ok = (n, c, x) => { if (c) pass++; else { fail++; console.log('FALHOU: ' + n + (x !== undefined ? ' -> ' + JSON.stringify(x) : '')); } };
(async () => {
  const api = await mock(8793, { gate: true, admin: 'dona@exemplo.com' }), cfg = path.join(__dirname, 'tmp', 'supa3.json');
  fs.writeFileSync(cfg, JSON.stringify({ url: 'http://127.0.0.1:8793', key: 'k' }));
  execSync('node build.js', { cwd: path.join(__dirname, '..'), env: Object.assign({}, process.env, { SUPA_CFG: cfg, SITE_OUT: 'tests/tmp/site8793' }) });
  const dir = path.join(__dirname, 'tmp', 'site8793');
  const web = http.createServer((q, r) => { const f = path.join(dir, q.url.split('?')[0] === '/' ? 'index.html' : q.url.slice(1)); if (!fs.existsSync(f)) { r.writeHead(404); return r.end(); } r.writeHead(200, { 'Content-Type': f.endsWith('.html') ? 'text/html; charset=utf-8' : 'application/octet-stream' }); r.end(fs.readFileSync(f)); });
  await new Promise(r => web.listen(8794, '127.0.0.1', r));
  const br = await chromium.launch(), errs = [];
  const dev = async () => { const p = await (await br.newContext({ viewport: { width: 390, height: 820 } })).newPage(); p.on('pageerror', e => errs.push(e.message)); await p.goto('http://127.0.0.1:8794/'); return p; };
  const sign = async (p, e, btn) => { await p.fill('#lg-email', e); await p.fill('#lg-pw', 'senha-boa-1'); await p.click(btn); await p.waitForTimeout(1200); };
  const txt = p => p.textContent('#view'), wiz = async p => { await p.click('[data-act=wizard]'); await p.click('#wz button[type=submit]'); await p.click('#wz button[type=submit]'); await p.click('label[for=p-d1]'); for (let i = 0; i < 3; i++) await p.click('#wz button[type=submit]'); await p.waitForTimeout(1300); };

  const A = await dev(); await sign(A, 'dona@exemplo.com', '[data-act=signup]');
  ok('administradora entra direto', await A.isVisible('[data-act=wizard]') && await A.isVisible('nav.tabs'));
  await wiz(A); ok('administradora guarda dados', api.rows.tc_estado.length === 1);

  const B = await dev(); await sign(B, 'cliente@exemplo.com', '[data-act=signup]');
  ok('conta nova fica aguardando', (await txt(B)).includes('Aguardando liberação') && (await txt(B)).includes('cliente@exemplo.com') && !(await B.isVisible('nav.tabs')) && !(await B.isVisible('#btn-perfil')));
  await B.click('[data-act=recheck]'); await B.waitForTimeout(900);
  ok('verificar de novo continua bloqueado', (await txt(B)).includes('Ainda não liberado'));
  const forced = await B.evaluate(async () => { try { await window.__app.Supa.rest('POST', 'tc_estado?on_conflict=user_id', { user_id: window.__app.Supa.ses.uid, dados: { x: 1 } }); return 'gravou'; } catch (e) { return 'recusado ' + e.status; } });
  ok('banco recusa conta não liberada mesmo fora da tela', forced === 'recusado 403' && api.rows.tc_estado.length === 1, forced);
  const peek = await B.evaluate(async () => (await window.__app.Supa.rest('GET', 'tc_acesso?select=email', null, 'count=none')).map(r => r.email));
  ok('cliente não vê a lista de contas', peek.length === 1 && peek[0] === 'cliente@exemplo.com', peek);
  await B.evaluate(async () => { await window.__app.Supa.rest('PATCH', 'tc_acesso?user_id=eq.' + window.__app.Supa.ses.uid, { liberado: true }); });
  ok('cliente não consegue se liberar', api.rows.tc_acesso.find(r => r.email === 'cliente@exemplo.com').liberado === false);

  await A.click('nav [data-go=inicio]'); await A.reload(); await A.waitForTimeout(1500);
  ok('início avisa do pedido de acesso', (await txt(A)).includes('1 pessoa pediu acesso') && (await txt(A)).includes('cliente@exemplo.com') && await A.evaluate(() => document.querySelector('#btn-perfil').classList.contains('dot')));
  await A.click('#btn-perfil'); await A.waitForTimeout(900);
  ok('painel lista a conta aguardando', (await txt(A)).includes('Administração de acessos') && (await txt(A)).includes('cliente@exemplo.com') && (await txt(A)).includes('1 aguardando'));
  await A.screenshot({ path: path.join(__dirname, 'tmp', 'admin.png'), fullPage: true });
  await A.click('[data-act=adm-on]'); await A.waitForTimeout(900);
  ok('liberar muda o status', (await txt(A)).includes('0 aguardando') && await A.isVisible('[data-act=adm-off]'));
  await B.click('[data-act=recheck]'); await B.waitForTimeout(1300);
  ok('cliente liberado entra', await B.isVisible('[data-act=wizard]') && await B.isVisible('nav.tabs'));
  await wiz(B); ok('cliente guarda dados depois de liberado', api.rows.tc_estado.length === 2);
  await B.click('#btn-perfil'); ok('cliente não vê painel de administração', !(await txt(B)).includes('Administração de acessos'));

  const yest = new Date(Date.now() - 864e5).toISOString().slice(0, 10);
  await A.fill('[data-admdate]', yest); await A.dispatchEvent('[data-admdate]', 'change'); await A.waitForTimeout(900);
  ok('validade vencida aparece no painel', (await txt(A)).includes('Vencido'));
  await B.reload(); await B.waitForTimeout(1300);
  ok('cliente vencido é barrado', (await txt(B)).includes('Seu acesso venceu') && !(await B.isVisible('nav.tabs')));
  await B.screenshot({ path: path.join(__dirname, 'tmp', 'bloqueado.png') });
  await A.fill('[data-admdate]', ''); await A.dispatchEvent('[data-admdate]', 'change'); await A.waitForTimeout(700);
  await A.click('[data-act=adm-off]'); await A.waitForTimeout(900);
  await B.click('[data-act=recheck]'); await B.waitForTimeout(1000);
  ok('bloqueio volta para aguardando', (await txt(B)).includes('Aguardando liberação'));
  ok('dados do cliente continuam guardados', api.rows.tc_estado.length === 2);
  // bloqueio vale sem a cliente recarregar a página
  await A.click('[data-act=adm-on]'); await A.waitForTimeout(800); await B.click('[data-act=recheck]'); await B.waitForTimeout(1300);
  ok('liberada de novo, volta ao app', await B.isVisible('nav.tabs'));
  await A.click('[data-act=adm-off]'); await A.waitForTimeout(800);
  await B.evaluate(() => document.dispatchEvent(new Event('visibilitychange'))); await B.waitForTimeout(1300);
  ok('bloqueio vale ao voltar para o app, sem recarregar', (await txt(B)).includes('Aguardando liberação') && !(await B.isVisible('nav.tabs')));
  await A.click('[data-act=adm-on]'); await A.waitForTimeout(800); await B.click('[data-act=recheck]'); await B.waitForTimeout(1300);
  await A.click('[data-act=adm-off]'); await A.waitForTimeout(800);
  await B.click('nav [data-go=registrar]'); await B.fill('#f-date', '2026-12-10'); await B.fill('#f-dist', '5'); await B.fill('#f-dur', '33:00');
  await B.check('#lk-x'); await B.click('[data-act=reg-next]'); await B.click('#f button[type=submit]'); await B.waitForTimeout(1800);
  ok('bloqueio vale na primeira gravação recusada', (await txt(B)).includes('Aguardando liberação') && api.rows.tc_treinos.length === 0);
  const notAdmin = await B.evaluate(async () => { try { await window.__app.Supa.rest('PATCH', 'tc_acesso?user_id=eq.' + window.__app.Supa.ses.uid, { liberado: true }, 'return=representation').then(r => { if (!r.length) throw new Error('vazio'); }); return 'alterou'; } catch (e) { return 'recusado'; } });
  ok('cliente continua sem conseguir se liberar', notAdmin === 'recusado' && !api.rows.tc_acesso.find(r => r.email === 'cliente@exemplo.com').liberado);
  await B.click('[data-act=logout]'); await B.click('[data-act=confirm-yes]');
  ok('bloqueado consegue sair', await B.isVisible('#login'));
  ok('sem erros no console', errs.length === 0, errs);
  await br.close(); web.close(); api.srv.close();
  console.log(pass + ' ok, ' + fail + ' falharam'); process.exit(fail ? 1 : 0);
})().catch(e => { console.error(String(e).split('\n').slice(0, 6).join('\n')); process.exit(1); });
