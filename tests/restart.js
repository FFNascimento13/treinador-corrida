// Testa "Recomeçar depois de uma pausa". Uso: node tests/restart.js
const { chromium } = require('playwright'), path = require('path');
let pass = 0, fail = 0; const ok = (n, c, x) => { if (c) pass++; else { fail++; console.log('FALHOU: ' + n + (x !== undefined ? ' -> ' + JSON.stringify(x) : '')); } };
const file = 'file://' + path.join(__dirname, '..', 'dist', 'treinador-corrida.html');
(async () => {
  const br = await chromium.launch(), errs = [];
  const open = async () => {
    const p = await (await br.newContext({ viewport: { width: 390, height: 820 } })).newPage(); p.on('pageerror', e => errs.push(e.message));
    await p.goto(file);
    await p.evaluate(() => { // pessoa que ficou 40 dias parada, com plano vencido e ritmos calibrados
      const C = window.Core, t = C.ymd(new Date()), d = n => C.addDays(t, -n);
      const profile = { days: [1, 3, 6], goal: '5k', typDist: '5', typPace: '6:45', best5k: '31:40', best5kDate: d(90), calib: { r: 375 }, pain: 'nao', health: 'nao', strength: '0', prescription: 'distancia', maxWeekday: '40', runsPerWeek: '3' };
      const plan = C.buildPlan(profile, d(60));
      const activities = [50, 47, 44, 40].map((n, i) => ({ id: 'old' + i, date: d(n), distKm: 5, durSec: 1900 + i * 10, movingSec: 1900 + i * 10, pausedSec: 0, type: 'leve', rpe: 4, splits: [], source: 'manual' }));
      localStorage.setItem('treinador-corrida-v1', JSON.stringify({ v: 1, profile, plan, activities, chat: [], settings: { chatHistory: null, deleted: [] }, updatedAt: Date.now() }));
    });
    await p.reload(); return p;
  };
  const st = p => p.evaluate(() => window.__app.state), txt = p => p.textContent('#view');
  const finish = async p => { for (let i = 0; i < 5; i++) await p.click('#wz button[type=submit]'); await p.waitForTimeout(300); };

  let p = await open();
  ok('início avisa da pausa', (await txt(p)).includes('dias sem treino registrado') && !(await txt(p)).includes('Bloco de 4 semanas concluído'));
  await p.click('nav [data-go=plano]');
  ok('plano vencido sugere recomeço em vez de aumentar carga', (await txt(p)).includes('dias sem treino registrado') && await p.isVisible('[data-go=recomecar]'));
  await p.click('.note [data-go=recomecar]');
  ok('tela de recomeço', (await txt(p)).includes('Recomeçar depois de uma pausa') && (await txt(p)).includes('Se a parada foi por lesão') && await p.isChecked('#rs-keep'));
  await p.screenshot({ path: path.join(__dirname, 'tmp', 'recomecar.png'), fullPage: true });
  await p.click('[data-act=restart-go]');
  ok('entrevista sem marcas antigas', (await p.inputValue('#p-best')) === '' && (await p.inputValue('#p-pace')) === '6:45' && (await txt(p)).includes('Depois de uma pausa'));
  await p.click('[data-act=wz-cancel]');
  ok('cancelar não muda nada', (await txt(p)).includes('Recomeçar depois de uma pausa') && (await st(p)).profile.calib && (await st(p)).activities.length === 4);
  await p.click('[data-act=restart-go]'); await p.fill('#p-pace', '7:20'); await finish(p);
  let s = await st(p), w1 = s.plan.weeks[0];
  ok('plano de retorno só com corridas leves', /Retorno/.test(w1.focus) && s.plan.weeks.every(w => w.sessions.every(x => x.kind !== 'qualidade')) && /acelerações/.test(s.plan.weeks[2].sessions.map(x => x.title).join()) && /4 semanas/.test(s.plan.notes[0]), s.plan.notes[0]);
  ok('ritmos pela entrevista nova e data do recomeço', !s.profile.calib && !s.profile.best5k && s.profile.typPace === '7:20' && s.profile.since === s.plan.createdAt);
  ok('histórico mantido', s.activities.length === 4);
  await p.click('nav [data-go=inicio]');
  ok('aviso de pausa some', !(await txt(p)).includes('dias sem treino registrado'));
  await p.click('nav [data-go=evolucao]');
  ok('evolução mostra o histórico, mas sem tendência antiga', (await p.locator('[data-act=open-act]').count()) === 4 && (await txt(p)).includes('Desde o recomeço') && !(await txt(p)).includes('Sinal de evolução'));
  await p.click('#btn-perfil');
  ok('calibração espera treinos novos', (await txt(p)).includes('Há 0 registrado'));
  await p.reload(); ok('persiste ao recarregar', (await st(p)).profile.since && (await st(p)).activities.length === 4);

  p = await open();
  await p.click('nav [data-go=plano]'); await p.click('section [data-go=recomecar]'); await p.check('#rs-wipe'); await p.click('[data-act=restart-go]');
  ok('apagar pede confirmação', (await p.textContent('#modal')).includes('Apagar os 4 treinos'));
  await p.click('[data-act=confirm-yes]');
  ok('ainda não apagou antes de terminar', (await st(p)).activities.length === 4);
  await finish(p); s = await st(p);
  ok('histórico apagado ao terminar', s.activities.length === 0 && ['old0', 'old1', 'old2', 'old3'].every(id => s.settings.deleted.includes(id)) && /Retorno/.test(s.plan.weeks[0].focus));

  p = await open();
  await p.click('nav [data-go=plano]'); await p.click('[data-act=new-block]'); s = await st(p);
  ok('bloco gerado depois de pausa também é de retorno', /Retorno/.test(s.plan.weeks[0].focus) && s.plan.base === 30, [s.plan.weeks[0].focus, s.plan.base]);
  ok('sem rolagem lateral', await p.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth));
  ok('sem erros no console', errs.length === 0, errs);
  await br.close(); console.log(pass + ' ok, ' + fail + ' falharam'); process.exit(fail ? 1 : 0);
})().catch(e => { console.error(String(e).split('\n').slice(0, 5).join('\n')); process.exit(1); });
