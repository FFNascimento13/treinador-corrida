/* Lógica do Treinador de Corrida: cálculos, importação, plano, análise e conversa.
   Tudo roda no aparelho. Nenhuma função aqui faz chamadas de rede. */
(function (g) {
'use strict';
const C = {};
const pad = n => String(n).padStart(2, '0');
const DOW = ['seg', 'ter', 'qua', 'qui', 'sex', 'sáb', 'dom'];
const DOW_LONG = ['segunda', 'terça', 'quarta', 'quinta', 'sexta', 'sábado', 'domingo'];
C.DOW = DOW; C.DOW_LONG = DOW_LONG;

/* ---------- números, tempos e datas ---------- */
C.norm = s => String(s || '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').trim();
C.parseNum = s => {
  if (s == null) return NaN;
  s = String(s).trim().replace(/\s/g, '');
  if (!s) return NaN;
  if (s.includes(',') && s.includes('.')) s = s.replace(/\./g, '').replace(',', '.');
  else s = s.replace(',', '.');
  return /^-?\d+(\.\d+)?$/.test(s) ? parseFloat(s) : NaN;
};
// "32:30" -> 1950 s; "1:02:03" -> 3723 s; "32" -> 32 min
C.parseDur = s => {
  if (s == null) return NaN;
  s = String(s).trim();
  if (!s) return NaN;
  if (!s.includes(':')) { const n = C.parseNum(s); return n >= 0 ? n * 60 : NaN; }
  const p = s.split(':');
  if (p.length > 3 || p.some(x => !/^\d+([.,]\d+)?$/.test(x.trim()))) return NaN;
  const n = p.map(x => parseFloat(x.replace(',', '.')));
  if (p.length === 2) return n[1] < 60 ? n[0] * 60 + n[1] : NaN;
  return n[1] < 60 && n[2] < 60 ? n[0] * 3600 + n[1] * 60 + n[2] : NaN;
};
C.parsePace = s => (String(s || '').includes(':') ? C.parseDur(s) : NaN);
C.fmtPace = s => { if (!isFinite(s) || s <= 0) return '–'; s = Math.round(s); return Math.floor(s / 60) + ':' + pad(s % 60); };
C.fmtDur = s => {
  if (!isFinite(s) || s < 0) return '–';
  s = Math.round(s);
  const h = Math.floor(s / 3600), m = Math.floor(s % 3600 / 60), x = s % 60;
  return h ? h + ':' + pad(m) + ':' + pad(x) : m + ':' + pad(x);
};
C.fmtKm = km => (isFinite(km) ? km.toFixed(2).replace('.', ',') : '–');
C.fmt1 = n => (isFinite(n) ? n.toFixed(1).replace('.', ',') : '–');
C.paceOf = (sec, km) => (km > 0 && sec > 0 ? sec / km : NaN);
C.kmh = (sec, km) => (sec > 0 ? km / (sec / 3600) : NaN);
C.ymd = d => d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate());
C.fromYmd = s => { const p = String(s).slice(0, 10).split('-').map(Number); return new Date(p[0], p[1] - 1, p[2]); };
C.addDays = (s, n) => { const d = C.fromYmd(s); d.setDate(d.getDate() + n); return C.ymd(d); };
C.weekdayIdx = s => (C.fromYmd(s).getDay() + 6) % 7;
C.mondayOf = s => C.addDays(s, -C.weekdayIdx(s));
C.daysBetween = (a, b) => Math.round((C.fromYmd(b) - C.fromYmd(a)) / 864e5);
C.fmtDate = s => { const d = C.fromYmd(s); return DOW[C.weekdayIdx(s)] + ', ' + d.getDate() + '/' + pad(d.getMonth() + 1); };
C.fmtDM = s => { const d = C.fromYmd(s); return d.getDate() + '/' + pad(d.getMonth() + 1); };
C.parseDate = s => {
  s = String(s || '').trim();
  let m = s.match(/^(\d{4})-(\d{1,2})-(\d{1,2})(?:[T ](\d{1,2}):(\d{2}))?/), y, mo, d, t = '';
  if (m) { y = +m[1]; mo = +m[2]; d = +m[3]; if (m[4]) t = pad(m[4]) + ':' + m[5]; }
  else {
    m = s.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})(?:[ ,]+(\d{1,2}):(\d{2}))?/);
    if (!m) return null;
    d = +m[1]; mo = +m[2]; y = +m[3]; if (m[4]) t = pad(m[4]) + ':' + m[5];
  }
  const dt = new Date(y, mo - 1, d);
  if (dt.getFullYear() !== y || dt.getMonth() !== mo - 1 || dt.getDate() !== d) return null;
  return { ymd: y + '-' + pad(mo) + '-' + pad(d), time: t };
};
C.haversine = (la1, lo1, la2, lo2) => {
  const R = 6371008.8, r = Math.PI / 180, dLa = (la2 - la1) * r, dLo = (lo2 - lo1) * r;
  const a = Math.sin(dLa / 2) ** 2 + Math.cos(la1 * r) * Math.cos(la2 * r) * Math.sin(dLo / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(a));
};
const round5 = n => Math.max(5, Math.round(n / 5) * 5);
const clamp = (n, a, b) => Math.min(b, Math.max(a, n));
const mean = a => (a.length ? a.reduce((x, y) => x + y, 0) / a.length : NaN);

/* ---------- validação de um treino ---------- */
C.validate = a => {
  const errors = [], warnings = [];
  if (!a.date || !C.parseDate(a.date)) errors.push('Informe a data do treino.');
  if (!(a.distKm > 0)) errors.push('A distância precisa ser maior que zero (em km, ex.: 5,2).');
  else if (a.distKm > 300) errors.push('Distância acima de 300 km. Confira se o valor está em km.');
  if (!(a.durSec > 0)) errors.push('Informe a duração no formato min:seg (ex.: 32:30) ou h:min:seg.');
  if (a.rpe != null && !(a.rpe >= 1 && a.rpe <= 10)) errors.push('O esforço percebido vai de 1 a 10.');
  for (const k of ['hrAvg', 'hrMax']) if (a[k] != null && !(a[k] >= 30 && a[k] <= 240)) errors.push('Frequência cardíaca fora do intervalo esperado (30 a 240 bpm).');
  if (a.hrAvg && a.hrMax && a.hrAvg > a.hrMax) errors.push('A frequência média não pode ser maior que a máxima.');
  if (!errors.length) {
    const p = a.durSec / a.distKm;
    if (p < 150) warnings.push('O ritmo calculado (' + C.fmtPace(p) + ' min/km) é muito rápido para corrida. Confira distância e duração.');
    if (p > 900) warnings.push('O ritmo calculado (' + C.fmtPace(p) + ' min/km) é de caminhada lenta. Confira distância e duração.');
  }
  return { errors, warnings };
};

/* ---------- resumo a partir de pontos de percurso ---------- */
// pts: [{t: segundos|null, d: metros|null, lat, lon, ele, hr, cad}]
C.summarize = function (pts) {
  const found = [], missing = [], warnings = [];
  if (!pts.length) throw new Error('O arquivo não tem pontos de percurso.');
  const hasD = pts.some(p => p.d != null);
  if (!hasD) {
    if (pts.filter(p => p.lat != null).length < 2) throw new Error('O arquivo não traz distância nem coordenadas GPS, então não dá para calcular o treino.');
    let acc = 0, prev = null;
    for (const p of pts) { if (p.lat != null) { if (prev) acc += C.haversine(prev.lat, prev.lon, p.lat, p.lon); prev = p; } p.d = acc; }
    found.push('Distância (calculada pelas coordenadas GPS; pode diferir um pouco do relógio)');
  } else {
    let last = 0;
    for (const p of pts) { if (p.d == null || p.d < last) p.d = last; last = p.d; }
    found.push('Distância (registrada no arquivo)');
  }
  let distM = pts[pts.length - 1].d;
  if (!(distM >= 50)) throw new Error('A distância encontrada no arquivo é menor que 50 m. O arquivo pode estar incompleto.');
  let elapsed = NaN, moving = NaN, paused = 0;
  const splits = [];
  const tp = []; let bad = 0;
  for (const p of pts) { if (p.t == null) continue; if (tp.length && p.t < tp[tp.length - 1].t) { bad++; continue; } tp.push(p); }
  if (bad) warnings.push(bad + ' ponto(s) com horário fora de ordem ficaram fora do cálculo de tempo.');
  if (tp.length > 1 && tp[tp.length - 1].t > tp[0].t) {
    const n = tp.length - 1, pz = new Array(n).fill(false);
    elapsed = tp[n].t - tp[0].t;
    // Pausa: parado ou quase parado (menos de 0,8 m/s) por 10 s ou mais, ou um salto longo sem pontos (relógio pausado).
    const dts = []; for (let k = 0; k < n; k++) dts.push(tp[k + 1].t - tp[k].t);
    const gap = Math.max(15, 5 * dts.slice().sort((a, b) => a - b)[Math.floor(n / 2)]);
    let i = 0;
    while (i < n) {
      let j = i, sum = 0;
      while (j < n) { const dt = dts[j], dd = tp[j + 1].d - tp[j].d; if (dt > 0 && dd / dt < 0.8) { sum += dt; j++; } else break; }
      if (j > i) { if (sum >= 10) { for (let k = i; k < j; k++) pz[k] = true; paused += sum; } i = j; } else i++;
    }
    for (let k = 0; k < n; k++) if (!pz[k] && dts[k] > gap) { pz[k] = true; paused += dts[k]; }
    moving = elapsed - paused;
    // a distância percorrida durante as pausas não conta, como no relógio
    let cut = 0;
    for (let k = 0; k < n; k++) { const dd = tp[k + 1].d - tp[k].d; tp[k].d -= cut; if (pz[k]) cut += dd; }
    tp[n].d -= cut; distM = tp[n].d;
    let mt = 0, st = 0, nextKm = 1000, hs = 0, hn = 0;
    for (let k = 0; k < n; k++) {
      const a = tp[k], b = tp[k + 1], dt = pz[k] ? 0 : b.t - a.t;
      if (b.hr != null) { hs += b.hr; hn++; }
      while (b.d >= nextKm && b.d > a.d) {
        const at = mt + dt * (nextKm - a.d) / (b.d - a.d);
        splits.push({ km: 1, sec: at - st, hr: hn ? Math.round(hs / hn) : null });
        st = at; nextKm += 1000; hs = 0; hn = 0;
      }
      mt += dt;
    }
    const rem = (tp[n].d - (nextKm - 1000)) / 1000;
    if (rem >= 0.1 && splits.length) splits.push({ km: rem, sec: mt - st, hr: hn ? Math.round(hs / hn) : null, partial: true });
    found.push('Duração e ritmo');
    if (splits.length) found.push('Parciais por km (' + splits.filter(s => !s.partial).length + ' km completos)');
    if (paused > 0) found.push('Pausas (' + C.fmtDur(paused) + ' parado; tempo e distância das pausas ficam fora do treino)');
  } else {
    missing.push('Horários dos pontos: sem eles não há duração, ritmo nem parciais. Preencha a duração manualmente.');
  }
  const el = pts.filter(p => p.ele != null).map(p => p.ele);
  let gain = null;
  if (el.length > 1) {
    gain = 0; let ref = el[0];
    for (const e of el) { if (e > ref + 3) { gain += e - ref; ref = e; } else if (e < ref - 3) ref = e; }
    gain = Math.round(gain);
    found.push('Elevação (ganho aproximado de ' + gain + ' m; altitude de GPS é imprecisa)');
  } else missing.push('Elevação');
  const hr = pts.filter(p => p.hr > 0).map(p => p.hr);
  let hrAvg = null, hrMax = null;
  if (hr.length) { hrAvg = Math.round(mean(hr)); hrMax = Math.max.apply(null, hr); found.push('Frequência cardíaca'); }
  else missing.push('Frequência cardíaca');
  const cd = pts.filter(p => p.cad > 0).map(p => p.cad);
  let cadence = null;
  if (cd.length) {
    cadence = Math.round(mean(cd));
    if (cadence < 120) { cadence *= 2; warnings.push('A cadência do arquivo parece contar uma perna só; o valor foi dobrado para passos por minuto.'); }
    found.push('Cadência');
  } else missing.push('Cadência');
  const distKm = distM / 1000;
  return { distKm, durSec: isFinite(moving) ? moving : elapsed, elapsedSec: elapsed, movingSec: moving, pausedSec: paused, paceSec: C.paceOf(moving, distKm), hrAvg, hrMax, elevGain: gain, cadence, splits, found, missing, warnings };
};

