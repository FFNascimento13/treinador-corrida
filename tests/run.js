// Testes no navegador (Chromium já instalado). Uso: node tests/run.js
const { chromium } = require('playwright'), path = require('path'), fs = require('fs');
const file = 'file://' + path.join(__dirname, '..', 'dist', 'treinador-corrida.html'), tmp = path.join(__dirname, 'tmp');
fs.mkdirSync(tmp, { recursive: true });
let pass = 0, fail = 0;
const ok = (name, cond, extra) => { if (cond) pass++; else { fail++; console.log('FALHOU: ' + name + (extra !== undefined ? ' -> ' + JSON.stringify(extra) : '')); } };

// treino sintético: 5 km, parciais 6:10, 6:20, 6:30, 6:45, 6:55, FC subindo
const paces = [370, 380, 390, 405, 415], t0 = Date.parse('2026-11-10T09:00:00Z');
function track() { const p = []; let d = 0, t = 0; p.push({ t, d, hr: 140 }); for (let k = 0; k < 5; k++) { const sp = 1000 / paces[k]; for (let s = 5; s <= paces[k]; s += 5) { t += 5; d += sp * 5; p.push({ t, d, hr: 145 + k * 5 }); } } return p; }
const pts = track(), iso = t => new Date(t0 + t * 1000).toISOString();
const gpx = '<?xml version="1.0"?><gpx version="1.1" xmlns="http://www.topografix.com/GPX/1/1" xmlns:gpxtpx="http://www.garmin.com/xmlschemas/TrackPointExtension/v1"><trk><trkseg>' +
  pts.map(p => '<trkpt lat="' + (-22 + p.d / 111195).toFixed(7) + '" lon="-47.89"><ele>' + (850 + p.d / 250).toFixed(1) + '</ele><time>' + iso(p.t) + '</time><extensions><gpxtpx:TrackPointExtension><gpxtpx:hr>' + p.hr + '</gpxtpx:hr><gpxtpx:cad>84</gpxtpx:cad></gpxtpx:TrackPointExtension></extensions></trkpt>').join('') + '</trkseg></trk></gpx>';
const tcx = '<?xml version="1.0"?><TrainingCenterDatabase xmlns="http://www.garmin.com/xmlschemas/TrainingCenterDatabase/v2"><Activities><Activity Sport="Running"><Lap><TotalTimeSeconds>1800</TotalTimeSeconds><DistanceMeters>3870</DistanceMeters><Track>' +
  pts.map(p => '<Trackpoint><Time>' + iso(p.t) + '</Time><DistanceMeters>' + p.d.toFixed(1) + '</DistanceMeters><HeartRateBpm><Value>' + p.hr + '</Value></HeartRateBpm></Trackpoint>').join('') + '</Track></Lap></Activity></Activities></TrainingCenterDatabase>';
const csv = 'Data;Distância (km);Duração;FC média\n01/11/2026;5,0;32:30;150\n03/11/2026;abc;30:00;\n05/11/2026;6,2;41:10;152\n';
fs.writeFileSync(path.join(tmp, 'treino.gpx'), gpx);

