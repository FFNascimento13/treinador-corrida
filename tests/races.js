// Testa provas, treino extra e fortalecimento. Uso: node tests/races.js
const { chromium } = require('playwright'), path = require('path');
let pass = 0, fail = 0; const ok = (n, c, x) => { if (c) pass++; else { fail++; console.log('FALHOU: ' + n + (x !== undefined ? ' -> ' + JSON.stringify(x) : '')); } };
const file = 'file://' + path.join(__dirname, '..', 'dist', 'treinador-corrida.html');
(async () => {
  const br = await chromium.launch(), errs = [], p = await (await br.newContext({ viewport: { width: 390, height: 820 } })).newPage();
  p.on('pageerror', e => errs.push(e.message));
  await p.goto(file);
  await p.evaluate(() => {
    const C = window.Core, t = C.ymd(new Date());
    const profile = { days: [1, 3, 6], goal: '5k', typDist: '5', typPace: '6:45', pain: 'nao', health: 'nao', strength: '2', prescription: 'distancia', maxWeekday: '40' };
    localStorage.setItem('treinador-corrida-v1', JSON.stringify({ v: 1, profile, plan: C.buildPlan(profile, C.mondayOf(t)), activities: [], races: [], chat: [], settings: { chatHistory: null, deleted: [] }, updatedAt: Date.now() }));
  });
  await p.reload();
  const st = () => p.evaluate(() => window.__app.state), txt = () => p.textContent('#view'), sess = async id => (await st()).plan.weeks.flatMap(w => w.sessions).find(s => s.id === id);
  const all = async () => (await st()).plan.weeks.flatMap(w => w.sessions);
  const C = { add: (d, n) => { const x = new Date(d + 'T12:00:00'); x.setDate(x.getDate() + n); return x.toISOString().slice(0, 10); } };

  // prova dois dias depois de um treino de intensidade
  const q = (await all()).filter(s => s.kind === 'qualidade' && s.date > new Date().toISOString().slice(0, 10))[0];
  const raceDate = C.add(q.date, 2), after = (await all()).filter(s => s.kind !== 'leve' && s.date > raceDate && s.date <= C.add(raceDate, 2));
  await p.click('nav [data-go=plano]');
  ok('plano explica as provas', (await txt()).includes('Vai correr uma prova?'));
  await p.click('details:has(#race) summary'); await p.fill('#r-name', 'Corrida de Natal'); await p.fill('#r-dist', '10'); await p.fill('#r-goal', '1:05:00'); await p.click('#race button[type=submit]');
  ok('data obrigatória', await p.isVisible('#r-err'));
  await p.fill('#r-date', raceDate); await p.click('#race button[type=submit]');
  let s = await st();
  ok('prova salva', s.races.length === 1 && s.races[0].distKm === 10 && s.races[0].goal === '1:05:00');
  ok('treino forte antes da prova vira leve', (await sess(q.id)).title === 'Corrida leve antes da prova' && (await sess(q.id)).lightened);
  for (const a of after) ok('treino forte depois da prova vira recuperação', (await sess(a.id)).title === 'Corrida leve de recuperação', a.date);
  ok('cartão da prova aparece na semana', (await txt()).includes('Prova: Corrida de Natal') && (await txt()).includes('Ritmo da meta: 6:30'));
  await p.click('details.k-prova summary >> nth=0');
  await p.click('[data-act=del-race] >> nth=0'); await p.click('[data-act=confirm-yes]');
  ok('remover prova devolve os treinos', (await sess(q.id)).kind === 'qualidade' && !(await sess(q.id)).byRace && (await st()).races.length === 0);

  // prova no mesmo dia de uma sessão
  const lg = (await all()).filter(x => x.kind === 'longo' && x.date > new Date().toISOString().slice(0, 10))[0];
  await p.click('details:has(#race) summary'); await p.fill('#r-name', 'Rústica'); await p.fill('#r-date', lg.date); await p.fill('#r-dist', '5'); await p.fill('#r-goal', '31:00'); await p.click('#race button[type=submit]');
  ok('sessão do dia sai do plano', (await sess(lg.id)).status === 'prova' && !(await txt()).includes('Corrida longa' + ' '));
  ok('próxima sessão ignora o dia da prova', (await p.evaluate(() => window.Core.nextSession(window.__app.state.plan, window.Core.ymd(new Date())).id)) !== lg.id);
  await p.click('details.k-prova summary >> nth=0'); await p.click('[data-act=reg-race]');
  ok('registro já marca a prova', await p.isChecked('input[value^="r:"]') && (await p.inputValue('#f-type')) === 'prova');
  await p.fill('#f-date', lg.date); await p.fill('#f-dist', '5'); await p.fill('#f-dur', '30:20'); await p.click('[data-act=reg-next]'); await p.fill('#f-rpe', '9'); await p.click('#f button[type=submit]');
  s = await st();
  ok('prova registrada', s.races[0].activityId === s.activities[0].id && s.activities[0].raceId === s.races[0].id && (await sess(lg.id)).status === 'prova');
  ok('análise compara com a meta', (await txt()).includes('Meta cumprida') && (await txt()).includes('Depois da prova'));

  // treino extra
  const pend = (await all()).filter(x => x.status === 'pendente')[0];
  await p.click('nav [data-go=registrar]'); await p.fill('#f-date', pend.date); await p.fill('#f-dist', '6'); await p.fill('#f-dur', '40:00');
  await p.click('[data-act=reg-next]');
  ok('exige dizer o que é o treino', (await p.textContent('#f-err')).includes('treino extra'));
  await p.check('#lk-x'); await p.click('[data-act=reg-next]'); await p.click('#f button[type=submit]');
  s = await st(); const ex = s.activities.find(a => a.extra);
  ok('treino extra não marca a sessão', ex && (await sess(pend.id)).status === 'pendente');
  ok('análise do treino extra', (await txt()).includes('Treino extra, fora do plano') && (await txt()).includes('Vínculo com o plano'));
  await p.selectOption('#lnk-sel', 's:' + pend.id); await p.click('[data-act=link]');
  ok('vincular depois marca a sessão', (await sess(pend.id)).status === 'feito' && (await st()).activities.find(a => a.id === ex.id).sessionId === pend.id);
  await p.click('[data-act=unlink]');
  ok('desvincular devolve a sessão', (await sess(pend.id)).status === 'pendente' && (await sess(pend.id)).activityId === null);

  // fortalecimento
  await p.click('nav [data-go=plano]'); await p.selectOption('#pl-str', '5');
  s = await st();
  ok('fortalecimento no número exato', s.profile.strength === '5' && /5× por semana/.test(s.plan.strength) && /alterne/.test(s.plan.strength) && (await txt()).includes('5× por semana'));
  await p.click('[data-act=wizard]'); await p.click('#wz button[type=submit]'); await p.click('#wz button[type=submit]');
  ok('entrevista oferece de 0 a 7', (await p.locator('#p-str option').count()) === 8 && (await p.inputValue('#p-str')) === '5');
  ok('campos com letra de 16px (sem zoom no iPhone)', await p.evaluate(() => getComputedStyle(document.querySelector('#p-str')).fontSize) === '16px');
  ok('sem rolagem lateral na entrevista', await p.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth));
  await p.reload(); ok('tudo persiste', (await st()).races.length === 1 && (await st()).profile.strength === '5');
  ok('sem erros no console', errs.length === 0, errs);
  await br.close(); console.log(pass + ' ok, ' + fail + ' falharam'); process.exit(fail ? 1 : 0);
})().catch(e => { console.error(String(e).split('\n').slice(0, 5).join('\n')); process.exit(1); });