/* ---------- importação: GPX, TCX, CSV ---------- */
function xml(text) {
  const doc = new DOMParser().parseFromString(text, 'application/xml');
  if (doc.getElementsByTagName('parsererror').length) throw new Error('O arquivo não é um XML válido. Ele pode estar corrompido ou ter sido exportado pela metade.');
  return doc;
}
const tag = (el, name) => el.getElementsByTagNameNS('*', name);
const txt = (el, name) => { const e = tag(el, name)[0]; return e ? e.textContent.trim() : null; };
const numOrNull = s => { const n = s == null ? NaN : parseFloat(s); return isFinite(n) ? n : null; };
const timeOrNull = s => { const n = s ? Date.parse(s) : NaN; return isFinite(n) ? n / 1000 : null; };
function startOf(pts) {
  const p = pts.find(x => x.t != null);
  if (!p) return { date: '', time: '' };
  const d = new Date(p.t * 1000);
  return { date: C.ymd(d), time: pad(d.getHours()) + ':' + pad(d.getMinutes()) };
}
C.parseGPX = function (text) {
  const doc = xml(text);
  if (!tag(doc, 'gpx').length) throw new Error('O arquivo tem extensão GPX, mas não contém dados no formato GPX.');
  let nodes = Array.from(tag(doc, 'trkpt')), route = false;
  if (!nodes.length) { nodes = Array.from(tag(doc, 'rtept')); route = true; }
  if (!nodes.length) throw new Error('O GPX não tem pontos de percurso (trilha vazia).');
  const pts = []; let skipped = 0;
  for (const n of nodes) {
    const lat = numOrNull(n.getAttribute('lat')), lon = numOrNull(n.getAttribute('lon'));
    if (lat == null || lon == null || Math.abs(lat) > 90 || Math.abs(lon) > 180) { skipped++; continue; }
    pts.push({ lat, lon, d: null, t: timeOrNull(txt(n, 'time')), ele: numOrNull(txt(n, 'ele')), hr: numOrNull(txt(n, 'hr')), cad: numOrNull(txt(n, 'cad')) });
  }
  const s = C.summarize(pts);
  s.warnings.push('O GPX não traz os totais calculados pelo relógio. Distância e tempo foram recalculados pelos pontos de GPS e podem diferir um pouco do que o relógio mostra. Para valores idênticos aos do relógio, exporte em TCX ou corrija os campos abaixo.');
  if (skipped) s.warnings.push(skipped + ' ponto(s) sem coordenadas válidas ficaram fora do cálculo.');
  if (route) s.warnings.push('O arquivo traz uma rota planejada, não a gravação de um treino.');
  return Object.assign(s, startOf(pts), { format: 'GPX' });
};
C.parseTCX = function (text) {
  const doc = xml(text);
  if (!tag(doc, 'TrainingCenterDatabase').length) throw new Error('O arquivo tem extensão TCX, mas não contém dados no formato TCX.');
  const nodes = Array.from(tag(doc, 'Trackpoint'));
  if (!nodes.length) throw new Error('O TCX não tem pontos de percurso.');
  const pts = nodes.map(n => {
    const hrEl = tag(n, 'HeartRateBpm')[0];
    return {
      t: timeOrNull(txt(n, 'Time')), d: numOrNull(txt(n, 'DistanceMeters')), ele: numOrNull(txt(n, 'AltitudeMeters')),
      lat: numOrNull(txt(n, 'LatitudeDegrees')), lon: numOrNull(txt(n, 'LongitudeDegrees')),
      hr: hrEl ? numOrNull(txt(hrEl, 'Value')) : null, cad: numOrNull(txt(n, 'RunCadence')) ?? numOrNull(txt(n, 'Cadence'))
    };
  });
  const s = C.summarize(pts);
  // totais gravados pelo relógio em cada volta: são os valores oficiais
  let lt = 0, ld = 0, okLap = true;
  const laps = Array.from(tag(doc, 'Lap'));
  laps.forEach(l => { const kids = Array.from(l.children), v = n => { const e = kids.find(c => c.localName === n); return e ? parseFloat(e.textContent) : NaN; }, a = v('TotalTimeSeconds'), b = v('DistanceMeters'); if (a > 0 && b > 0) { lt += a; ld += b; } else okLap = false; });
  if (laps.length && okLap && ld >= 50) {
    s.distKm = ld / 1000; s.durSec = s.movingSec = lt; s.pausedSec = isFinite(s.elapsedSec) ? Math.max(0, Math.round(s.elapsedSec - lt)) : 0; s.paceSec = lt / s.distKm; s.exact = true;
    s.found = s.found.filter(x => !/^(Distância|Duração|Pausas)/.test(x));
    s.found.unshift('Distância e tempo totais gravados pelo relógio (valores exatos do arquivo)');
    if (s.pausedSec > 0) s.found.push('Pausas (' + C.fmtDur(s.pausedSec) + ' com o relógio parado)');
  } else s.warnings.push('O TCX não traz os totais do relógio; distância e tempo foram recalculados pelos pontos.');
  const act = tag(doc, 'Activity')[0], sport = act && act.getAttribute('Sport');
  if (sport && !/run/i.test(sport)) s.warnings.push('O arquivo marca a atividade como "' + sport + '", não como corrida.');
  return Object.assign(s, startOf(pts), { format: 'TCX' });
};
C.csvRows = function (text, delim) {
  const rows = []; let row = [], cur = '', q = false;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (q) { if (ch === '"') { if (text[i + 1] === '"') { cur += '"'; i++; } else q = false; } else cur += ch; }
    else if (ch === '"') q = true;
    else if (ch === delim) { row.push(cur); cur = ''; }
    else if (ch === '\n') { row.push(cur); rows.push(row); row = []; cur = ''; }
    else if (ch !== '\r') cur += ch;
  }
  if (cur !== '' || row.length) { row.push(cur); rows.push(row); }
  return rows.filter(r => r.some(c => c.trim() !== ''));
};
C.parseCSV = function (text) {
  text = text.replace(/^﻿/, '');
  const first = text.split('\n')[0];
  const delim = [';', '\t', ','].map(d => [d, first.split(d).length]).sort((a, b) => b[1] - a[1])[0][0];
  const rows = C.csvRows(text, delim);
  if (rows.length < 2) throw new Error('O CSV precisa de uma linha de cabeçalho e pelo menos uma linha de dados.');
  const hs = rows[0].map(C.norm), data = rows.slice(1);
  const find = (...res) => hs.findIndex(h => res.some(r => r.test(h)));
  const col = {
    lat: find(/^lat/), lon: find(/^(lon|lng)/), dist: find(/dist/), ele: find(/^(ele|alt)/), hr: find(/^hr$|heart|^fc|frequencia|bpm/),
    cad: find(/cad/), date: find(/^(data|date|dia)\b/), dur: find(/durac|duration|^tempo|moving|elapsed/), time: find(/^time|timestamp|^hora/), rpe: find(/rpe|esforco/)
  };
  const warnings = [];
  const distUnit = () => {
    const h = hs[col.dist];
    if (/km/.test(h)) return 1000;
    if (/\(m\)|metro|meter|_m$/.test(h)) return 1;
    const mx = Math.max.apply(null, data.map(r => C.parseNum(r[col.dist])).filter(isFinite));
    const km = !(mx > 100);
    warnings.push('A coluna de distância não informa a unidade; considerei ' + (km ? 'quilômetros' : 'metros') + ' pelos valores.');
    return km ? 1000 : 1;
  };
  const pointMode = (col.lat >= 0 && col.lon >= 0) || (col.time >= 0 && col.dist >= 0 && col.date < 0 && data.length >= 10);
  if (pointMode) {
    const u = col.dist >= 0 ? distUnit() : 1; let skipped = 0;
    const pts = [];
    data.forEach(r => {
      const g2 = k => (col[k] >= 0 ? C.parseNum(r[col[k]]) : NaN);
      let t = null;
      if (col.time >= 0) {
        const raw = (r[col.time] || '').trim(), n = C.parseNum(raw);
        if (isFinite(n)) t = n > 1e11 ? n / 1000 : n;
        else if (isFinite(Date.parse(raw))) t = Date.parse(raw) / 1000;
        else if (isFinite(C.parseDur(raw)) && raw.includes(':')) t = C.parseDur(raw);
      }
      const p = { t, d: isFinite(g2('dist')) ? g2('dist') * u : null, lat: isFinite(g2('lat')) ? g2('lat') : null, lon: isFinite(g2('lon')) ? g2('lon') : null,
        ele: isFinite(g2('ele')) ? g2('ele') : null, hr: isFinite(g2('hr')) ? g2('hr') : null, cad: isFinite(g2('cad')) ? g2('cad') : null };
      if (p.d == null && p.lat == null) { skipped++; return; }
      pts.push(p);
    });
    const s = C.summarize(pts);
    if (skipped) s.warnings.push(skipped + ' linha(s) sem distância nem coordenadas ficaram fora do cálculo.');
    s.warnings.push(...warnings);
    const st = pts.find(p => p.t > 1e9) ? startOf(pts) : { date: '', time: '' };
    return { kind: 'single', summary: Object.assign(s, st, { format: 'CSV' }) };
  }
  if (col.date >= 0 && col.dist >= 0 && col.dur >= 0) {
    const u = distUnit(), acts = [], rejected = [];
    data.forEach((r, i) => {
      const line = i + 2, dt = C.parseDate(r[col.date]), dist = C.parseNum(r[col.dist]) * u / 1000, dur = C.parseDur(r[col.dur]);
      const a = { date: dt ? dt.ymd : '', time: dt ? dt.time : '', distKm: dist, durSec: dur, source: 'csv' };
      if (col.hr >= 0 && isFinite(C.parseNum(r[col.hr]))) a.hrAvg = C.parseNum(r[col.hr]);
      if (col.rpe >= 0 && isFinite(C.parseNum(r[col.rpe]))) a.rpe = C.parseNum(r[col.rpe]);
      const v = C.validate(a);
      if (!dt) v.errors.unshift('Data não reconhecida ("' + (r[col.date] || '') + '"). Use AAAA-MM-DD ou DD/MM/AAAA.');
      if (v.errors.length) rejected.push({ line, reason: v.errors[0] }); else acts.push(a);
    });
    if (data.some(r => !String(r[col.dur]).includes(':'))) warnings.push('Durações sem ":" foram lidas como minutos.');
    return { kind: 'multi', activities: acts, rejected, warnings };
  }
  throw new Error('Não reconheci as colunas do CSV. Encontrei: ' + rows[0].join(', ') + '. Para uma lista de treinos, use as colunas data, distancia e duracao. Para um treino ponto a ponto, use tempo e distancia (ou lat e lon).');
};
C.importMany = function (files, existing) {
  const acts = [], rejected = [], warnings = [];
  files.forEach(f => {
    try {
      const r = C.importFile(f.name, f.text);
      const list = r.kind === 'multi' ? r.activities : [r.summary];
      if (r.kind === 'multi') r.rejected.forEach(x => rejected.push({ label: f.name + ', linha ' + x.line, reason: x.reason }));
      list.forEach(x => {
        if (!x.date || !(x.durSec > 0)) return rejected.push({ label: f.name, reason: 'O arquivo não traz data ou duração. Importe-o sozinho para completar os dados.' });
        const a = r.kind === 'multi' ? x : { date: x.date, time: x.time, distKm: x.distKm, durSec: x.durSec, movingSec: x.movingSec, pausedSec: x.pausedSec, hrAvg: x.hrAvg, hrMax: x.hrMax, elevGain: x.elevGain, cadence: x.cadence, splits: x.splits, source: x.format.toLowerCase() };
        const dup = b => b.date === a.date && Math.abs(b.distKm - a.distKm) < 0.05 && Math.abs(b.durSec - a.durSec) < 30;
        if ((existing || []).some(dup) || acts.some(dup)) return rejected.push({ label: f.name, dup: true, reason: 'treino de ' + C.fmtDM(a.date) + ', ' + C.fmtKm(a.distKm) + ' km' });
        acts.push(a);
      });
    } catch (e) { rejected.push({ label: f.name, reason: e.message }); }
  });
  acts.sort((a, b) => a.date.localeCompare(b.date));
  return { kind: 'multi', activities: acts, rejected, warnings };
};
C.importFile = function (name, text) {
  const ext = (name.split('.').pop() || '').toLowerCase();
  if (ext === 'fit') throw new Error('Arquivos FIT ainda não são lidos nesta versão. No aplicativo do relógio, exporte o treino em GPX ou TCX.');
  if (!text || !text.trim()) throw new Error('O arquivo está vazio.');
  const head = text.slice(0, 2000);
  if (ext === 'gpx' || /<gpx[\s>]/i.test(head)) return { kind: 'single', summary: C.parseGPX(text) };
  if (ext === 'tcx' || /TrainingCenterDatabase/.test(head)) return { kind: 'single', summary: C.parseTCX(text) };
  if (ext === 'csv' || ext === 'txt') return C.parseCSV(text);
  throw new Error('Formato não suportado (.' + ext + '). Envie um arquivo GPX, TCX ou CSV.');
};

const SESS_KEYS = ['kind', 'title', 'goal', 'warm', 'main', 'cool', 'rpe', 'pace', 'estMin'];
/* ---------- faixas de ritmo (estimativas) ---------- */
// r = ritmo de prova de 5 km (s/km); h = ritmo habitual de treino (s/km)
const zr = (r, basis) => ({ basis, easy: [r * 1.2, r * 1.33], tempo: [r * 1.05, r * 1.1], interval: [r * 0.97, r * 1.02], rep: [r * 0.9, r * 0.96] });
const zh = (h, basis) => ({ basis, easy: [h * 1.08, h * 1.2], tempo: [h * 0.96, h], interval: [h * 0.9, h * 0.94], rep: [h * 0.84, h * 0.9] });
C.zones = function (p) {
  if (!p) return null;
  const best = C.parseDur(p.best5k), typ = C.parsePace(p.typPace);
  if (p.calib && p.calib.r > 0) return zr(p.calib.r, 'nos seus treinos registrados');
  if (p.calib && p.calib.h > 0) return zh(p.calib.h, 'nos seus treinos registrados');
  if (best > 600 && String(p.best5k).includes(':')) return zr(best / 5, 'no seu melhor 5 km informado');
  if (typ > 0) return zh(typ, 'no seu ritmo habitual informado');
  return null;
};
const rng = z => C.fmtPace(z[0]) + ' a ' + C.fmtPace(z[1]) + ' min/km';
C.fmtZone = rng;

/* ---------- calibração dos ritmos pelos treinos registrados ---------- */
C.riegel5 = (sec, km) => sec * Math.pow(5 / km, 1.06);
C.calibrate = function (acts, today) {
  const mv = a => a.movingSec || a.durSec, pc = a => mv(a) / a.distKm;
  const runs = C.inPeriod(acts, today, 84).filter(a => a.distKm >= 3 && a.distKm <= 25 && mv(a) > 0);
  if (runs.length < 3) return { ok: false, n: runs.length, text: 'Preciso de pelo menos 3 treinos de 3 km ou mais nas últimas 12 semanas. Há ' + runs.length + ' registrado(s).' };
  const ps = runs.map(pc).sort((x, y) => x - y), med = ps[Math.floor(ps.length / 2)];
  const pred = l => l.map(a => ({ a, p: C.riegel5(mv(a), a.distKm) / 5 })).sort((x, y) => x.p - y.p)[0];
  const desc = x => C.fmtDM(x.a.date) + ', ' + C.fmtKm(x.a.distKm) + ' km a ' + C.fmtPace(pc(x.a)) + ' min/km';
  const hard = pred(runs.filter(a => a.type === 'prova' || a.rpe >= 8)), fast = pred(runs);
  let calib, text;
  if (hard) { calib = { r: hard.p }; text = 'Usei seu treino mais forte marcado como prova ou esforço 8 ou mais (' + desc(hard) + '), convertido para um ritmo de 5 km de ' + C.fmtPace(hard.p) + ' min/km.'; }
  else if (fast.p <= med * 0.94) { calib = { r: fast.p }; text = 'Usei seu treino mais rápido (' + desc(fast) + '), convertido para um ritmo de 5 km de ' + C.fmtPace(fast.p) + ' min/km. Como não sei o esforço daquele dia, é uma estimativa conservadora: seu ritmo real de prova pode ser mais rápido.'; }
  else { calib = { h: med }; text = 'Seus treinos variam pouco de ritmo, então usei o ritmo mediano (' + C.fmtPace(med) + ' min/km) como ritmo habitual. Não há um treino claramente forte para estimar seu ritmo de prova.'; }
  const z = calib.r ? zr(calib.r, '') : zh(calib.h, '');
  return { ok: true, n: runs.length, med, fastest: ps[0], slowest: ps[ps.length - 1], calib, zones: z, text };
};
C.applyZones = function (plan, p) { C.refreshPlan(plan, p); };
// Recalcula o conteúdo das sessões pendentes (ritmos, distâncias, limites) sem mexer em datas, status ou sessões já feitas.
C.refreshPlan = function (plan, p) {
  if (!plan) return;
  const nw = C.buildPlan(p, plan.createdAt || plan.start, { base: plan.base, returning: plan.returning }), all = C.allSessions(nw);
  C.allSessions(plan).forEach(s => {
    const o = all.find(x => x.id === s.id);
    if (!o || s.status !== 'pendente') return;
    if (s.lightened) { s.orig = {}; SESS_KEYS.forEach(k => { s.orig[k] = o[k]; }); C.lighten(s, p); }
    else SESS_KEYS.forEach(k => { s[k] = o[k]; });
  });
  plan.notes = nw.notes; plan.strength = nw.strength; plan.conservative = nw.conservative; plan.hidden = [];
};

/* ---------- plano de 4 semanas ---------- */
C.isConservative = p => p.pain === 'sim' || p.health === 'sim' || p.experience === '<3m';
C.buildPlan = function (p, today, opts) {
  opts = opts || {};
  const z = C.zones(p), cons = C.isConservative(p) || !!opts.returning;
  let days = (p.days || []).map(Number).sort((a, b) => a - b);
  if (!days.length) days = [1, 3, 5];
  const typDist = C.parseNum(p.typDist), typPace = C.parsePace(p.typPace);
  const base = opts.base ? opts.base : typDist > 0 && typPace > 0 ? round5(clamp(typDist * typPace / 60, 20, 75)) : 30;
  const wk = days.filter(d => d >= 5), longDay = days.length > 1 ? (wk.length ? wk[wk.length - 1] : days[days.length - 1]) : -1;
  const rest = days.filter(d => d !== longDay);
  const circ = d => { const x = Math.abs(d - longDay); return Math.min(x, 7 - x); };
  const qDay = rest.slice().sort((a, b) => circ(b) - circ(a) || a - b)[0];
  const easyDays = rest.filter(d => d !== qDay), strideDay = days.length >= 5 ? easyDays[easyDays.length - 1] : -1;
  const longF = p.goal === '10k' ? [1.2, 1.35, 1.5, 1.2] : [1.15, 1.25, 1.35, 1.1];
  // limite de duração total em dias de semana (aquecimento e desaquecimento incluídos)
  const capN = C.parseNum(p.maxWeekday), cap = capN >= 25 ? capN : Infinity;
  const byDist = !!z && p.prescription !== 'tempo';
  const eMid = z ? (z.easy[0] + z.easy[1]) / 2 : 0, mid = x => (x[0] + x[1]) / 2;
  const between = x => 'entre ' + C.fmtPace(x[0]) + ' e ' + C.fmtPace(x[1]) + ' min/km';
  const eTxt = z ? ', ' + between(z.easy) : '';
  const kmTxt = km => String(km).replace('.', ',') + ' km';
  const each = (x, m) => 'cada ' + m + ' m em ' + C.fmtDur(x[0] * m / 1000) + ' a ' + C.fmtDur(x[1] * m / 1000);
  const fitKm = (min, over, lim) => { let km = Math.max(1, Math.round(min * 60 / eMid * 2) / 2); while (km > 1 && over + km * eMid / 60 > lim) km -= 0.5; return km; };
  const easyPace = z ? rng(z.easy) : null;
  const talk = 'Ritmo em que você consegue falar frases completas sem ofegar.';
  const mk = (kind, title, goal, warm, main, cool, rpe, pace, estMin) => ({ kind, title, goal, warm, main, cool, rpe, pace, estMin: Math.round(estMin) });
  const easy = (min, strides, lim) => {
    const over = 8 + (strides ? 5 : 0);
    let main, est;
    if (byDist) { const km = fitKm(min, over, lim); main = kmTxt(km) + ' em ritmo leve' + eTxt + '. '; est = over + km * eMid / 60; }
    else { const m = Math.max(15, Math.floor(Math.min(min, lim - over) / 5) * 5); main = m + ' min em ritmo leve' + eTxt + '. '; est = over + m; }
    return mk('leve', strides ? 'Corrida leve com acelerações' : 'Corrida leve', 'Construir base aeróbica e recuperar. É o treino que sustenta a evolução.',
      '5 min de caminhada rápida ou trote bem solto.',
      main + talk + (strides ? ' No final, 4 a 6 acelerações de ' + (byDist ? '100 m' : '20 s') + ' (rápidas e soltas, sem sprint), voltando caminhando.' : ''),
      '3 min caminhando.', '3 a 4 de 10', easyPace, est);
  };
  const long = (min, lim) => {
    let main, est;
    if (byDist) { const km = fitKm(min, 10, lim); main = kmTxt(km) + ' contínuos em ritmo leve' + eTxt + '. '; est = 10 + km * eMid / 60; }
    else { const m = Math.max(20, Math.floor(Math.min(min, lim - 10) / 5) * 5); main = m + ' min contínuos em ritmo leve' + eTxt + '. '; est = 10 + m; }
    return mk('longo', 'Corrida longa', 'Aumentar a resistência. Deve terminar com a sensação de que dava para continuar.', '5 min de trote bem solto.',
      main + 'Se precisar, caminhe 1 min a cada 10 min; isso não invalida o treino.', '5 min caminhando.', '4 a 5 de 10', easyPace, est);
  };
  const quality = (w, lim) => {
    if (cons) return easy(base, w >= 2 && p.pain !== 'sim', lim);
    if (w === 3) return easy(Math.max(20, base - 5), true, lim);
    const cdMin = isFinite(lim) ? 5 : 10, budget = Math.min(30, lim - 11 - cdMin), tot = m => 11 + m + cdMin;
    const wu = '10 min de trote leve' + eTxt + ', e 3 acelerações curtas de 15 s.', cd = cdMin + ' min de trote leve ou caminhada.';
    const short = (max, title) => {
      if (byDist) { const t = mid(z.rep) * 0.2, n = clamp(Math.floor(budget * 60 / (t + 60)), 4, max);
        return mk('qualidade', title || 'Tiros de 200 m', 'Reapresentar ritmos rápidos ao corpo e ganhar economia de corrida, sem desgaste alto.', wu,
          n + ' × 200 m, ' + between(z.rep) + ' (' + each(z.rep, 200) + '), com 1 min de caminhada ou trote bem leve entre os tiros. Forte e controlado: termine cada um sabendo que faria mais um.', cd, '7 a 8 de 10 nos tiros', rng(z.rep), tot(n * (t + 60) / 60)); }
      const n = clamp(Math.floor(budget / 3), 4, max);
      return mk('qualidade', title || 'Fartlek leve', 'Reapresentar ritmos mais rápidos ao corpo sem desgaste alto.', wu,
        n + ' × (1 min forte + 2 min trote bem leve). O forte é controlado: você termina cada repetição sabendo que faria mais uma.', cd, '7 de 10 nos trechos fortes', z ? rng(z.interval) : null, tot(n * 3));
    };
    if (w === 0) return short(byDist ? 8 : 6);
    if (w === 1) {
      if (p.goal === 'regularidade') return short(10, byDist ? 'Tiros de 200 m' : 'Fartlek');
      const goal = 'Elevar a capacidade aeróbica, que é o que destrava o ritmo de 5 km.';
      if (byDist) { const t = mid(z.interval) * 0.4, n = clamp(Math.floor(budget * 60 / (t + 90)), 4, 6);
        return mk('qualidade', 'Intervalado de 400 m', goal, wu, n + ' × 400 m, ' + between(z.interval) + ' (' + each(z.interval, 400) + '), com 90 s de caminhada ou trote bem leve entre eles. Mantenha o mesmo ritmo do primeiro ao último.', cd, '7 a 8 de 10 nos tiros', rng(z.interval), tot(n * (t + 90) / 60)); }
      const n = clamp(Math.floor(budget / 5), 3, 5);
      return mk('qualidade', 'Intervalado', goal, wu, n + ' × (3 min forte + 2 min trote bem leve). Mantenha o mesmo ritmo da primeira à última repetição.', cd, '7 a 8 de 10 nos trechos fortes', z ? rng(z.interval) : null, tot(n * 5));
    }
    const goal = 'Sustentar um ritmo firme por mais tempo. Esforço "confortavelmente difícil".';
    if (byDist) { const tm = mid(z.tempo), bk = clamp(Math.floor((budget * 60 - 180) / 2 / tm * 2) / 2, 1, 2);
      return mk('qualidade', 'Ritmo de limiar', goal, wu, '2 × ' + kmTxt(bk) + ' em ritmo firme, ' + between(z.tempo) + ', com 3 min de trote bem leve entre os blocos. Dá para falar frases curtas, não conversar.', cd, '6 a 7 de 10 nos blocos', rng(z.tempo), tot((2 * bk * tm + 180) / 60)); }
    const b = Math.min(base < 30 ? 8 : 10, Math.floor((budget - 3) / 2));
    return mk('qualidade', 'Ritmo de limiar', goal, wu, '2 × ' + b + ' min em ritmo firme, com 3 min de trote leve entre os blocos. Dá para falar frases curtas, não conversar.', cd, '6 a 7 de 10 nos blocos', z ? rng(z.tempo) : null, tot(2 * b + 3));
  };
  const dow = C.weekdayIdx(today), start = dow >= 4 ? C.addDays(C.mondayOf(today), 7) : C.mondayOf(today);
  const weeks = []; let id = 1;
  const focus = ['Retomar a variação de ritmos', 'Estímulo de intensidade', 'Ritmo sustentado e longa maior', 'Assimilação: semana mais leve para absorver o treino'];
  for (let w = 0; w < 4; w++) {
    const ws = C.addDays(start, w * 7), sessions = [];
    for (const d of days) {
      const lim = d <= 4 ? cap : Infinity;
      let s;
      if (days.length === 1) s = w % 2 ? quality(w, lim) : long(base * longF[w], lim);
      else if (d === longDay) s = long(base * longF[w], lim);
      else if (d === qDay) s = quality(w, lim);
      else s = easy(w === 3 ? Math.max(20, base - 5) : base, d === strideDay && !cons, lim);
      if (opts.returning && w === 0) s = easy(Math.max(20, base - 5), false, lim);
      s.id = 's' + (id++); s.date = C.addDays(ws, d); s.status = 'pendente'; s.activityId = null;
      if (s.date >= today) sessions.push(s);
    }
    weeks.push({ n: w + 1, start: ws, focus: opts.returning && w === 0 ? 'Retorno: só corridas leves' : (cons ? 'Consistência em ritmo leve' : focus[w]), sessions });
  }
  const notes = [];
  if (cons) notes.push(p.pain === 'sim' ? 'Você relatou dor ou lesão atual, então o plano tem apenas corridas leves. Antes de voltar a treinos fortes, vale uma avaliação com profissional de saúde.'
    : p.health === 'sim' ? 'Você informou uma condição de saúde. O plano ficou conservador; converse com seu médico antes de incluir treinos intensos.'
    : opts.returning ? 'Plano de retorno depois de uma pausa: 4 semanas só com corridas leves, com acelerações curtas a partir da terceira semana. Os treinos de intensidade voltam no bloco seguinte.'
    : 'Como você corre há pouco tempo, o plano prioriza consistência em ritmo leve.');
  if (z) notes.push('Os ritmos são estimativas com base ' + z.basis + '. Calor, subidas, vento, sono e cansaço mudam o esforço: na dúvida, siga a sensação, não o relógio.');
  else notes.push('Sem um ritmo de referência, o plano usa só o esforço percebido (1 a 10).');
  if (isFinite(cap)) notes.push('Treinos de segunda a sexta limitados a ' + cap + ' min no total, com aquecimento e desaquecimento incluídos.');
  const st = clamp(Math.round(Number(p.strength) || 0), 0, 7);
  return { createdAt: today, start, base, returning: !!opts.returning, weeks, notes, conservative: cons, paused: false, pausedAt: null,
    strength: C.strengthText(st) };
};
C.strengthText = n => {
  n = clamp(Math.round(Number(n) || 0), 0, 7);
  if (!n) return null;
  return 'Fortalecimento ' + n + '× por semana: agachamento, avanço, elevação de panturrilha, ponte de glúteo e prancha.' +
    (n >= 4 ? ' Com ' + n + ' sessões, alterne os grupos musculares e deixe as mais pesadas longe dos treinos de intensidade e da corrida longa.' : ' Prefira dias sem treino forte.');
};
// Prova marcada pela pessoa: o treino do dia sai do plano e os treinos fortes perto dela viram leves.
C.applyRace = function (plan, race, p) {
  let changed = 0;
  C.allSessions(plan).forEach(s => {
    if (s.status !== 'pendente') return;
    const d = C.daysBetween(s.date, race.date);
    if (d === 0) { s.status = 'prova'; s.byRace = race.id; changed++; return; }
    if (s.kind !== 'leve' && d >= -2 && d <= 2 && !s.lightened) {
      C.lighten(s, p); s.byRace = race.id; changed++;
      if (d > 0) Object.assign(s, { title: 'Corrida leve antes da prova', goal: 'Chegar descansada à prova: treino curto e solto, sem forçar.' });
      else Object.assign(s, { title: 'Corrida leve de recuperação', goal: 'Recuperar da prova. O treino forte volta depois de 2 ou 3 dias leves.' });
    }
  });
  return changed;
};
C.unapplyRace = function (plan, raceId, p) {
  C.allSessions(plan).forEach(s => {
    if (s.byRace !== raceId) return;
    if (s.status === 'prova') s.status = 'pendente';
    else if (s.lightened && s.status === 'pendente') C.restore(s, plan, p);
    delete s.byRace;
  });
};
C.allSessions = plan => (plan ? plan.weeks.flatMap(w => w.sessions) : []);
C.nextSession = (plan, today) => C.allSessions(plan).filter(s => s.status === 'pendente' && s.date >= today).sort((a, b) => a.date.localeCompare(b.date))[0] || null;
// Desfaz a troca pela versão leve. Sessões trocadas antes de o original ser guardado são recalculadas do mesmo plano.
C.restore = function (s, plan, p) {
  let o = s.orig;
  if (!o) {
    const all = C.allSessions(C.buildPlan(p, plan.createdAt || plan.start, { base: plan.base })), m = /no lugar de "(.+)"\)$/.exec(s.title || ''), wk = C.mondayOf(s.date);
    o = all.find(x => x.id === s.id && x.kind !== 'leve') || (m && (all.find(x => x.title === m[1] && C.mondayOf(x.date) === wk) || all.find(x => x.title === m[1])));
  }
  if (!o || o.lightened) return false;
  SESS_KEYS.forEach(k => { s[k] = o[k]; });
  delete s.orig; s.lightened = false;
  return true;
};
C.lighten = function (s, p) {
  const z = C.zones(p);
  if (!s.orig) { s.orig = {}; SESS_KEYS.forEach(k => { s.orig[k] = s[k]; }); }
  Object.assign(s, { kind: 'leve', title: 'Corrida leve (no lugar de "' + s.title + '")', goal: 'Manter a rotina sem somar desgaste. Trocar um treino forte por um leve quando o corpo pede é uma decisão de treino, não uma falha.',
    warm: '5 min de caminhada rápida.', main: (z && p.prescription !== 'tempo' ? String(Math.max(1, Math.round(25 * 60 / ((z.easy[0] + z.easy[1]) / 2) * 2) / 2)).replace('.', ',') + ' km bem leves, entre ' + C.fmtPace(z.easy[0]) + ' e ' + C.fmtPace(z.easy[1]) + ' min/km' : '25 a 30 min bem leves') + '. Se o cansaço ou a dor continuarem, pare e descanse.', cool: '3 min caminhando.',
    rpe: '3 a 4 de 10', pace: z ? rng(z.easy) : null, estMin: 35, lightened: true });
  return s;
};

/* ---------- análise de um treino ---------- */
const TYPE_LABEL = { leve: 'corrida leve', longo: 'corrida longa', qualidade: 'treino de intensidade', prova: 'prova ou teste', outro: 'corrida' };
C.TYPE_LABEL = TYPE_LABEL;
C.comparable = (a, all) => all.filter(b => b.id !== a.id && b.type === a.type && b.distKm >= a.distKm * 0.8 && b.distKm <= a.distKm * 1.2
  && Math.abs(C.daysBetween(b.date, a.date)) <= 56 && b.date <= a.date);
C.analyze = function (a, ctx) {
  const p = ctx.profile || {}, z = C.zones(p), s = ctx.session, all = ctx.activities || [];
  const pace = C.paceOf(a.movingSec || a.durSec, a.distKm), kind = s ? s.kind : a.type;
  const r = { alert: null, good: [], attention: [], plan: [], splits: [], next: [], questions: [], limits: [] };
  r.summary = [['Distância', C.fmtKm(a.distKm) + ' km'], ['Duração', C.fmtDur(a.durSec)], ['Ritmo médio', C.fmtPace(pace) + ' min/km'], ['Velocidade', C.fmt1(C.kmh(a.movingSec || a.durSec, a.distKm)) + ' km/h']];
  if (a.hrAvg) r.summary.push(['FC média', a.hrAvg + ' bpm']);
  if (a.hrMax) r.summary.push(['FC máxima', a.hrMax + ' bpm']);
  if (a.elevGain != null) r.summary.push(['Subida acumulada', a.elevGain + ' m']);
  if (a.cadence) r.summary.push(['Cadência', a.cadence + ' ppm']);
  if (a.rpe) r.summary.push(['Esforço percebido', a.rpe + ' de 10']);
  if (a.pausedSec > 0) r.summary.push(['Tempo parado', C.fmtDur(a.pausedSec)]);
  // sinais de alerta e dor
  if (a.flags && a.flags.length) r.alert = { level: 'crit', text: 'Você marcou ' + a.flags.join(', ') + ' durante ou depois do treino. Não treine até ser avaliado por um médico. Se o sintoma estiver presente agora ou for intenso, procure atendimento de emergência (SAMU 192).' };
  const pn = a.pain;
  if (pn && pn.has) {
    const where = pn.where ? ' (' + pn.where + ')' : '';
    if (pn.intensity >= 7 || pn.gait) {
      r.attention.push('Dor' + where + (pn.gait ? ' que mudou sua passada' : ' de intensidade ' + pn.intensity + ' de 10') + '. Não corra com essa dor. Pause os treinos e procure avaliação de um profissional de saúde; não tenho como dizer o que é.');
      r.next.push('Suspenda a corrida até a dor ser avaliada. Marque os próximos treinos como pulados, sem tentar compensar depois.');
      if (!r.alert) r.alert = { level: 'warn', text: 'Dor forte ou que altera a passada é motivo para interromper os treinos e buscar avaliação.' };
    } else if (pn.worse || pn.persist) {
      r.attention.push('Dor' + where + ' que ' + (pn.worse ? 'piora ao correr' : 'continua depois do treino') + '. Troque os próximos 2 ou 3 dias por descanso ou caminhada. Se ela persistir por vários dias ou voltar na próxima corrida, procure avaliação profissional.');
      r.next.push('Só volte a correr sem dor, e comece por um treino leve e curto.');
    } else {
      r.attention.push('Desconforto leve' + where + (pn.isNew ? ', que apareceu agora' : '') + '. Observe nas próximas 24 a 48 h. Se aparecer de novo no próximo treino, pare a corrida e descanse.');
    }
    const rep = all.filter(b => b.id !== a.id && b.pain && b.pain.has && pn.where && C.norm(b.pain.where) === C.norm(pn.where) && Math.abs(C.daysBetween(b.date, a.date)) <= 28).length;
    if (rep) r.attention.push('É o ' + (rep + 1) + 'º relato de dor no mesmo local em 4 semanas. Dor que se repete merece avaliação de um profissional de saúde.');
  } else if (pn && pn.has === false) r.good.push('Treino sem dor.');
  // comparação com o planejado
  const race = ctx.race;
  if (race) {
    r.plan.push('Prova: ' + race.name + ', ' + C.fmtKm(race.distKm) + ' km. Este treino não conta como sessão do plano.');
    const goal = C.parseDur(race.goal);
    if (goal > 0) {
      const gp = goal / race.distKm, diff = Math.round(pace - gp);
      if (diff <= 0) r.good.push('Meta cumprida: ritmo de ' + C.fmtPace(pace) + ' min/km, ' + (diff < 0 ? Math.abs(diff) + ' s/km mais rápido que' : 'igual a') + ' o ritmo da meta (' + C.fmtPace(gp) + ').');
      else r.plan.push('Ritmo ' + diff + ' s/km mais lento que o da meta (' + C.fmtPace(gp) + ' min/km). Calor, percurso e largada lotada pesam muito em prova; olhe as parciais antes de concluir algo.');
    }
    r.next.push('Depois da prova, faça 2 ou 3 dias leves ou de descanso antes do próximo treino forte.');
  } else if (!s && a.extra) r.plan.push('Treino extra, fora do plano: não substituiu nenhuma sessão, e o plano segue como estava.');
  if (s) {
    r.plan.push('Sessão prevista: ' + s.title + ' (esforço ' + s.rpe + (s.pace ? ', ritmo estimado ' + s.pace : '') + ').');
    const dm = a.durSec / 60;
    if (dm < s.estMin * 0.75) r.plan.push('Durou ' + Math.round(dm) + ' min, menos que os cerca de ' + s.estMin + ' min previstos. Treino curto também conta; não precisa repor.');
    else if (dm > s.estMin * 1.3) r.attention.push('O treino durou ' + Math.round(dm) + ' min, bem mais que os ' + s.estMin + ' min previstos. Volume extra sem planejamento é onde costuma começar a sobrecarga.');
    else r.plan.push('Duração dentro do previsto.');
    if (a.done === 'parcial') r.plan.push('Você fez parte do treino. Anote o que atrapalhou; isso ajuda a ajustar as próximas semanas.');
    if (a.done === 'nao') r.plan.push('Você não conseguiu seguir o planejado. Se isso se repetir, o plano está forte demais e deve ser regerado mais leve em Perfil.');
  }
  if (kind === 'leve' || kind === 'longo') {
    const fast = z && pace < z.easy[0] - 5;
    if (fast) r.attention.push('Ritmo de ' + C.fmtPace(pace) + ' min/km, mais rápido que a faixa leve estimada (' + rng(z.easy) + '). Correr o leve rápido demais é a causa mais comum de estagnação: você cansa sem ganhar o estímulo certo.');
    if (a.rpe >= 6) r.attention.push('Esforço ' + a.rpe + ' de 10 em um treino que deveria ficar em 3 a 5. ' + (fast ? 'Segure o ritmo na próxima.' : 'O ritmo não estava alto, então o cansaço pode vir de calor, sono, estresse ou carga acumulada.'));
    if (!fast && a.rpe && a.rpe <= 5) r.good.push('Esforço controlado (' + a.rpe + ' de 10), como um treino leve deve ser.');
    if (fast || a.rpe >= 6) r.next.push('No próximo leve, use o teste da fala: se não conseguir dizer uma frase inteira, reduza o ritmo, mesmo que pareça lento.');
  } else if (kind === 'qualidade') {
    if (a.rpe >= 9) { r.attention.push('Esforço ' + a.rpe + ' de 10. Treino de intensidade rende mais em 7 a 8; chegar ao limite aumenta o desgaste sem aumentar o ganho.'); r.next.push('Na próxima sessão forte, comece as primeiras repetições mais contido.'); }
    else if (a.rpe && a.rpe <= 5) r.plan.push('Esforço ' + a.rpe + ' de 10 em um treino forte: sobrou. Na próxima, pode buscar o lado mais rápido da faixa.');
    else if (a.rpe) r.good.push('Esforço ' + a.rpe + ' de 10, na medida para um treino de intensidade.');
  } else if (kind === 'prova' && a.rpe && a.rpe <= 6) r.plan.push('Esforço ' + a.rpe + ' de 10 para uma prova ou teste: há margem para um ritmo mais forte.');
  // parciais
  const full = (a.splits || []).filter(x => !x.partial && x.sec > 0);
  if (full.length >= 3 && kind !== 'qualidade') {
    const half = Math.floor(full.length / 2), f = mean(full.slice(0, half).map(x => x.sec)), l = mean(full.slice(full.length - half).map(x => x.sec)), avg = mean(full.map(x => x.sec));
    const diff = (l - f) / f, fastest = Math.min(...full.map(x => x.sec)), slowest = Math.max(...full.map(x => x.sec));
    r.splits.push('Parcial mais rápida ' + C.fmtPace(fastest) + ' e mais lenta ' + C.fmtPace(slowest) + ' (diferença de ' + Math.round(slowest - fastest) + ' s).');
    if (diff > 0.03) {
      const quick = full[0].sec < avg * 0.96;
      r.attention.push('A segunda metade foi ' + Math.round(l - f) + ' s/km mais lenta que a primeira' + (quick ? ', e o primeiro km foi o mais forte: sinal de largada rápida demais.' : '.'));
      r.next.push('Largue de 5 a 10 s/km mais devagar do que a vontade pede e tente fechar o último km igual ou mais rápido.');
    } else if (diff < -0.02) r.good.push('Segunda metade ' + Math.round(f - l) + ' s/km mais rápida que a primeira (parcial negativa): bom controle de ritmo.');
    else r.good.push('Ritmo regular do início ao fim (metades com diferença de ' + Math.abs(Math.round(l - f)) + ' s/km).');
    if (a.elevGain > 15 * a.distKm) r.splits.push('O percurso teve subidas (' + a.elevGain + ' m), então parte da variação das parciais vem do relevo.');
  } else if (full.length >= 3) r.splits.push('Em treinos com trechos fortes e fracos, as parciais por km variam por natureza e não indicam irregularidade.');
  else r.limits.push('Sem parciais por km, não dá para avaliar como você distribuiu o ritmo.');
  const hs = full.filter(x => x.hr);
  if (hs.length >= 4 && hs.length === full.length && kind !== 'qualidade') {
    const h2 = Math.floor(full.length / 2), hf = mean(full.slice(0, h2).map(x => x.hr)), hl = mean(full.slice(full.length - h2).map(x => x.hr));
    const pf = mean(full.slice(0, h2).map(x => x.sec)), pl = mean(full.slice(full.length - h2).map(x => x.sec));
    if (hl - hf >= 8 && pl >= pf * 0.98) r.attention.push('A frequência cardíaca subiu ' + Math.round(hl - hf) + ' bpm da primeira para a segunda metade sem o ritmo aumentar. Isso costuma indicar calor, pouca hidratação ou um ritmo acima do que seria leve para você hoje.');
    else if (Math.abs(hl - hf) < 5) r.good.push('Frequência cardíaca estável ao longo do treino (variação de ' + Math.abs(Math.round(hl - hf)) + ' bpm entre as metades).');
  }
  if (a.pausedSec > a.durSec * 0.1) r.splits.push('Você ficou parado ' + C.fmtDur(a.pausedSec) + ' (' + Math.round(a.pausedSec / a.durSec * 100) + '% do tempo). Pausas longas facilitam o ritmo; treinos contínuos são mais comparáveis.');
  // frequência cardíaca
  const hm = Number(p.hrMax);
  if (a.hrAvg && hm) {
    const pct = Math.round(a.hrAvg / hm * 100);
    r.summary.push(['FC média / FC máx. informada', pct + '%']);
    if ((kind === 'leve' || kind === 'longo') && pct > 80) r.attention.push('FC média em ' + pct + '% da máxima que você informou, alta para um treino leve (referência usual: até cerca de 75 a 80%).');
  } else if (a.hrAvg) r.limits.push('Você não informou sua frequência cardíaca máxima, então não interpreto zonas de FC.');
  else r.limits.push('Sem dados de frequência cardíaca.');
  if (!a.rpe) r.limits.push('Sem esforço percebido, a leitura do treino fica restrita aos números.');
  // contexto
  if (a.conditions && a.conditions.length) r.plan.push('Condições do dia: ' + a.conditions.join(', ') + '. Elas explicam parte do ritmo; evite comparar este treino com outros feitos em condições melhores.');
  if (a.sleep === 'ruim' || a.disp === 'baixa') r.next.push('Sono ou disposição ruins: antes do próximo treino forte, faça um dia leve ou de descanso.');
  // sessões parecidas (descrição, não veredito)
  const cmp = C.comparable(a, all);
  if (cmp.length >= 3) {
    const pm = mean(cmp.map(b => C.paceOf(b.movingSec || b.durSec, b.distKm))), rp = cmp.filter(b => b.rpe).map(b => b.rpe);
    r.plan.push('Nas ' + cmp.length + ' sessões parecidas das últimas 8 semanas, seu ritmo médio foi ' + C.fmtPace(pm) + ' min/km' + (rp.length ? ' com esforço médio ' + C.fmt1(mean(rp)) : '') + '. Hoje: ' + C.fmtPace(pace) + (a.rpe ? ' com esforço ' + a.rpe : '') + '.');
  } else r.limits.push('Ainda há poucos treinos parecidos registrados para comparar. Um treino isolado não mostra evolução nem queda.');
  if (a.source === 'manual') r.limits.push('Registro manual: a análise depende da precisão dos valores digitados.');
  if (!a.rpe) r.questions.push('Que nota de 1 a 10 você daria para o esforço?');
  if (!a.pain) r.questions.push('Sentiu alguma dor durante ou depois?');
  if (!r.next.length) r.next.push(kind === 'qualidade' ? 'Faça o próximo treino em ritmo leve para absorver este.' : 'Mantenha a sequência do plano. Regularidade pesa mais que qualquer treino isolado.');
  r.next = r.next.slice(0, 2);
  return r;
};

/* ---------- orientação para o próximo treino ---------- */
C.nextAdvice = function (a, r, st, today) {
  const n = C.nextSession(st.plan, a.date > today ? a.date : today), o = { session: n, lines: [], light: false, skip: false };
  const pn = a.pain || {}, severe = (a.flags && a.flags.length) || (pn.has && (pn.intensity >= 7 || pn.gait));
  const easyKind = a.type === 'leve' || a.type === 'longo';
  const tired = a.sleep === 'ruim' || a.disp === 'baixa' || a.rpe >= 9 || (easyKind && a.rpe >= 7);
  if (!n) { o.lines.push('Não há próxima sessão no plano. Gere um novo bloco em Plano para continuar evoluindo.'); return o; }
  const gap = C.daysBetween(a.date, n.date), hardNext = n.kind !== 'leve';
  if (severe) { o.skip = true; o.lines.push('Não faça o treino de ' + C.fmtDate(n.date) + ' (' + n.title + '). Só retome depois de uma avaliação e sem dor.'); return o; }
  if (pn.has && (pn.worse || pn.persist)) { o.light = hardNext && !n.lightened; o.lines.push('Descanse 2 ou 3 dias. ' + (hardNext ? 'Troque "' + n.title + '" pela versão leve e só' : 'Só') + ' corra se a dor tiver passado.'); return o; }
  if (tired && hardNext && gap <= 2) { o.light = !n.lightened; o.lines.push('Seu corpo deu sinais de cansaço neste treino. Troque "' + n.title + '" de ' + C.fmtDate(n.date) + ' pela versão leve ou adie um dia: treino forte só rende com o corpo descansado.'); }
  else if (C.isHard(a) && hardNext && gap <= 1) o.lines.push('Este treino foi forte e o próximo (' + n.title + ', ' + C.fmtDate(n.date) + ') também exige. Deixe ao menos um dia leve ou de descanso entre os dois: mova a sessão em Plano.');
  else o.lines.push(n.title + ', ' + C.fmtDate(n.date) + '. ' + n.main);
  const fastEasy = r.attention.some(x => /faixa leve|deveria ficar em 3 a 5/.test(x));
  if (n.kind === 'qualidade' && !o.light) o.lines.push('Foco: a mesma intensidade da primeira à última repetição, esforço ' + n.rpe + '. É esta sessão que puxa seu ritmo de 5 km para baixo.');
  else if (fastEasy) o.lines.push('Foco: segurar o ritmo' + (n.pace ? ' dentro de ' + n.pace : '') + ', mesmo parecendo lento. Guardar energia nos leves é o que permite render nos fortes.');
  else if (n.kind === 'longo') o.lines.push('Foco: completar o treino em esforço ' + n.rpe + ', sem forçar o ritmo. O ganho está em ir até o fim.');
  else o.lines.push('Esforço alvo: ' + n.rpe + (n.pace ? ' (ritmo estimado ' + n.pace + ')' : '') + '.');
  return o;
};
C.planEnded = (plan, today) => !!plan && today > C.addDays(plan.weeks[plan.weeks.length - 1].start, 6);
C.blockReview = function (st, today) {
  const ss = C.allSessions(st.plan).filter(s => s.date < today && s.status !== 'prova'), done = ss.filter(s => s.status === 'feito').length;
  const pain = (st.activities || []).filter(a => a.date >= st.plan.start && a.pain && a.pain.has).length, rate = ss.length ? done / ss.length : 0;
  let add = 0, why;
  if (pain >= 2) { add = -5; why = 'Houve ' + pain + ' relatos de dor neste bloco, então o próximo começa um pouco mais leve.'; }
  else if (rate >= 0.75) { add = 5; why = 'Você cumpriu ' + Math.round(rate * 100) + '% das sessões sem dor repetida: o próximo bloco aumenta 5 min nas corridas.'; }
  else if (rate < 0.5) why = 'Você cumpriu ' + Math.round(rate * 100) + '% das sessões. O próximo bloco repete a mesma carga para consolidar antes de subir.';
  else why = 'Você cumpriu ' + Math.round(rate * 100) + '% das sessões. O próximo bloco mantém a carga.';
  const dates = (st.activities || []).map(a => a.date).sort(), last = dates[dates.length - 1] || st.plan.start, idle = C.daysBetween(last, today);
  if (idle >= 14) return { rate, done, total: ss.length, pain, idle, returning: true, add: -5, why: 'Faz ' + idle + ' dias sem treino registrado. Depois de uma pausa, o próximo bloco precisa ser de retorno, só com corridas leves e carga menor. Se a sua rotina ou o seu condicionamento mudaram, prefira recomeçar com uma nova entrevista.', base: clamp((st.plan.base || 30) - 5, 20, 75) };
  return { rate, done, total: ss.length, pain, add, why, base: clamp((st.plan.base || 30) + add, 20, 75) };
};

/* ---------- tendências ---------- */
C.inPeriod = (acts, today, days) => acts.filter(a => !days || C.daysBetween(a.date, today) < days).sort((a, b) => (a.date + (a.time || '')).localeCompare(b.date + (b.time || '')));
C.weekly = function (acts, today, weeksN) {
  const out = [], m0 = C.mondayOf(today);
  for (let i = weeksN - 1; i >= 0; i--) {
    const ws = C.addDays(m0, -7 * i), we = C.addDays(ws, 7), list = acts.filter(a => a.date >= ws && a.date < we);
    out.push({ start: ws, km: list.reduce((s, a) => s + a.distKm, 0), n: list.length });
  }
  return out;
};
C.isHard = a => a.type === 'qualidade' || a.type === 'prova' || a.rpe >= 7;
C.trend = function (acts) {
  // maior grupo de sessões comparáveis por tipo
  const by = {};
  acts.forEach(a => (by[a.type] = by[a.type] || []).push(a));
  const type = Object.keys(by).sort((x, y) => by[y].length - by[x].length)[0];
  if (!type) return { ok: false, text: 'Registre seus treinos para acompanhar a tendência.' };
  const med = by[type].map(a => a.distKm).sort((x, y) => x - y)[Math.floor(by[type].length / 2)];
  const list = by[type].filter(a => a.distKm >= med * 0.8 && a.distKm <= med * 1.2);
  if (list.length < 4) return { ok: false, type, list, text: 'Dados insuficientes: são necessários pelo menos 4 treinos parecidos (mesmo tipo e distância próxima) no período. Há ' + list.length + ' de ' + TYPE_LABEL[type] + '.' };
  const h = Math.floor(list.length / 2), A = list.slice(0, h), B = list.slice(list.length - h);
  const pc = x => mean(x.map(a => C.paceOf(a.movingSec || a.durSec, a.distKm))), rp = x => mean(x.filter(a => a.rpe).map(a => a.rpe));
  const pa = pc(A), pb = pc(B), ra = rp(A), rb = rp(B), d = (pb - pa) / pa, hasR = isFinite(ra) && isFinite(rb);
  let verdict, cls;
  if (d <= -0.02 && (!hasR || rb <= ra + 0.5)) { verdict = 'Sinal de evolução: você está mais rápido' + (hasR ? ' com esforço igual ou menor.' : '. Sem notas de esforço, a leitura é parcial.'); cls = 'good'; }
  else if (Math.abs(d) < 0.02 && hasR && rb <= ra - 1) { verdict = 'Sinal de evolução: mesmo ritmo com menos esforço.'; cls = 'good'; }
  else if (d >= 0.02 && (!hasR || rb >= ra - 0.5)) { verdict = 'Ritmo mais lento com esforço igual ou maior. Pode ser calor, cansaço acumulado ou recuperação ruim; vale uma semana mais leve.'; cls = 'warn'; }
  else if (d <= -0.02) { verdict = 'Ritmo mais rápido, mas com esforço maior: ainda não é um sinal claro de evolução, pode ser só treino mais forçado.'; cls = 'flat'; }
  else { verdict = 'Estável: sem mudança clara de ritmo no período.'; cls = 'flat'; }
  const text = 'Em ' + list.length + ' treinos de ' + TYPE_LABEL[type] + ' de cerca de ' + C.fmt1(med) + ' km, entre ' + C.fmtDM(list[0].date) + ' e ' + C.fmtDM(list[list.length - 1].date) +
    ', o ritmo médio foi de ' + C.fmtPace(pa) + ' (primeira metade) para ' + C.fmtPace(pb) + ' min/km (segunda metade)' + (hasR ? ', e o esforço de ' + C.fmt1(ra) + ' para ' + C.fmt1(rb) : '') + '. ' + verdict + ' Isso descreve os registros; não prova causa.';
  return { ok: true, type, list, text, cls };
};
C.monotony = function (acts) {
  const last = acts.slice(-6);
  if (last.length < 4) return null;
  const ps = last.map(a => C.paceOf(a.movingSec || a.durSec, a.distKm)), m = mean(ps);
  if (ps.every(x => Math.abs(x - m) / m < 0.04) && !last.some(a => a.type === 'qualidade'))
    return 'Seus últimos ' + last.length + ' treinos ficaram todos perto de ' + C.fmtPace(m) + ' min/km. Correr sempre no mesmo ritmo é uma causa frequente de estagnação: faltam dias realmente leves e dias realmente fortes.';
  return null;
};

/* ---------- conversa (regras locais, sem IA externa) ---------- */
C.reply = function (text, st, today) {
  const q = C.norm(text), p = st.profile || {}, z = C.zones(p), use = st.settings && st.settings.chatHistory === true;
  const acts = use ? C.inPeriod(st.activities || [], today, 0) : [], last = acts[acts.length - 1];
  const has = re => re.test(q);
  const out = t => ({ text: t, used: false }), outH = t => ({ text: t, used: true });
  const noHist = use ? '' : '\n\nSe você permitir o uso do seu histórico (no topo desta tela), consigo responder com base nos seus treinos.';
  if (has(/dor no peito|desmai|tontura|falta de ar|palpitac|formigamento no braco/))
    return out('Dor no peito, desmaio, tontura forte, falta de ar fora do normal ou palpitações são sinais para parar o exercício na hora. Se estiver acontecendo agora, ligue para o SAMU (192) ou vá a um pronto-socorro. Não volte a treinar antes de uma avaliação médica. Eu não tenho como avaliar esses sintomas.');
  if (has(/pontada|dor de lado|dor do lado|baco/))
    return out('A pontada na lateral do abdômen costuma aparecer com ritmo alto no início, respiração curta ou refeição muito próxima do treino. Durante a corrida: reduza o ritmo, solte o ar com força e alongue o lado que dói. Para prevenir: aqueça por 10 min e evite refeições grandes nas 2 h anteriores. Se a dor for no peito ou não passar ao parar, procure atendimento.');
  if (has(/\bdor\b|doendo|doi\b|lesao|machuc|canelite|inflam/))
    return out('Não consigo dizer o que é uma dor, e nenhum aplicativo consegue. O que posso orientar:\n• Dor aguda, que piora correndo ou muda sua passada: pare o treino.\n• Dor que continua depois, por vários dias, ou que volta sempre no mesmo lugar: procure um médico do esporte ou fisioterapeuta.\n• Desconforto leve que some no aquecimento: observe e mantenha só treinos leves por alguns dias.\nRegistre a dor ao lançar o treino; se ela se repetir, eu aviso.');
  if (has(/(pace|ritmo|tempo).*(pior|caiu|lento|ruim|baix)|(pior|caiu).*(pace|ritmo)|mais lento|rendi menos|nao rendi/)) {
    let t = 'Um treino mais lento, sozinho, não significa que você piorou. As causas mais comuns são calor e umidade, sono ruim, estresse, treino forte nos dias anteriores, percurso com subidas, vento e alimentação ou hidratação fora do habitual. Se o ritmo cair em vários treinos parecidos seguidos junto com esforço mais alto, aí sim vale reduzir a carga por uma semana.';
    if (last) {
      const why = [];
      if (last.conditions && last.conditions.length) why.push('você marcou ' + last.conditions.join(', '));
      if (last.sleep === 'ruim') why.push('o sono estava ruim');
      if (last.disp === 'baixa') why.push('a disposição estava baixa');
      const prev = acts[acts.length - 2];
      if (prev && C.isHard(prev) && C.daysBetween(prev.date, last.date) <= 1) why.push('o treino anterior foi forte e bem próximo');
      t += '\n\nCom base nos seus registros: no último treino (' + C.fmtDate(last.date) + ', ' + C.fmtPace(C.paceOf(last.movingSec || last.durSec, last.distKm)) + ' min/km) ' + (why.length ? why.join('; ') + '. Isso já explica boa parte.' : 'não há condição marcada que explique. Veja em Evolução se há uma tendência antes de concluir algo.');
      return outH(t);
    }
    return out(t + noHist);
  }
  if (has(/(trocar|mudar|adiar|antecipar|remarcar|inverter).*(treino|dia)|treino de amanha|outro dia/))
    return out('Pode. Em Plano, abra a sessão e use "Mover para". Duas regras simples: não deixe dois treinos fortes (intensidade ou longa) em dias seguidos, e mantenha pelo menos um dia leve ou de descanso antes do treino de intensidade. Se a semana apertou, o treino a preservar é o leve mais curto: constância vale mais que a sessão perfeita.');
  if (has(/perdi|faltei|pulei|nao consegui treinar|nao fiz|fiquei sem treinar|sem correr/))
    return out('Treino perdido não se repõe. Marque como "Pulei" no Plano e siga a partir do próximo; tentar compensar juntando sessões é o que mais gera sobrecarga.\n• Perdeu 1 ou 2 treinos: continue normalmente.\n• Ficou de 1 a 2 semanas parado: refaça a última semana que completou.\n• Mais de 2 semanas, ou parou por doença: use "Pausar plano" e retome com uma semana só de corridas leves.');
  if (has(/correr leve|treino leve|ritmo leve|corrida leve|devagar|trote/))
    return out('Leve é o ritmo em que você conversa em frases completas sem ofegar, esforço 3 a 4 de 10. Quase sempre parece lento demais, e é isso mesmo.' + (z ? ' Pela sua referência, a estimativa é ' + rng(z.easy) + ', mas a sensação manda mais que o relógio.' : '') + '\n\nA maior parte da evolução aeróbica vem desses treinos. Quem corre todos os dias no mesmo ritmo "médio" fica cansado demais para render nos fortes e forte demais para recuperar nos leves, e estagna. Se precisar caminhar em subidas para manter o esforço baixo, caminhe.');
  if (has(/10 ?k/)) {
    let t = 'Para estrear nos 10 km com conforto, três sinais práticos: você corre 3 vezes por semana há pelo menos 6 a 8 semanas, já fez uma corrida contínua de 7 a 8 km (ou 50 a 55 min) sem dor, e termina seus treinos leves com sobra. A primeira prova de 10 km é para completar, em ritmo de 20 a 30 s/km mais lento que o seu 5 km.';
    if (use && acts.length) {
      const m = C.inPeriod(acts, today, 28), lg = Math.max(0, ...m.map(a => a.distKm)), wk = m.reduce((s, a) => s + a.distKm, 0) / 4;
      t += '\n\nCom base nos seus registros das últimas 4 semanas: maior corrida de ' + C.fmt1(lg) + ' km e média de ' + C.fmt1(wk) + ' km por semana em ' + m.length + ' treinos. ' + (lg >= 7 && m.length >= 10 ? 'Você está perto: dá para planejar uma prova de 10 km.' : 'Ainda falta base. Mude o objetivo para 10 km em Perfil e o plano passa a alongar a corrida longa aos poucos.');
      return outH(t);
    }
    return out(t + noHist);
  }
  if (has(/estagn|nao evolu|nao consigo evoluir|nao melhor|travad|plato|parei de evoluir/)) {
    let t = 'Estagnar no 5 km depois dos primeiros meses é comum e quase sempre tem as mesmas causas:\n1. Todos os treinos no mesmo ritmo e na mesma distância. O corpo se adapta ao estímulo e para de responder.\n2. Leves rápidos demais, que impedem a recuperação.\n3. Pouco volume semanal: 3 treinos de 5 km dão base para manter, não para melhorar.\n4. Falta de um estímulo de intensidade por semana.\n5. Sono e recuperação insuficientes.\nO plano ataca isso com uma corrida realmente leve, uma longa que cresce aos poucos e uma sessão de intensidade por semana. Dê de 6 a 8 semanas antes de medir de novo.';
    const mono = use ? C.monotony(acts) : null;
    if (mono) return outH(t + '\n\nCom base nos seus registros: ' + mono);
    return out(t + noHist);
  }
  if (has(/evolu|melhorando|progresso|progredi|estou melhor/)) {
    if (!use) return out('Evolução se mede em treinos parecidos, ao longo de semanas: mesmo ritmo com menos esforço, ou ritmo melhor com o mesmo esforço. Um treino isolado não diz nada.' + noHist);
    const tr = C.trend(C.inPeriod(acts, today, 84));
    return outH('Com base nos seus registros das últimas 12 semanas: ' + tr.text);
  }
  if (has(/proximo treino|treino de hoje|faco hoje|qual.*treino|treino da semana/)) {
    const n = C.nextSession(st.plan, today);
    if (!n) return out('Não há sessão pendente no plano. Gere ou regenere o plano em Perfil.');
    return outH('Seu próximo treino é ' + n.title + ', ' + C.fmtDate(n.date) + '.\nAquecimento: ' + n.warm + '\nPrincipal: ' + n.main + '\nDesaquecimento: ' + n.cool + '\nEsforço: ' + n.rpe + (n.pace ? '. Ritmo estimado: ' + n.pace : '') + '.\nSe estiver com dor, doente ou muito cansado, troque pela versão leve no Plano.');
  }
  if (has(/intervalad|tiro|fartlek|repetic/))
    return out('Intervalado alterna trechos fortes com recuperação em trote. Serve para elevar sua capacidade aeróbica. O erro clássico é fazer o primeiro tiro no máximo e ir caindo: o objetivo é terminar a última repetição no mesmo ritmo da primeira, em esforço 7 a 8, nunca 10.' + (z ? ' Estimativa para os trechos fortes: ' + rng(z.interval) + '.' : '') + ' Fartlek é a versão mais livre, guiada pela sensação. Uma sessão dessas por semana é suficiente no seu estágio, sempre com um dia leve antes e outro depois.');
  if (has(/limiar|tempo run|ritmo forte|ritmo firme/))
    return out('Ritmo de limiar é o "confortavelmente difícil": esforço 6 a 7, em que você fala frases curtas mas não conversa. Treina o corpo a sustentar velocidade por mais tempo, que é exatamente o que falta para baixar o tempo de 5 km.' + (z ? ' Estimativa: ' + rng(z.tempo) + '.' : '') + ' Começa em blocos de 8 a 10 min com trote entre eles.');
  if (has(/longao|longo|longa/))
    return out('A corrida longa é feita em ritmo leve e cresce aos poucos, cerca de 5 min por semana, com uma semana mais curta a cada três. Ela aumenta a resistência e deixa o 5 km mais "curto" para o corpo. Pode incluir 1 min de caminhada a cada 10 min sem perder o efeito. Termine com a sensação de que conseguiria continuar.');
  if (has(/aquec|alongamento|desaquec|alongar/))
    return out('Aquecimento: 5 a 10 min de trote bem leve (10 a 15 min antes de treino forte), seguidos de movimentos dinâmicos como elevação de joelhos e calcanhar ao glúteo, e 3 acelerações curtas se o treino for intenso. Alongamento estático longo antes de correr não é necessário. Depois do treino, 5 min de caminhada; alongar em seguida é opcional e deve ser suave.');
  if (has(/fortalec|musculac|academia|forca/))
    return out('Fortalecimento ajuda a tolerar mais treino e melhora a economia de corrida. Para começar, 2 sessões de 20 min por semana bastam: agachamento, avanço, elevação de panturrilha, ponte de glúteo e prancha, 2 a 3 séries de 10 a 15 repetições. Faça em dia leve ou de descanso, não na véspera do treino de intensidade. Se você tem lesão ou dor, quem deve montar isso é um fisioterapeuta ou profissional de educação física presencial.');
  if (has(/descans|recupera|cansad|fadiga|sono|exaust/))
    return out('O ganho acontece no descanso, não durante o treino. Sinais de que falta recuperação: treinos leves parecendo pesados, sono ruim, irritação e dor muscular que não passa em 48 h. Nesses dias, troque o treino por caminhada ou descanso, sem culpa. Como referência, mantenha pelo menos 1 dia totalmente livre por semana e durma o suficiente para acordar disposto. Cansaço extremo que dura semanas merece conversa com um médico.');
  if (has(/respira|folego|ofeg/))
    return out('Respire pela boca e pelo nariz ao mesmo tempo, sem tentar forçar um padrão. Se o fôlego falta cedo, o ritmo está alto para o treino do dia: desacelere até conseguir falar uma frase inteira. O fôlego melhora com semanas de corrida leve, não com técnica de respiração. Falta de ar desproporcional, chiado ou aperto no peito pedem avaliação médica.');
  if (has(/calor|quente|sol\b|umidade|verao/))
    return out('No calor o mesmo esforço rende um ritmo mais lento, com frequência 10 a 30 s/km a mais, e isso é esperado. Treine por esforço, não por pace; prefira o início da manhã ou a noite; beba água antes e leve água em treinos acima de 40 a 45 min. Tontura, arrepios ou confusão no calor: pare, vá para a sombra, hidrate-se e procure ajuda.');
  if (has(/comer|aliment|dieta|suplement|creatina|cafeina|gel\b|hidrat|agua|emagrec|peso|jejum|proteina/))
    return out('Posso dar só orientações gerais: para treinos de até 1 hora, água e uma refeição leve de 1 a 2 h antes costumam bastar; depois, uma refeição normal com carboidrato e proteína. Dieta, emagrecimento, suplementos e jejum dependem do seu histórico de saúde, e quem prescreve isso é nutricionista ou médico. Não vou indicar suplemento nem dose.');
  if (has(/tenis|calcado|sapato/))
    return out('O melhor tênis é o que fica confortável no seu pé desde a primeira corrida, com um dedo de folga na frente. Não há evidência forte para escolher pelo tipo de pisada. Troque quando o amortecimento parecer "morto" ou surgirem desconfortos novos, o que costuma acontecer entre 500 e 800 km. Tênis com placa não resolve estagnação de treino.');
  if (has(/cadencia|passada|pisada|postura|tecnica/))
    return out('No seu estágio, técnica melhora mais com volume leve e acelerações curtas do que com correções conscientes. Três pontos seguros: passos curtos e rápidos em vez de passadas longas, pé aterrissando perto do corpo e tronco alto com ombros soltos. Não existe cadência ideal única; o número de 180 passos por minuto é uma referência de atletas de elite em ritmo de prova, não uma meta para todos.');
  if (has(/frequencia cardiaca|batimento|zona|\bfc\b|bpm/))
    return out('A frequência cardíaca ajuda a controlar os treinos leves, mas só é útil com uma FC máxima real (medida em teste, não pela fórmula 220 menos idade, que erra bastante). Sensores de pulso também falham em tiros curtos. Se você informar sua FC máxima em Perfil, eu comparo a média dos treinos leves com ela. Sem isso, o esforço percebido e o teste da fala funcionam bem. Valores estranhos em repouso ou palpitações são assunto para cardiologista.');
  if (has(/prova|corrida de rua|largada|estrategia|competi/))
    return out('Para uma prova de 5 km: na semana, reduza o volume e faça só um treino curto com acelerações. No dia, aqueça de 10 a 15 min. Largue 5 a 10 s/km mais lento que o ritmo-alvo, estabilize do km 2 ao 4 e gaste o que sobrar no último km. O erro que mais custa tempo é o primeiro km rápido demais. Não estreie tênis, roupa ou café da manhã no dia da prova.');
  if (has(/quantas vezes|quantos dias|frequencia semanal|todo dia|todos os dias/))
    return out('Para evoluir no 5 km, 3 a 4 corridas por semana funcionam bem, com dias alternados no início. Correr todos os dias não é necessário e aumenta o risco de sobrecarga para quem ainda não tem anos de base. Se quiser um quarto dia, ele entra como corrida leve e curta.');
  if (has(/rpe|percepcao de esforco|esforco percebido|nota de esforco|escala/))
    return out('A escala de esforço vai de 1 a 10:\n• 1 a 2: caminhada.\n• 3 a 4: leve, conversa normal.\n• 5 a 6: moderado a firme, frases curtas.\n• 7 a 8: forte, poucas palavras.\n• 9 a 10: máximo, insustentável.\nEla já considera calor, sono e cansaço, por isso é a referência principal do plano.');
  if (has(/quem e voce|voce e (um|uma)|treinador de verdade|inteligencia artificial|\bia\b|humano/))
    return out('Sou um assistente virtual de treinamento que roda inteiro no seu aparelho, com regras baseadas em princípios gerais de treinamento de corrida. Não sou um treinador humano, não fui criado nem endossado por nenhum treinador ou assessoria, e não substituo avaliação médica nem um profissional presencial. Nesta versão respondo a temas que conheço; não converso livremente como uma IA hospedada.');
  if (has(/^(oi|ola|bom dia|boa tarde|boa noite|e ai|opa)\b/))
    return out('Olá! Posso ajudar com dúvidas sobre o plano, ritmo leve, treino perdido, estagnação, calor, prova e recuperação. O que você quer saber?');
  if (has(/obrigad|valeu|show|beleza/)) return out('Bons treinos! Registre a próxima corrida para eu acompanhar.');
  return out('Não tenho uma resposta confiável para isso nesta versão, e prefiro não inventar. Consigo ajudar com: ritmo leve, treino perdido, troca de dias, estagnação, queda de ritmo, intervalado e limiar, corrida longa, aquecimento, fortalecimento, recuperação, calor, prova de 5 km e passagem para 10 km. Para saúde, dor ou alimentação, o caminho é um profissional da área.');
};

g.Core = C;
})(typeof window !== 'undefined' ? window : globalThis);