(async () => {
  const br = await chromium.launch(), ctx = await br.newContext({ viewport: { width: 390, height: 800 } }), page = await ctx.newPage();
  const net = [], errs = [];
  page.on('request', r => { if (!r.url().startsWith('file:') && !r.url().startsWith('blob:') && !r.url().startsWith('data:')) net.push(r.url()); });
  page.on('pageerror', e => errs.push(e.message)); page.on('console', m => { if (m.type() === 'error') errs.push(m.text()); });
  await page.goto(file);

  const r = await page.evaluate(({ gpx, tcx, csv }) => {
    const C = window.Core, err = (n, t) => { try { C.importFile(n, t); return null; } catch (e) { return e.message; } };
    const g = C.importFile('a.gpx', gpx).summary, t = C.importFile('a.tcx', tcx).summary, c = C.importFile('a.csv', csv);
    const paused = C.summarize([{ t: 0, d: 0 }, { t: 300, d: 1000 }, { t: 360, d: 1000 }, { t: 660, d: 2000 }]);
    return {
      dur: [C.parseDur('32:30'), C.parseDur('1:02:03'), C.parseDur('32'), C.parseDur('5:75'), C.parseDur('abc')],
      num: [C.parseNum('5,2'), C.parseNum('1.234,5'), C.parseNum('x')],
      pace: C.fmtPace(C.paceOf(1950, 5)), kmh: C.kmh(1950, 5), fd: C.fmtDur(3723),
      date: [C.parseDate('01/11/2026').ymd, C.parseDate('2026-02-30'), C.mondayOf('2026-11-12'), C.weekdayIdx('2026-11-15')],
      g: { d: g.distKm, dur: g.durSec, sp: g.splits.map(s => Math.round(s.sec)), hr: g.hrAvg, hrx: g.hrMax, ele: g.elevGain, cad: g.cadence, date: g.date, warn: g.warnings.length },
      t: { d: t.distKm, dur: t.durSec, sp: t.splits.length, hr: t.hrAvg, miss: t.missing.length },
      c: { kind: c.kind, n: c.activities.length, rej: c.rejected, d: c.activities.map(a => a.distKm) },
      paused: [paused.pausedSec, paused.movingSec, Math.round(paused.paceSec)],
      e: [err('a.gpx', ''), err('a.gpx', '<gpx><trk>'), err('a.fit', 'xx'), err('a.xyz', 'xx'), err('a.csv', 'a,b\n1,2'), err('a.gpx', '<gpx></gpx>'), err('a.tcx', '<gpx></gpx>')],
      val: [C.validate({ date: '2026-11-10', distKm: 0, durSec: 100 }).errors.length, C.validate({ date: '2026-11-10', distKm: 5, durSec: 300 }).warnings.length, C.validate({ date: '2026-11-10', distKm: 5, durSec: 1950, rpe: 11 }).errors.length],
      z: C.zones({ typPace: '6:30' }), zb: C.zones({ best5k: '30:00', typPace: '6:30' }),
      cons: C.buildPlan({ days: [0, 2, 4], pain: 'sim', typDist: '5', typPace: '6:30' }, '2026-11-09').weeks.flatMap(w => w.sessions).every(s => s.kind !== 'qualidade'),
      plan: C.buildPlan({ days: [1, 3, 5], goal: '5k', typDist: '5', typPace: '6:30' }, '2026-11-09').weeks.map(w => w.sessions.map(s => s.kind + s.estMin).join(','))
    };
  }, { gpx, tcx, csv });
  ok('parseDur', JSON.stringify(r.dur) === '[1950,3723,1920,null,null]', r.dur);
  ok('parseNum', r.num[0] === 5.2 && r.num[1] === 1234.5 && Number.isNaN(r.num[2]), r.num);
  ok('pace 6:30', r.pace === '6:30'); ok('kmh', Math.abs(r.kmh - 9.2308) < 1e-3, r.kmh); ok('fmtDur', r.fd === '1:02:03');
  ok('datas', r.date[0] === '2026-11-01' && r.date[1] === null && r.date[2] === '2026-11-09' && r.date[3] === 6, r.date);
  ok('gpx distância', Math.abs(r.g.d - 5) < 0.02, r.g.d); ok('gpx duração', r.g.dur === 1960, r.g.dur);
  ok('gpx parciais', r.g.sp.length === 5 && r.g.sp.every((s, i) => Math.abs(s - paces[i]) <= 3), r.g.sp);
  ok('gpx fc/elev/cad', r.g.hr > 150 && r.g.hrx === 165 && r.g.ele >= 15 && r.g.ele <= 21 && r.g.cad === 168 && r.g.warn === 2, r.g);
  ok('tcx usa totais do relógio', r.t.d === 3.87 && r.t.dur === 1800 && r.t.sp === 5 && r.t.hr > 150 && r.t.miss === 2, r.t);
  ok('csv lista', r.c.kind === 'multi' && r.c.n === 2 && r.c.rej.length === 1 && r.c.rej[0].line === 3 && r.c.d[1] === 6.2, r.c);
  ok('pausas', r.paused[0] === 60 && r.paused[1] === 600 && r.paused[2] === 300, r.paused);
  ok('erros de arquivo', r.e.every(x => typeof x === 'string' && x.length > 20), r.e);
  ok('validação', r.val[0] === 1 && r.val[1] === 1 && r.val[2] === 1, r.val);
  ok('zonas', Math.round(r.z.easy[0]) === 421 && Math.round(r.zb.easy[0]) === 432, [r.z, r.zb]);
  ok('plano conservador sem intensidade', r.cons); ok('plano 4 semanas', r.plan.length === 4 && r.plan[1].includes('qualidade'), r.plan);

  // fluxo na interface
  await page.click('[data-act=wizard]');
  await page.click('#wz button[type=submit]'); await page.click('#wz button[type=submit]');
  await page.click('#wz button[type=submit]');
  ok('exige dias', await page.isVisible('#wz-err'));
  for (const d of [1, 3, 5]) await page.click('label[for=p-d' + d + ']');
  await page.click('#wz button[type=submit]'); await page.click('#wz button[type=submit]'); await page.click('#wz button[type=submit]');
  ok('plano criado', (await page.textContent('h1')).includes('Plano de 4 semanas'));
  ok('sem rolagem lateral (plano)', await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth));
  await page.screenshot({ path: path.join(tmp, 'plano.png'), fullPage: true });
  await page.click('nav [data-go=registrar]');
  await page.setInputFiles('#f-file', { name: 'ruim.gpx', mimeType: 'application/gpx+xml', buffer: Buffer.from('<gpx><trk>') });
  await page.waitForSelector('.note.crit');
  ok('erro de arquivo visível', (await page.textContent('#view')).includes('Não consegui ler o arquivo'));
  await page.setInputFiles('#f-file', path.join(tmp, 'treino.gpx'));
  await page.waitForSelector('.note.good');
  ok('prévia da importação', (await page.inputValue('#f-dist')).startsWith('5,0') && (await page.textContent('#f-pace')).includes('6:3'));
  await page.screenshot({ path: path.join(tmp, 'registrar.png'), fullPage: true });
  await page.check('input[name=f-link] >> nth=0'); await page.click('[data-act=reg-next]');
  await page.fill('#f-rpe', '8'); await page.selectOption('#f-pain', 'sim'); await page.fill('#f-pwhere', 'panturrilha'); await page.check('#f-cond0');
  await page.click('#f button[type=submit]');
  const rep = await page.textContent('#view');
  ok('relatório', rep.includes('O que merece atenção') && rep.includes('Próximo treino') && rep.includes('segunda metade') && rep.includes('panturrilha'), rep.slice(0, 300));
  ok('sem rolagem lateral (análise)', await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth));
  await page.screenshot({ path: path.join(tmp, 'analise.png'), fullPage: true });
  // registro manual inválido e válido
  await page.click('nav [data-go=registrar]'); await page.click('[data-act=reg-next]');
  ok('manual inválido bloqueia', await page.isVisible('#f-err'));
  for (let i = 0; i < 4; i++) {
    await page.click('nav [data-go=registrar]');
    await page.fill('#f-date', '2026-11-0' + (2 + i * 2)); await page.fill('#f-dist', '5'); await page.fill('#f-dur', ['33:20', '32:55', '32:20', '31:50'][i]);
    await page.check('#lk-x'); await page.click('[data-act=reg-next]'); await page.fill('#f-rpe', '4'); await page.click('#f button[type=submit]');
  }
  await page.click('nav [data-go=evolucao]');
  const ev = await page.textContent('#view');
  ok('evolução com tendência', ev.includes('esforço maior') && ev.includes('Distância por semana'), ev.slice(0, 400));
  ok('sem rolagem lateral (evolução)', await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth));
  await page.screenshot({ path: path.join(tmp, 'evolucao.png'), fullPage: true });
  await page.click('nav [data-go=conversar]'); await page.click('[data-act=hist-on]'); await page.click('[data-ask="Por que estagnei?"]');
  await page.fill('#chat-in', 'estou com dor no peito'); await page.click('#chat button[type=submit]');
  const ch = await page.textContent('#msgs');
  ok('conversa', ch.includes('mesmo ritmo') && ch.includes('192'), ch.slice(-300));
  // persistência, backup e exclusão
  await page.reload();
  ok('persistiu', await page.evaluate(() => window.__app.state.activities.length === 5 && !!window.__app.state.plan));
  await page.click('#btn-perfil'); await page.click('[data-act=export-copy]');
  const bk = JSON.parse(await page.inputValue('#bk-text'));
  ok('backup', bk.v === 1 && bk.activities.length === 5 && !JSON.stringify(bk).includes('"lat"'));
  await page.click('[data-act=wipe]'); await page.click('[data-act=confirm-no]');
  ok('cancelar não apaga', await page.evaluate(() => window.__app.state.activities.length === 5));
  await page.click('[data-act=wipe]'); await page.click('[data-act=confirm-yes]');
  ok('apagou', await page.evaluate(() => window.__app.state.activities.length === 0 && localStorage.getItem('treinador-corrida-v1') === null));
  await page.setInputFiles('#bk-file', { name: 'b.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(bk)) }).catch(() => {});
  await page.click('#btn-perfil'); await page.setInputFiles('#bk-file', { name: 'b.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(bk)) });
  await page.click('[data-act=confirm-yes]');
  ok('restaurou backup', await page.evaluate(() => window.__app.state.activities.length === 5));
  ok('nenhuma chamada de rede', net.length === 0, net); ok('sem erros no console', errs.length === 0, errs);
  await ctx.close();
  const dark = await br.newContext({ viewport: { width: 1100, height: 800 }, colorScheme: 'dark' }), p2 = await dark.newPage();
  await p2.goto(file); await p2.screenshot({ path: path.join(tmp, 'inicio-escuro.png') });
  await br.close();
  console.log(pass + ' ok, ' + fail + ' falharam'); process.exit(fail ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });
