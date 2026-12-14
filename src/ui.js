/* Telas do Treinador de Corrida. */
(function () {
'use strict';
const C = window.Core;
const $ = s => document.querySelector(s), $$ = s => Array.from(document.querySelectorAll(s));
const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const KEY = 'treinador-corrida-v1';
const today = () => C.ymd(new Date());
const blank = () => ({ v: 1, profile: null, plan: null, activities: [], races: [], chat: [], settings: { chatHistory: null, deleted: [] }, updatedAt: 0 });
const clean = o => JSON.parse(JSON.stringify(o, (k, v) => (typeof v === 'number' && !isFinite(v) ? null : v)));
let S = blank();
const ui = { view: 'inicio', wizard: null, step: 0, reg: null, actId: null, period: 84, confirmFn: null };
const VIEWS = ['inicio', 'plano', 'registrar', 'evolucao', 'conversar', 'perfil', 'treino', 'recomecar'];
// depois de um recomeço, ritmos, tendências e comparações usam só os treinos a partir daquela data
const actsSince = () => (S.profile && S.profile.since ? S.activities.filter(a => a.date >= S.profile.since) : S.activities);
// dias desde o último sinal de atividade: treino registrado, plano novo ou recomeço
const idleDays = () => { if (!S.profile) return 0; const d = S.activities.map(a => a.date).concat([S.profile.since, S.plan && S.plan.createdAt].filter(Boolean)).sort(), last = d[d.length - 1]; return last ? Math.max(0, C.daysBetween(last, today())) : 0; };

/* ---------- login e nuvem (Supabase): só na versão publicada como site ---------- */
function supaMsg(j, st) {
  const m = String((j && (j.msg || j.error_description || j.message || j.error)) || '');
  if (/invalid login|invalid_credentials|invalid_grant/i.test(m) && !/refresh/i.test(m)) return 'E-mail ou senha incorretos.';
  if (/not confirmed/i.test(m)) return 'Confirme seu e-mail pelo link que enviamos e depois entre.';
  if (/already registered|already been registered|user_already_exists/i.test(m)) return 'Já existe uma conta com esse e-mail. Use "Entrar".';
  if (/password.*(least|short|weak)/i.test(m)) return 'A senha é fraca demais. Use pelo menos 8 caracteres.';
  if (/valid email|invalid.*email|email.*invalid/i.test(m)) return 'Esse e-mail não parece válido.';
  if (st === 429 || /rate limit/i.test(m)) return 'Muitas tentativas em pouco tempo. Aguarde alguns minutos.';
  if (/signups? (not allowed|disabled)/i.test(m)) return 'A criação de contas está desativada.';
  return 'Não foi possível concluir (' + st + (m ? ': ' + m : '') + ').';
}
const Supa = {
  cfg: window.__supa && window.__supa.url ? window.__supa : null, ses: null, SK: 'treinador-corrida-sessao',
  load() { try { this.ses = JSON.parse(localStorage.getItem(this.SK) || 'null'); } catch (e) { this.ses = null; } },
  keep(x) { this.ses = x; try { if (x) localStorage.setItem(this.SK, JSON.stringify(x)); else localStorage.removeItem(this.SK); } catch (e) {} },
  async call(path, opt) {
    let r;
    try { r = await fetch(this.cfg.url + path, opt); } catch (e) { const x = new Error('Sem conexão com a internet. Tente de novo em instantes.'); x.offline = true; throw x; }
    const j = r.status === 204 ? null : await r.json().catch(() => null);
    if (!r.ok) { const x = new Error(supaMsg(j, r.status)); x.status = r.status; throw x; }
    return j;
  },
  head(token) { return Object.assign({ apikey: this.cfg.key, 'Content-Type': 'application/json' }, token ? { Authorization: 'Bearer ' + token } : {}); },
  auth(path, body, token) { return this.call('/auth/v1/' + path, { method: 'POST', headers: this.head(token), body: JSON.stringify(body || {}) }); },
  take(j) { if (!j || !j.access_token || !j.user) return false; this.keep({ at: j.access_token, rt: j.refresh_token, exp: Date.now() + (j.expires_in || 3600) * 1000, uid: j.user.id, email: j.user.email }); return true; },
  async signIn(email, pw) { return this.take(await this.auth('token?grant_type=password', { email, password: pw })); },
  async signUp(email, pw) { return this.take(await this.auth('signup', { email, password: pw })); },
  recover(email) { return this.auth('recover', { email }); },
  async token() {
    if (!this.ses) throw new Error('Sessão encerrada. Entre de novo.');
    if (Date.now() > this.ses.exp - 60000) {
      try { this.take(await this.auth('token?grant_type=refresh_token', { refresh_token: this.ses.rt })); }
      catch (e) { if (!e.offline && e.status >= 400 && e.status < 500) { this.keep(null); Store.cloud = false; render(); } throw e; }
    }
    return this.ses.at;
  },
  async rest(method, path, body, prefer) { const t = await this.token(); return this.call('/rest/v1/' + path, { method, headers: Object.assign(this.head(t), { Prefer: prefer || 'return=minimal' }), body: body ? JSON.stringify(body) : undefined }); },
  async fromHash() { // link de confirmação de conta ou de nova senha, enviado por e-mail
    const h = new URLSearchParams(location.hash.slice(1)), at = h.get('access_token');
    if (!at) return null;
    try { history.replaceState(null, '', location.pathname); } catch (e) {}
    const u = await this.call('/auth/v1/user', { headers: this.head(at) });
    this.take({ access_token: at, refresh_token: h.get('refresh_token'), expires_in: Number(h.get('expires_in')) || 3600, user: u });
    return h.get('type');
  },
  async setPassword(pw) { const t = await this.token(); return this.call('/auth/v1/user', { method: 'PUT', headers: this.head(t), body: JSON.stringify({ password: pw }) }); },
  signOut() { const x = this.ses; this.keep(null); if (x) this.auth('logout', {}, x.at).catch(() => {}); },
  // mesma interface do armazenamento do claude.ai: um documento principal e uma coleção de treinos
  backend() {
    const uid = this.ses.uid, me = 'user_id=eq.' + uid, up = 'resolution=merge-duplicates,return=minimal';
    return {
      main: {
        get: async () => { const r = await this.rest('GET', 'tc_estado?select=dados&' + me, null, 'count=none'); return r && r[0] ? { exists: true, data: () => r[0].dados } : { exists: false, data: () => undefined }; },
        set: b => this.rest('POST', 'tc_estado?on_conflict=user_id', { user_id: uid, dados: b, atualizado_em: new Date().toISOString() }, up),
        delete: () => this.rest('DELETE', 'tc_estado?' + me)
      },
      acts: {
        limit() { return this; },
        get: async () => { const r = await this.rest('GET', 'tc_treinos?select=dados&' + me + '&limit=1000', null, 'count=none'); return { docs: (r || []).map(x => ({ data: () => x.dados })) }; },
        doc: id => ({ set: b => this.rest('POST', 'tc_treinos?on_conflict=user_id,id', { user_id: uid, id, dados: b, atualizado_em: new Date().toISOString() }, up), delete: () => this.rest('DELETE', 'tc_treinos?' + me + '&id=eq.' + encodeURIComponent(id)) })
      }
    };
  }
};

/* ---------- trava de acesso: a conta só usa o app depois de liberada pela administradora ---------- */
// A regra de verdade está no banco (as tabelas recusam contas não liberadas); aqui é só a tela.
const Acc = {
  cur: null, err: null,
  key() { return 'treinador-corrida-acesso:' + Supa.ses.uid; },
  ok() { const a = this.cur; return !!a && (a.admin || (a.liberado && (!a.valido_ate || a.valido_ate >= today()))); },
  load() { try { this.cur = JSON.parse(localStorage.getItem(this.key()) || 'null'); } catch (e) { this.cur = null; } },
  async check() {
    try {
      const r = await Supa.rest('GET', 'tc_acesso?select=liberado,admin,valido_ate&user_id=eq.' + Supa.ses.uid, null, 'count=none');
      this.cur = r && r[0] ? r[0] : { liberado: false, admin: false, valido_ate: null };
    } catch (e) {
      if (e.status === 404) this.cur = { liberado: true, admin: false, valido_ate: null }; // projeto sem a trava instalada
      else { this.err = e.message; if (!this.cur) throw e; return this.ok(); } // sem conexão: vale o último resultado conhecido
    }
    this.err = null;
    try { localStorage.setItem(this.key(), JSON.stringify(this.cur)); } catch (e) {}
    return this.ok();
  },
  // Reconfere o acesso com o app aberto: um bloqueio feito pela administradora vale sem a pessoa recarregar a página.
  async recheck() {
    if (!Supa.cfg || !Supa.ses || this.busy) return;
    this.busy = true;
    try {
      const was = this.ok(), now = await this.check();
      if (now !== was) { if (now) Store.init(); else { Store.cloud = false; ui.wizard = null; render(); } }
    } catch (e) { /* sem conexão: tenta de novo na próxima vez */ } finally { this.busy = false; }
  },
  list() { return Supa.rest('GET', 'tc_acesso?select=user_id,email,liberado,admin,valido_ate,criado_em&order=criado_em.desc&limit=1000', null, 'count=none'); },
  async set(id, body) {
    const r = await Supa.rest('PATCH', 'tc_acesso?user_id=eq.' + id, body, 'return=representation');
    if (!r || !r.length) throw new Error('A alteração não foi salva no banco. Confira se você entrou com a conta administradora.');
    return r;
  }
};

/* ---------- armazenamento: aparelho + conta (claude.ai ou Supabase) ---------- */
const Store = {
  cloud: false, guest: !!window.__guest || !!Supa.cfg, main: null, acts: null, q: Promise.resolve(), timer: null, localOk: true, err: false,
  key() { return KEY + (Supa.cfg && Supa.ses ? ':' + Supa.ses.uid : ''); },
  loadLocal() { try { const t = localStorage.getItem(this.key()); if (t) { const o = JSON.parse(t); if (o && o.v === 1) { const b = Object.assign(blank(), o); b.settings = Object.assign(blank().settings, o.settings || {}); return b; } } } catch (e) { this.localOk = false; } return null; },
  saveLocal() { try { localStorage.setItem(this.key(), JSON.stringify(S)); this.localOk = true; } catch (e) { this.localOk = false; } },
  mainBody() { return clean({ profile: S.profile, plan: S.plan, races: S.races || [], settings: S.settings, chat: S.chat.slice(-60), updatedAt: S.updatedAt }); },
  enqueue(fn) { this.q = this.q.then(fn).then(() => { this.err = false; status(); }, e => { this.err = true; status(); if (Supa.cfg && e && (e.status === 401 || e.status === 403)) Acc.recheck(); }); },
  bury(ids) { S.settings.deleted = (S.settings.deleted || []).concat(ids).slice(-300); },
  save(ch) {
    S.updatedAt = Date.now();
    if (ch && ch.del) this.bury([ch.del]);
    this.saveLocal();
    if (this.cloud) {
      if (ch && ch.act) { const a = clean(ch.act); this.enqueue(() => this.acts.doc(a.id).set(a)); }
      if (ch && ch.del) { const id = ch.del; this.enqueue(() => this.acts.doc(id).delete()); }
      clearTimeout(this.timer);
      this.timer = setTimeout(() => this.enqueue(() => this.main.set(this.mainBody())), 700);
    }
    status();
  },
  pushAll(oldIds) { // substitui tudo o que há na conta (restauração de backup)
    const keep = new Set(S.activities.map(a => a.id)), gone = (oldIds || []).filter(id => !keep.has(id));
    this.bury(gone); this.saveLocal();
    gone.forEach(id => this.enqueue(() => this.acts.doc(id).delete()));
    S.activities.forEach(a => { const b = clean(a); this.enqueue(() => this.acts.doc(b.id).set(b)); });
    this.enqueue(() => this.main.set(this.mainBody()));
  },
  async wipe() {
    const ids = S.activities.map(a => a.id), k = this.key();
    S = blank(); try { localStorage.removeItem(k); } catch (e) {}
    if (this.cloud) { ids.forEach(id => this.enqueue(() => this.acts.doc(id).delete())); this.enqueue(() => this.main.delete()); }
    status();
  },
  // Junta o que está no aparelho com o que está na conta. Vale o lado alterado por último; treinos nunca somem por conflito, só por exclusão explícita.
  async sync() {
    const [m, as] = await Promise.all([this.main.get(), this.acts.limit(1000).get()]);
    const cActs = as.docs.map(x => clean(x.data())), d = m.exists ? clean(m.data()) : null, before = S.updatedAt + ':' + S.activities.length;
    const dead = new Set([].concat(S.settings.deleted || [], (d && d.settings && d.settings.deleted) || []));
    const cIds = new Set(cActs.map(a => a.id)), lOnly = S.activities.filter(a => !cIds.has(a.id) && !dead.has(a.id));
    this.cloud = true;
    if (d && (d.updatedAt || 0) >= (S.updatedAt || 0)) {
      S = Object.assign(blank(), { profile: d.profile || null, plan: d.plan || null, races: d.races || [], settings: Object.assign(blank().settings, d.settings || {}), chat: d.chat || [], updatedAt: d.updatedAt || 0, activities: cActs.filter(a => !dead.has(a.id)).concat(lOnly) });
      lOnly.forEach(a => { const b = clean(a); this.enqueue(() => this.acts.doc(b.id).set(b)); });
    } else if (d || S.profile || S.activities.length) {
      const lIds = new Set(S.activities.map(a => a.id));
      S.activities.filter(a => !dead.has(a.id)).forEach(a => { const b = clean(a); this.enqueue(() => this.acts.doc(b.id).set(b)); });
      S.activities = S.activities.filter(a => !dead.has(a.id)).concat(cActs.filter(a => !lIds.has(a.id) && !dead.has(a.id)));
      S.settings.deleted = Array.from(dead).slice(-300);
      this.enqueue(() => this.main.set(this.mainBody()));
    }
    S.settings.deleted = Array.from(dead).slice(-300);
    cActs.filter(a => dead.has(a.id)).forEach(a => this.enqueue(() => this.acts.doc(a.id).delete()));
    this.saveLocal(); this.synced = Date.now();
    if (before !== S.updatedAt + ':' + S.activities.length) render();
  },
  async init() {
    try {
      if (Supa.cfg) {
        if (!Supa.ses) return;
        const was = Acc.cur ? Acc.ok() : null;
        let allowed;
        try { allowed = await Acc.check(); } catch (e) { render(); return; }
        if (allowed !== was || !allowed) render();
        if (!allowed) { this.cloud = false; return; }
        const b = Supa.backend(); this.main = b.main; this.acts = b.acts;
        if (Acc.cur.admin) loadAdmin();
      } else {
        if (!window.claude || !window.claude.use) return;
        const [db, user] = await Promise.all([window.claude.use('db'), window.claude.use('user')]);
        // visitante sem login: o claude.ai mostra um aviso no rodapé; a barra de abas sobe para não ficar coberta
        if (!db) document.body.classList.add('lifted');
        // quem abre por um link compartilhado usa só o próprio aparelho: não lê nem grava dados na conta de ninguém
        if (user && user.isOwner && (await user.isOwner()) === false) this.guest = true;
        const uid = db && user ? await user.id() : null;
        if (!uid || this.guest || (user.can && (await user.can('data.write')) === false)) return;
        this.main = db.doc('data/users/' + uid + '/main'); this.acts = db.collection('data/users/' + uid + '/main/acts');
      }
      await this.sync();
    } catch (e) { this.cloud = false; this.err = !!Supa.cfg; }
    status();
  }
};
function status() {
  const el = $('#sync'); if (!el) return;
  el.textContent = document.body.classList.contains('out') ? '' : Store.cloud ? (Store.err ? 'Falha ao salvar na conta. Seus dados estão neste aparelho.' : 'Salvo na sua conta')
    : Supa.cfg ? 'Sem conexão. Salvo neste aparelho por enquanto.' : Store.localOk ? 'Salvo neste aparelho' : 'Sem armazenamento: os dados somem ao fechar';
}
function toast(t) { const el = $('#toast'); el.textContent = t; el.hidden = false; clearTimeout(toast.t); toast.t = setTimeout(() => { el.hidden = true; }, 2600); }
function confirmBox(msg, yes, fn) {
  ui.confirmFn = fn;
  $('#modal').innerHTML = '<div class="panel" role="alertdialog" aria-modal="true" aria-label="Confirmação"><p>' + esc(msg) + '</p><div class="row"><button type="button" class="danger" data-act="confirm-yes">' + esc(yes) + '</button><button type="button" data-act="confirm-no">Cancelar</button></div></div>';
  $('#modal').hidden = false; $('#modal button').focus();
}
function go(v) {
  if (!VIEWS.includes(v)) v = 'inicio';
  ui.view = v;
  if (v === 'perfil') loadAdmin();
  try { if (location.hash !== '#' + v) history.replaceState(null, '', '#' + v); } catch (e) {}
  render(); window.scrollTo(0, 0);
}

/* ---------- pequenos construtores ---------- */
const opts = (list, val) => list.map(o => '<option value="' + esc(o[0]) + '"' + (String(val == null ? '' : val) === String(o[0]) ? ' selected' : '') + '>' + esc(o[1]) + '</option>').join('');
const fld = (id, label, html, hint) => '<label for="' + id + '"><span>' + label + (hint ? ' <span class="hint">' + hint + '</span>' : '') + '</span>' + html + '</label>';
const inp = (id, val, attrs) => '<input id="' + id + '" value="' + esc(val == null ? '' : val) + '" ' + (attrs || '') + '>';
const sel = (id, list, val, attrs) => '<select id="' + id + '" ' + (attrs || '') + '>' + opts(list, val) + '</select>';
const chk = (id, label, on, attrs) => '<label class="check" for="' + id + '"><input type="checkbox" id="' + id + '"' + (on ? ' checked' : '') + ' ' + (attrs || '') + '>' + label + '</label>';
const ul = a => '<ul class="plain">' + a.map(x => '<li>' + esc(x) + '</li>').join('') + '</ul>';
const STR_OPTS = [['0', 'Não faço']].concat([1, 2, 3, 4, 5, 6, 7].map(n => [String(n), n + (n > 1 ? ' vezes' : ' vez') + ' por semana']));
const KIND = { leve: 'Leve', qualidade: 'Intensidade', longo: 'Longa', prova: 'Prova', outro: 'Livre' };
const DISCLAIMER = '<p class="small muted">Este aplicativo dá orientação geral de treino. Não substitui avaliação médica, treinador presencial nem profissional de saúde.</p>';
const sortActs = () => S.activities.slice().sort((a, b) => (a.date + (a.time || '')).localeCompare(b.date + (b.time || '')));
const paceA = a => C.paceOf(a.movingSec || a.durSec, a.distKm);
const raceById = id => (S.races || []).find(r => r.id === id) || null;
const upcomingRaces = () => (S.races || []).filter(r => !r.activityId && r.date >= today()).sort((a, b) => a.date.localeCompare(b.date));
function raceHtml(r, open) {
  const goal = C.parseDur(r.goal), gp = goal > 0 ? goal / r.distKm : NaN, done = !!r.activityId;
  return '<details class="sess k-prova' + (done ? ' done' : '') + '"' + (open ? ' open' : '') + '><summary>' + dateBlock(r.date) +
    '<span class="tt"><strong>Prova: ' + esc(r.name) + '</strong><span class="meta">' + C.fmtKm(r.distKm) + ' km' + (goal > 0 ? ' · meta ' + esc(r.goal) : '') + '</span></span>' +
    (done ? '<span class="pill feito">' + ic(I.check) + 'Feita</span>' : '<span class="chev">' + ic(I.chev) + '</span>') + '</summary><div class="body">' +
    (done ? '<div class="row"><button type="button" data-act="open-act" data-id="' + r.activityId + '">Ver análise</button></div>' :
      '<ol class="lane"><li><span class="lb">Véspera</span><span>Descanso ou trote curto e solto. Use tênis e roupa que você já usou em treino.</span></li>' +
      '<li><span class="lb">Aquecimento</span><span>10 a 15 min de trote leve e 3 acelerações curtas.</span></li>' +
      '<li><span class="lb">Prova</span><span>' + (isFinite(gp) ? 'Ritmo da meta: ' + C.fmtPace(gp) + ' min/km. ' : '') + 'Nos primeiros 1 a 2 km, corra 5 a 10 s/km mais devagar que o ritmo-alvo; acelere só no final.</span></li>' +
      '<li><span class="lb">Depois</span><span>2 ou 3 dias leves ou de descanso antes do próximo treino forte.</span></li></ol>' +
      '<div class="row"><button type="button" class="primary" data-act="reg-race" data-id="' + r.id + '">Registrar a prova</button><button type="button" data-act="del-race" data-id="' + r.id + '">Remover prova</button></div>') +
    '</div></details>';
}
function applyRaces() { upcomingRaces().forEach(r => C.applyRace(S.plan, r, S.profile)); }
const sessById = id => C.allSessions(S.plan).find(s => s.id === id) || null;

/* ---------- gráficos (SVG, uma série, escala única) ---------- */
function niceMax(m) { const st = [1, 2, 5, 10, 20, 50, 100].find(s => m / s <= 4) || 200; return Math.ceil(m / st) * st || st; }
function barChart(items, unit, label) {
  const W = 340, H = 170, l = 30, r = 10, t = 14, b = 24, pw = W - l - r, ph = H - t - b, mx = niceMax(Math.max(1, ...items.map(i => i.value)));
  const col = pw / items.length, bw = Math.min(26, col - 4), y = v => t + ph - v / mx * ph, every = Math.ceil(items.length / 6);
  let s = '<svg viewBox="0 0 ' + W + ' ' + H + '" role="img" aria-label="' + esc(label) + '">';
  [0, mx / 2, mx].forEach(v => { s += '<line class="grid" x1="' + l + '" x2="' + (W - r) + '" y1="' + y(v) + '" y2="' + y(v) + '"/><text x="' + (l - 6) + '" y="' + (y(v) + 4) + '" text-anchor="end">' + String(v).replace('.', ',') + '</text>'; });
  items.forEach((it, i) => {
    const x = l + col * i + (col - bw) / 2, yy = y(it.value), h = t + ph - yy, rr = Math.min(4, h, bw / 2);
    if (h > 0.5) s += '<path class="mark" d="M' + x + ',' + (t + ph) + 'V' + (yy + rr) + 'Q' + x + ',' + yy + ' ' + (x + rr) + ',' + yy + 'H' + (x + bw - rr) + 'Q' + (x + bw) + ',' + yy + ' ' + (x + bw) + ',' + (yy + rr) + 'V' + (t + ph) + 'Z"/>';
    if (i % every === 0 || i === items.length - 1) s += '<text x="' + (x + bw / 2) + '" y="' + (H - 7) + '" text-anchor="middle">' + esc(it.label) + '</text>';
    if (i === items.length - 1 && it.value > 0) s += '<text class="val" x="' + (x + bw / 2) + '" y="' + (yy - 4) + '" text-anchor="middle">' + C.fmt1(it.value) + '</text>';
    s += '<rect class="hit" tabindex="0" x="' + (l + col * i) + '" y="' + t + '" width="' + col + '" height="' + ph + '" data-tip="' + esc(it.tip) + '"/>';
  });
  return '<div class="chart">' + s + '</svg></div>';
}
function lineChart(items, fmt, label, invert) {
  const W = 340, H = 170, l = 38, r = 34, t = 14, b = 24, pw = W - l - r, ph = H - t - b, vs = items.map(i => i.value);
  let lo = Math.min(...vs), hi = Math.max(...vs); if (hi - lo < 1e-9) { lo -= 1; hi += 1; } const pd = (hi - lo) * 0.12; lo -= pd; hi += pd;
  const x = i => l + (items.length === 1 ? pw / 2 : pw * i / (items.length - 1)), y = v => { const f = (v - lo) / (hi - lo); return t + (invert ? f : 1 - f) * ph; };
  const every = Math.ceil(items.length / 5);
  let s = '<svg viewBox="0 0 ' + W + ' ' + H + '" role="img" aria-label="' + esc(label) + '">';
  [lo + pd, (lo + hi) / 2, hi - pd].forEach(v => { s += '<line class="grid" x1="' + l + '" x2="' + (W - r) + '" y1="' + y(v) + '" y2="' + y(v) + '"/><text x="' + (l - 6) + '" y="' + (y(v) + 4) + '" text-anchor="end">' + fmt(v) + '</text>'; });
  s += '<polyline class="ln" points="' + items.map((it, i) => x(i) + ',' + y(it.value)).join(' ') + '"/>';
  items.forEach((it, i) => {
    s += '<circle class="dot" cx="' + x(i) + '" cy="' + y(it.value) + '" r="4"/>';
    if (i % every === 0 && i !== items.length - 1) s += '<text x="' + x(i) + '" y="' + (H - 7) + '" text-anchor="middle">' + esc(it.label) + '</text>';
  });
  const n = items.length - 1;
  s += '<text x="' + x(n) + '" y="' + (H - 7) + '" text-anchor="middle">' + esc(items[n].label) + '</text><text class="val" x="' + (x(n) + 8) + '" y="' + (y(items[n].value) + 4) + '">' + fmt(items[n].value) + '</text>';
  items.forEach((it, i) => { s += '<circle class="hit" tabindex="0" cx="' + x(i) + '" cy="' + y(it.value) + '" r="14" data-tip="' + esc(it.tip) + '"/>'; });
  return '<div class="chart">' + s + '</svg></div>';
}
const tableOf = (head, rows) => '<details><summary class="small">Ver como tabela</summary><div class="scroll"><table><thead><tr>' + head.map(h => '<th>' + h + '</th>').join('') + '</tr></thead><tbody>' + rows.map(r => '<tr>' + r.map(c => '<td>' + esc(c) + '</td>').join('') + '</tr>').join('') + '</tbody></table></div></details>';

/* ---------- Início ---------- */
const ic = d => '<svg class="ic" viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' + d + '</svg>';
const I = { check: '<path d="M5 12.5l4.5 4.5L19 7.5"/>', alert: '<path d="M12 4l9 16H3z"/><path d="M12 10.5v4M12 17.4v.2"/>', next: '<path d="M5 12h14M13 6l6 6-6 6"/>', up: '<path d="M12 16V5M7 10l5-5 5 5M5 19.500h14"/>', x: '<path d="M6 6l12 12M18 6L6 18"/>', chev: '<path d="M6 9l6 6 6-6"/>' };
const MON = ['jan', 'fev', 'mar', 'abr', 'mai', 'jun', 'jul', 'ago', 'set', 'out', 'nov', 'dez'];
function dateBlock(d) { const x = C.fromYmd(d); return '<span class="date"><span class="dw">' + C.DOW[C.weekdayIdx(d)] + '</span><span class="dn num">' + x.getDate() + '</span><span class="dm">' + MON[x.getMonth()] + '</span></span>'; }
function sessHtml(s, open) {
  const t = today(), wk = C.mondayOf(s.date), used = new Set(C.allSessions(S.plan).filter(x => x.id !== s.id && C.mondayOf(x.date) === wk).map(x => x.date));
  const moves = []; for (let i = 0; i < 7; i++) { const d = C.addDays(wk, i); if (d >= t && d !== s.date && !used.has(d)) moves.push([d, C.fmtDate(d)]); }
  const pend = s.status === 'pendente', rpe = /de 10/.test(s.rpe) ? s.rpe : s.rpe + ' de 10';
  return '<details class="sess k-' + s.kind + (pend ? '' : ' done') + '"' + (open ? ' open' : '') + '><summary>' + dateBlock(s.date) +
    '<span class="tt"><strong>' + esc(s.title) + '</strong><span class="meta">' + KIND[s.kind] + ' · cerca de ' + s.estMin + ' min</span></span>' +
    (pend ? '<span class="chev">' + ic(I.chev) + '</span>' : '<span class="pill ' + s.status + '">' + (s.status === 'feito' ? ic(I.check) + 'Feito' : 'Pulado') + '</span>') + '</summary><div class="body">' +
    '<p class="muted">' + esc(s.goal) + '</p><ol class="lane"><li><span class="lb">Aquecimento</span><span>' + esc(s.warm) + '</span></li><li><span class="lb">Principal</span><span>' + esc(s.main) + '</span></li><li><span class="lb">Desaquecimento</span><span>' + esc(s.cool) + '</span></li></ol>' +
    '<div class="targets"><div><span class="k">Esforço</span><span class="v">' + esc(rpe) + '</span></div>' + (s.pace ? '<div><span class="k">Ritmo do principal</span><span class="v num">' + esc(s.pace.replace(' min/km', '')) + '</span></div>' : '') + '<div><span class="k">Duração total</span><span class="v num">' + s.estMin + ' min</span></div></div>' +
    (pend && s.kind !== 'leve' ? '<p class="note warn">Antes de começar: está com dor, doente, muito cansado ou dormiu mal? Então faça a versão leve ou descanse. Trocar o treino forte nesses dias protege a sua evolução.</p>' : '') +
    (pend ? '<div class="row"><button type="button" class="primary" data-act="reg-sess" data-id="' + s.id + '">Registrar este treino</button>' +
      (s.kind !== 'leve' ? '<button type="button" data-act="lighten" data-id="' + s.id + '">Trocar pela versão leve</button>' : '') +
      (s.lightened ? '<button type="button" data-act="restore" data-id="' + s.id + '">Voltar ao treino original</button>' : '') +
      '<button type="button" data-act="skip" data-id="' + s.id + '">Pulei</button></div>' +
      (moves.length ? fld('mv-' + s.id, 'Mover para outro dia', '<select id="mv-' + s.id + '" data-move="' + s.id + '"><option value="">Manter em ' + C.fmtDate(s.date) + '</option>' + opts(moves) + '</select>') : '')
      : s.activityId ? '<div class="row"><button type="button" data-act="open-act" data-id="' + s.activityId + '">Ver análise</button></div>'
      : '<div class="row"><button type="button" data-act="unskip" data-id="' + s.id + '">Voltar para pendente</button></div>') +
    '</div></details>';
}
function weekStrip() {
  const t = today(), ws = C.mondayOf(t), all = C.allSessions(S.plan);
  let h = '<div class="week" role="list" aria-label="Sua semana">';
  for (let i = 0; i < 7; i++) {
    const d = C.addDays(ws, i), rc = (S.races || []).find(r => r.date === d), s = rc ? { kind: 'prova', title: 'Prova: ' + rc.name } : all.find(x => x.date === d && x.status !== 'pulado' && x.status !== 'prova'), did = S.activities.some(a => a.date === d) || (s && s.status === 'feito');
    h += '<div role="listitem" class="wd' + (s ? ' k-' + s.kind : '') + (d === t ? ' today' : '') + (d < t ? ' past' : '') + (did ? ' did' : '') + '" aria-label="' + C.DOW_LONG[i] + ', ' + (did ? 'treino feito' : s ? s.title : 'sem treino') + '"><span class="l">' + C.DOW[i] + '</span><span class="n num">' + C.fromYmd(d).getDate() + '</span><span class="m">' + (did ? ic(I.check) : s ? '<span class="dot"></span>' : '') + '</span></div>';
  }
  return h + '</div>';
}
function vInicio() {
  if (!S.profile) return '<section class="hero"><span class="eyebrow" style="color:var(--board-muted)">Treinador virtual</span><h1>Um plano para você sair do mesmo ritmo</h1><p>Monto suas semanas, analiso cada treino que você enviar do relógio e digo como fazer o próximo.</p><button type="button" class="primary" data-act="wizard">Começar a entrevista</button></section>' +
    '<section class="panel"><h3>Como funciona</h3><ol class="lane k-outro"><li><span class="lb">Entrevista</span><span>Poucas perguntas sobre sua corrida e sua rotina. Dá para pular o que não quiser informar.</span></li><li><span class="lb">Plano</span><span>Quatro semanas com distância, ritmo e esforço de cada sessão.</span></li><li><span class="lb">Registro</span><span>Depois de correr, envie o arquivo TCX ou GPX do relógio e conte como se sentiu.</span></li><li><span class="lb">Análise</span><span>Vejo o que foi bem, o que ajustar e oriento o treino seguinte.</span></li></ol></section>' +
    '<p class="small muted">Sou um assistente virtual baseado em princípios gerais de treinamento de corrida. Não sou um treinador humano nem represento qualquer treinador ou assessoria.</p>' + DISCLAIMER;
  const t = today(), n = C.nextSession(S.plan, t), acts = sortActs(), ws = C.mondayOf(t), we = C.addDays(ws, 7), nr = upcomingRaces()[0], raceFirst = nr && (!n || nr.date <= n.date);
  const wkActs = acts.filter(a => a.date >= ws && a.date < we), wkSess = C.allSessions(S.plan).filter(s => s.date >= ws && s.date < we);
  let h = '<div class="stack tight"><span class="eyebrow">' + C.fmtDate(t) + '</span><h1>' + (n && n.date === t ? 'Hoje tem treino' : n ? 'Próximo treino ' + (C.daysBetween(t, n.date) === 1 ? 'amanhã' : C.DOW_LONG[C.weekdayIdx(n.date)]) : 'Sem treino pendente') + '</h1></div>' + weekStrip();
  const pend = pending(), idle = idleDays();
  if (pend.length) h += '<div class="note warn"><strong>' + pend.length + (pend.length > 1 ? ' pessoas pediram acesso' : ' pessoa pediu acesso') + '</strong>' + esc(pend.slice(0, 3).map(x => x.email).join(', ')) + (pend.length > 3 ? ' e mais ' + (pend.length - 3) : '') + '<div class="row"><button type="button" data-go="perfil">Ver e liberar</button></div></div>';
  if (idle >= 14 && !(S.plan && S.plan.paused)) h += '<div class="note warn"><strong>Faz ' + idle + ' dias sem treino registrado</strong>Se você ficou parada por lesão, doença ou viagem, não siga de onde parou. Recomece com a entrevista atualizada e um plano de retorno, só com corridas leves nas primeiras semanas.<div class="row"><button type="button" class="primary" data-go="recomecar">Recomeçar</button></div></div>';
  if (S.plan && S.plan.paused) h += '<div class="note warn"><strong>Plano pausado</strong>Retome quando estiver pronto. A volta começa com uma semana leve.<div class="row"><button type="button" data-act="resume">Retomar plano</button></div></div>';
  else if (C.planEnded(S.plan, t) && idle >= 14) { /* o aviso de recomeço acima já cobre este caso */ }
  else if (C.planEnded(S.plan, t)) { const rv = C.blockReview(S, t); h += '<div class="note good"><strong>Bloco de 4 semanas concluído</strong>' + esc(rv.why) + '<div class="row"><button type="button" class="primary" data-act="new-block">Gerar próximo bloco</button></div></div>'; }
  else if (raceFirst) h += raceHtml(nr, true);
  else if (n) h += sessHtml(n, true);
  if (nr && !raceFirst && C.daysBetween(t, nr.date) <= 45) h += '<p class="note">Prova ' + esc(nr.name) + ' em ' + C.daysBetween(t, nr.date) + ' dias (' + C.fmtDate(nr.date) + ').</p>';
  h += '<section class="stack"><h3>Esta semana</h3><div class="stats"><div><span class="k">Distância</span><span class="v num">' + C.fmt1(wkActs.reduce((s, a) => s + a.distKm, 0)) + '<span class="unit">km</span></span></div>' +
    '<div><span class="k">Treinos registrados</span><span class="v num">' + wkActs.length + '</span></div>' +
    '<div><span class="k">Sessões do plano</span><span class="v num">' + wkSess.filter(s => s.status === 'feito').length + ' de ' + wkSess.length + '</span></div></div></section>';
  const recent = actsSince().slice().sort((a, b) => (a.date + (a.time || '')).localeCompare(b.date + (b.time || ''))), mono = C.monotony(recent), tr = C.trend(C.inPeriod(recent, t, 84));
  if (mono || tr.ok) h += '<section class="panel"><h3>Leitura do treinador</h3>' + (mono ? '<p>' + esc(mono) + '</p>' : '') + (tr.ok ? '<p>' + esc(tr.text) + '</p>' : '') + '</section>';
  const last = acts[acts.length - 1];
  h += last ? '<section class="stack"><h3>Último treino</h3>' + actRow(last) + '</section>'
    : '<p class="note">Nenhum treino registrado ainda. Depois da próxima corrida, toque em Registrar e envie o arquivo do relógio.</p>';
  return h + DISCLAIMER;
}
function actRow(a) {
  return '<button type="button" class="item" data-act="open-act" data-id="' + a.id + '"><span>' + C.fmtDate(a.date) + ' · ' + C.fmtKm(a.distKm) + ' km' + (a.pain && a.pain.has ? ' · dor' : '') + '</span><span><span class="num" style="font-size:19px">' + C.fmtPace(paceA(a)) + '</span><span class="unit">min/km</span></span></button>';
}

/* ---------- Plano ---------- */
function vPlano() {
  if (!S.plan) return '<h1>Plano</h1><p class="note">O plano é criado depois da entrevista inicial.</p><div class="row"><button type="button" class="primary" data-act="wizard">Começar a entrevista</button></div>';
  const t = today(), p = S.plan;
  let h = '<h1>Plano de 4 semanas</h1>';
  if (p.paused) h += '<div class="note warn"><strong>Plano pausado desde ' + C.fmtDM(p.pausedAt) + '</strong>Ao retomar, as sessões são recalculadas a partir de hoje.<div class="row"><button type="button" data-act="resume">Retomar plano</button></div></div>';
  if (C.planEnded(p, t)) { const rv = C.blockReview(S, t); h += '<div class="note ' + (rv.returning ? 'warn' : 'good') + '"><strong>Bloco concluído: ' + rv.done + ' de ' + rv.total + ' sessões feitas</strong>' + esc(rv.why) + '<div class="row">' + (rv.returning ? '<button type="button" class="primary" data-go="recomecar">Recomeçar com nova entrevista</button><button type="button" data-act="new-block">Gerar bloco de retorno</button>' : '<button type="button" class="primary" data-act="new-block">Gerar próximo bloco</button>') + '</div></div>'; }
  const hid = p.hidden || [], tips = p.notes.map((n, i) => ({ k: 'n' + i, t: n, warn: p.conservative && i === 0 })).concat(p.strength ? [{ k: 'str', t: p.strength }] : []);
  h += '<div class="stack">' + tips.filter(x => x.warn || !hid.includes(x.k)).map(x => '<div class="note' + (x.warn ? ' warn' : '') + ' dis"><p>' + esc(x.t) + '</p>' + (x.warn ? '' : '<button type="button" class="x" data-act="hide-note" data-id="' + x.k + '" aria-label="Ocultar este aviso" title="Ocultar">' + ic(I.x) + '</button>') + '</div>').join('') + '</div>';
  const up = upcomingRaces();
  h += '<section class="stack"><h3>Provas</h3>' + (up.length ? up.map(r => '<div class="row" style="justify-content:space-between"><span>' + C.fmtDate(r.date) + ' · <strong>' + esc(r.name) + '</strong> · ' + C.fmtKm(r.distKm) + ' km</span><button type="button" class="link" data-act="del-race" data-id="' + r.id + '">Remover</button></div>').join('') :
    '<p class="small muted">Vai correr uma prova? Adicione aqui: o treino daquele dia sai do plano e os treinos fortes perto dela viram leves.</p>') +
    '<details class="sess plain"><summary><strong>Adicionar prova</strong><span class="chev">' + ic(I.chev) + '</span></summary><form id="race" class="body" novalidate><div class="grid2">' +
    fld('r-name', 'Nome da prova', inp('r-name', '', 'placeholder="ex.: Corrida de São Carlos"')) + fld('r-date', 'Data', inp('r-date', '', 'type="date" min="' + t + '"')) +
    fld('r-dist', 'Distância', inp('r-dist', '', 'inputmode="decimal" placeholder="5"'), '(km)') + fld('r-goal', 'Meta de tempo', inp('r-goal', '', 'placeholder="ex.: 30:00"'), '(opcional)') + '</div>' +
    '<p id="r-err" class="note crit" hidden></p><div class="row"><button type="submit" class="primary">Adicionar prova</button></div></form></details></section>';
  p.weeks.forEach(w => {
    const we = C.addDays(w.start, 6), items = w.sessions.filter(s => s.status !== 'prova').map(s => ({ d: s.date, h: sessHtml(s, false) }))
      .concat((S.races || []).filter(r => r.date >= w.start && r.date <= we).map(r => ({ d: r.date, h: raceHtml(r, false) }))).sort((a, b) => a.d.localeCompare(b.d));
    h += '<section class="stack"><div class="stack tight"><h3>Semana ' + w.n + ' · ' + C.fmtDM(w.start) + ' a ' + C.fmtDM(we) + '</h3><p class="small">' + esc(w.focus) + '</p></div>' +
      (items.length ? items.map(x => x.h).join('') : '<p class="small muted">Sem sessões restantes nesta semana.</p>') + '</section>';
  });
  h += '<section class="panel"><h2>Ajustar o plano</h2><p class="small muted">O plano é uma sugestão. Mude os dias, troque por versões leves ou pause quando houver dor, doença, viagem ou cansaço. Treino perdido não precisa ser reposto.</p>' +
    fld('pl-str', 'Fortalecimento por semana', '<select id="pl-str">' + opts(STR_OPTS, String(Number(S.profile && S.profile.strength) || 0)) + '</select>') + '<div class="row">' +
    (p.paused ? '' : '<button type="button" data-act="pause">Pausar plano</button>') + '<button type="button" data-go="recomecar">Recomeçar depois de uma pausa</button><button type="button" data-act="regen">Refazer plano a partir de hoje</button><button type="button" data-act="wizard">Rever minhas respostas</button>' + (tips.some(x => !x.warn && hid.includes(x.k)) ? '<button type="button" data-act="show-notes">Mostrar avisos ocultos</button>' : '') + '</div></section>';
  return h + DISCLAIMER;
}

/* ---------- Perfil e entrevista ---------- */
const WSTEPS = ['Sua corrida hoje', 'Objetivo', 'Rotina', 'Saúde e recuperação', 'Relógio e dados'];
function wiz(k) { return ui.wizard[k]; }
function wizardStep() {
  const s = ui.step, pf = (id, k, attrs) => inp(id, wiz(k), 'data-p="' + k + '" ' + (attrs || '')), ps = (id, k, list) => sel(id, list, wiz(k), 'data-p="' + k + '"');
  let b = '';
  if (s === 0) b = '<p class="small muted">' + (ui.restart ? 'Depois de uma pausa, informe o que você consegue correr hoje, não o que corria antes. Se ainda não sabe, deixe distância e ritmo em branco: o primeiro bloco usa só o esforço.' : Store.guest || !S.profile ? 'Informe como você corre hoje. Se não souber algum valor, deixe em branco.' : 'Ajuste o que tiver mudado.') + '</p><div class="grid2">' +
    fld('p-exp', 'Há quanto tempo corre?', ps('p-exp', 'experience', [['', 'Prefiro não dizer'], ['<3m', 'Menos de 3 meses'], ['3-12m', 'De 3 a 12 meses'], ['1-3a', 'De 1 a 3 anos'], ['>3a', 'Mais de 3 anos']])) +
    fld('p-rpw', 'Corridas por semana hoje', pf('p-rpw', 'runsPerWeek', 'inputmode="numeric" placeholder="ex.: 3"')) +
    fld('p-dist', 'Distância típica de um treino', pf('p-dist', 'typDist', 'inputmode="decimal"'), '(km)') +
    fld('p-pace', 'Ritmo típico', pf('p-pace', 'typPace', 'placeholder="6:30"'), '(min:seg por km)') +
    fld('p-best', 'Melhor 5 km recente', pf('p-best', 'best5k', 'placeholder="ex.: 31:40"'), '(opcional, em esforço de prova)') +
    fld('p-bestd', 'Quando foi?', pf('p-bestd', 'best5kDate', 'type="date"'), '(opcional)') + '</div>';
  if (s === 1) b = fld('p-goal', 'Objetivo principal', ps('p-goal', 'goal', [['5k', 'Melhorar meu tempo nos 5 km'], ['10k', 'Preparar 10 km'], ['regularidade', 'Correr com regularidade'], ['outro', 'Outro']])) +
    fld('p-goalt', 'Quer detalhar?', pf('p-goalt', 'goalText', 'placeholder="ex.: baixar de 32 para 29 min"'), '(opcional)') +
    fld('p-race', 'Data da prova', pf('p-race', 'raceDate', 'type="date"'), '(se houver)') +
    '<p class="note">Não prometo uma marca em uma data. O plano busca as condições para você evoluir; o resultado depende de constância, recuperação e do dia.</p>';
  if (s === 2) b = '<div class="stack"><span class="small" style="font-weight:600">Em quais dias você pode correr?</span><div class="days">' + C.DOW.map((d, i) => '<label for="p-d' + i + '"><input type="checkbox" id="p-d' + i + '" data-p="days" value="' + i + '"' + ((wiz('days') || []).map(Number).includes(i) ? ' checked' : '') + '>' + d + '</label>').join('') + '</div>' +
    '<p class="small muted">Para evoluir nos 5 km, 3 ou 4 dias costumam funcionar bem, de preferência alternados.</p></div><div class="grid2">' +
    fld('p-per', 'Horário preferido', ps('p-per', 'period', [['', 'Tanto faz'], ['manha', 'Manhã'], ['tarde', 'Tarde'], ['noite', 'Noite']])) +
    fld('p-terr', 'Onde costuma correr?', ps('p-terr', 'terrain', [['', 'Varia'], ['asfalto', 'Rua ou asfalto'], ['parque', 'Parque ou terra'], ['esteira', 'Esteira'], ['pista', 'Pista']])) +
    fld('p-presc', 'Como prefere os treinos?', ps('p-presc', 'prescription', [['distancia', 'Por distância (km e metros)'], ['tempo', 'Por tempo (minutos)']])) +
    fld('p-maxwd', 'Tempo máximo em dia de semana', pf('p-maxwd', 'maxWeekday', 'inputmode="numeric" placeholder="ex.: 40"'), '(min, com aquecimento; opcional)') +
    fld('p-str', 'Fortalecimento por semana', ps('p-str', 'strength', STR_OPTS)) + '</div>';
  if (s === 3) b = '<p class="note">Estas respostas são opcionais. Elas servem só para deixar o plano mais prudente quando necessário e ficam guardadas apenas nos seus dados.</p><div class="grid2">' +
    fld('p-age', 'Faixa etária', ps('p-age', 'age', [['', 'Prefiro não dizer'], ['<30', 'Até 29'], ['30-39', '30 a 39'], ['40-49', '40 a 49'], ['50-59', '50 a 59'], ['60+', '60 ou mais']])) +
    fld('p-pain', 'Tem dor ou lesão agora?', ps('p-pain', 'pain', [['nao', 'Não'], ['sim', 'Sim']])) +
    fld('p-health', 'Alguma condição de saúde ou restrição médica para exercício?', ps('p-health', 'health', [['nao', 'Não'], ['sim', 'Sim'], ['', 'Prefiro não dizer']])) +
    fld('p-sleep', 'Como anda o sono?', ps('p-sleep', 'sleep', [['', 'Prefiro não dizer'], ['bom', 'Bom'], ['regular', 'Regular'], ['ruim', 'Ruim']])) +
    fld('p-stress', 'Nível de estresse', ps('p-stress', 'stress', [['', 'Prefiro não dizer'], ['baixo', 'Baixo'], ['medio', 'Médio'], ['alto', 'Alto']])) +
    fld('p-hrmax', 'FC máxima medida', pf('p-hrmax', 'hrMax', 'inputmode="numeric" placeholder="ex.: 186"'), '(opcional; não use 220 menos idade)') + '</div>' +
    fld('p-paint', 'Histórico de lesões que queira registrar', pf('p-paint', 'painText'), '(opcional)') +
    '<p class="small muted">Se você respondeu "sim" para dor ou condição de saúde, o plano terá só corridas leves, e o melhor passo é conversar com um profissional de saúde antes de intensificar.</p>';
  if (s === 4) b = fld('p-watch', 'Relógio ou aplicativo que você usa', pf('p-watch', 'watch')) +
    '<div class="note"><strong>Onde ficam seus dados</strong>' + (Supa.cfg ? 'Na nuvem, protegidos pelo seu login. Só você tem acesso, em qualquer aparelho em que entrar com a sua conta.' : Store.cloud ? 'Na área privada da sua conta, ligada a esta página. Só você tem acesso, em qualquer aparelho em que abrir o link.' : 'Somente neste navegador. Se você limpar os dados do navegador, eles se perdem; faça backup em Perfil.') +
    ' Os arquivos de treino são lidos no seu aparelho. O trajeto de GPS é usado só para calcular a distância e não é guardado. Nada é enviado a serviços de IA.</div>';
  return '<h1>Entrevista</h1><p class="small muted">Passo ' + (s + 1) + ' de ' + WSTEPS.length + '</p><form id="wz" class="panel" novalidate><fieldset><legend>' + WSTEPS[s] + '</legend>' + b + '</fieldset><p id="wz-err" class="note crit" hidden></p><div class="row">' +
    (s > 0 ? '<button type="button" data-act="wz-back">Voltar</button>' : '<button type="button" data-act="wz-cancel">Cancelar</button>') +
    '<button type="submit" class="primary">' + (s === WSTEPS.length - 1 ? (S.plan ? 'Salvar e refazer o plano' : 'Criar meu plano') : 'Continuar') + '</button></div></form>';
}
function wzCollect() {
  const w = ui.wizard, days = $$('[data-p="days"]');
  if (days.length) w.days = days.filter(e => e.checked).map(e => Number(e.value));
  $$('[data-p]').forEach(e => { if (e.dataset.p !== 'days') w[e.dataset.p] = e.value.trim(); });
}
function vPerfil() {
  if (ui.wizard) return wizardStep();
  const p = S.profile;
  let h = '<h1>Perfil</h1>';
  if (Supa.cfg && Supa.ses) h += '<section class="panel"><h3>Conta</h3><div class="row" style="justify-content:space-between"><span style="overflow-wrap:anywhere;min-width:0">' + esc(Supa.ses.email || '') + '</span><button type="button" data-act="logout">Sair</button></div></section>' + (Acc.cur && Acc.cur.admin ? vAdmin() : '');
  if (!p) h += '<p class="note">Você ainda não fez a entrevista.</p><div class="row"><button type="button" class="primary" data-act="wizard">Começar a entrevista</button></div>';
  else {
    const z = C.zones(p), goal = { '5k': 'Melhorar os 5 km', '10k': 'Preparar 10 km', regularidade: 'Correr com regularidade', outro: 'Outro' }[p.goal] || '–';
    h += '<section class="panel"><h2>Suas respostas</h2><dl class="steps"><dt>Objetivo</dt><dd>' + esc(goal + (p.goalText ? ' (' + p.goalText + ')' : '')) + '</dd><dt>Dias</dt><dd>' + esc((p.days || []).map(d => C.DOW[d]).join(', ') || '–') + '</dd>' +
      '<dt>Referência</dt><dd>' + esc((p.typDist || '–') + ' km a ' + (p.typPace || '–') + ' min/km' + (p.best5k ? '; melhor 5 km ' + p.best5k : '')) + '</dd>' + (p.watch ? '<dt>Relógio</dt><dd>' + esc(p.watch) + '</dd>' : '') + '</dl>' +
      (z ? '<h3>Ritmos estimados (com base ' + esc(z.basis) + ')</h3><dl class="steps"><dt>Leve</dt><dd class="num">' + C.fmtZone(z.easy) + '</dd><dt>Limiar</dt><dd class="num">' + C.fmtZone(z.tempo) + '</dd><dt>Intervalado</dt><dd class="num">' + C.fmtZone(z.interval) + '</dd></dl><p class="small muted">São estimativas, não certezas. Calor, subidas e cansaço mudam o esforço.</p>' : '') +
      '<div class="row"><button type="button" data-act="wizard">Editar respostas</button></div></section>';
  }
  if (p) {
    const c = C.calibrate(actsSince(), today());
    h += '<section class="panel"><h2>Calibrar ritmos pelos meus treinos</h2>' + (c.ok
      ? '<p class="small">Analisei ' + c.n + ' treinos de 3 km ou mais ' + (p.since ? 'desde o seu recomeço em ' + C.fmtDM(p.since) : 'das últimas 12 semanas') + ': do mais rápido (' + C.fmtPace(c.fastest) + ') ao mais lento (' + C.fmtPace(c.slowest) + '), com mediana de ' + C.fmtPace(c.med) + ' min/km.</p><p class="small">' + esc(c.text) + '</p>' +
        '<dl class="steps"><dt>Leve</dt><dd class="num">' + C.fmtZone(c.zones.easy) + '</dd><dt>Limiar</dt><dd class="num">' + C.fmtZone(c.zones.tempo) + '</dd><dt>Intervalado</dt><dd class="num">' + C.fmtZone(c.zones.interval) + '</dd></dl>' +
        '<p class="small muted">A faixa leve fica de propósito mais lenta que o seu ritmo habitual. É uma estimativa: o esforço percebido continua valendo mais que o relógio.</p>'
      : '<p class="small muted">' + esc(c.text) + ' Em Registrar, selecione vários arquivos antigos de uma vez para importá-los.</p>') +
      '<div class="row">' + (c.ok ? '<button type="button" class="primary" data-act="calib-on">' + (p.calib ? 'Recalcular e usar' : 'Usar estes ritmos no plano') + '</button>' : '<button type="button" data-go="registrar">Importar treinos antigos</button>') +
      (p.calib ? '<button type="button" data-act="calib-off">Voltar aos ritmos da entrevista</button>' : '') + '</div></section>';
  }
  h += '<section class="panel"><h2>Privacidade e dados</h2><p class="small">' + (Supa.cfg ? 'Seus dados ficam num banco de dados na nuvem (Supabase), protegidos pelo seu login, e uma cópia neste navegador. Cada conta só consegue ler e alterar os próprios dados.' : Store.cloud ? 'Seus dados ficam na área privada da sua conta, ligada a esta página, e uma cópia neste navegador. Ninguém mais tem acesso a eles.' : 'Seus dados ficam somente neste navegador. Limpar os dados do navegador apaga tudo, então faça backup de vez em quando.') +
    (Supa.cfg ? ' Nada é enviado a serviços de IA.' : ' Nada é enviado a terceiros nem a serviços de IA.') + ' Dos arquivos de treino guardo apenas os números do resumo e as parciais, não o trajeto.</p>' +
    '<div class="row"><button type="button" data-act="export">Baixar backup</button><button type="button" data-act="export-copy">Copiar backup</button><label class="btn" for="bk-file" style="flex-direction:row">Restaurar backup</label><input type="file" id="bk-file" hidden></div>' +
    '<textarea id="bk-text" readonly hidden aria-label="Backup em texto"></textarea>' +
    '<div class="row"><button type="button" class="danger" data-act="wipe">Apagar todos os meus dados</button></div></section>';
  return h + DISCLAIMER + '<p class="small muted">Versão 18</p>';
}

/* ---------- Registrar ---------- */
function vRegistrar() {
  const r = ui.reg || (ui.reg = {}), im = r.imp, t = today();
  if (r.multi) {
    const m = r.multi, dups = m.rejected.filter(x => x.dup), bad = m.rejected.filter(x => !x.dup);
    return '<h1>Importar treinos antigos</h1><div class="panel"><p><strong>' + m.activities.length + '</strong> treino(s) novo(s) em ' + esc(r.fileName) + '.</p>' +
      (m.activities.length ? '<div class="scroll"><table><thead><tr><th>Data</th><th>Distância</th><th>Duração</th><th>Ritmo</th></tr></thead><tbody>' + m.activities.map(a => '<tr><td>' + C.fmtDM(a.date) + '/' + a.date.slice(0, 4) + '</td><td>' + C.fmtKm(a.distKm) + ' km</td><td>' + C.fmtDur(a.durSec) + '</td><td>' + C.fmtPace((a.movingSec || a.durSec) / a.distKm) + '</td></tr>').join('') + '</tbody></table></div>' : '') +
      (dups.length ? '<div class="note good"><strong>' + dups.length + ' treino(s) já estavam registrados e não foram duplicados</strong>' + ul(dups.map(x => x.label + ': ' + x.reason)) + '<div class="row"><button type="button" data-go="evolucao">Ver em Evolução</button><button type="button" data-go="perfil">Calibrar ritmos em Perfil</button></div></div>' : '') +
      (bad.length ? '<div class="note warn"><strong>' + bad.length + ' item(ns) não puderam ser importados</strong>' + ul(bad.map(x => (x.label || 'Linha ' + x.line) + ': ' + x.reason)) + '</div>' : '') + (m.warnings.length ? '<div class="note">' + ul(m.warnings) + '</div>' : '') +
      '<p class="small muted">Treinos importados em lista entram sem as respostas de como você se sentiu, então a análise deles é limitada.</p><div class="row">' + (m.activities.length ? '<button type="button" class="primary" data-act="save-multi">Salvar ' + m.activities.length + ' treino(s)</button>' : '') + '<button type="button" data-act="reg-reset">Cancelar</button></div></div>';
  }
  const ref = im && im.date ? im.date : t;
  const near = d => Math.abs(C.daysBetween(d, ref)) <= 4, byNear = (a, b) => Math.abs(C.daysBetween(a.date, ref)) - Math.abs(C.daysBetween(b.date, ref));
  const cands = C.allSessions(S.plan).filter(s => s.status === 'pendente' && near(s.date)).sort(byNear), rcands = (S.races || []).filter(x => !x.activityId && near(x.date)).sort(byNear);
  if (r.raceId && !rcands.some(x => x.id === r.raceId) && raceById(r.raceId)) rcands.unshift(raceById(r.raceId));
  const pick = r.link || (r.sessionId ? 's:' + r.sessionId : r.raceId ? 'r:' + r.raceId : !cands.length && !rcands.length ? 'x' : ''), ss = pick[0] === 's' ? sessById(pick.slice(2)) : null;
  const radio = (val, label) => '<label class="check" for="lk-' + val.replace(':', '-') + '"><input type="radio" name="f-link" id="lk-' + val.replace(':', '-') + '" value="' + val + '"' + (pick === val ? ' checked' : '') + '><span>' + label + '</span></label>';
  const linkHtml = '<fieldset class="stack tight" id="f-linkset"><legend style="font-size:14px">Este treino é…</legend>' +
    cands.map(x => radio('s:' + x.id, '<strong>Sessão do plano</strong> <span class="muted">' + C.fmtDate(x.date) + ' · ' + esc(x.title) + '</span>')).join('') +
    rcands.map(x => radio('r:' + x.id, '<strong>Prova</strong> <span class="muted">' + C.fmtDate(x.date) + ' · ' + esc(x.name) + '</span>')).join('') +
    radio('x', '<strong>Treino extra, fora do plano</strong> <span class="muted">a sessão prevista continua pendente</span>') + '</fieldset>';
  const v = { date: im ? im.date : t, time: im ? im.time : '', dist: im ? im.distKm.toFixed(2).replace('.', ',') : '', dur: im && isFinite(im.durSec) ? C.fmtDur(im.durSec) : '', hr: im && im.hrAvg || '', hrx: im && im.hrMax || '' };
  let h = '<h1>Registrar treino</h1>';
  h += '<section class="panel"><h2>Importar do relógio</h2>' +
    '<input class="vh" type="file" id="f-file" multiple><label class="drop" for="f-file">' + ic(I.up) + '<strong>Enviar arquivo do relógio</strong><span class="small muted">TCX, GPX ou CSV. Selecione vários de uma vez para trazer treinos antigos.</span></label>' +
    (r.error ? '<p class="note crit"><strong>Não consegui ler o arquivo</strong>' + esc(r.error) + ' Seus dados salvos não foram alterados.</p>' : '') +
    (im ? '<div class="note good"><strong>' + esc(r.fileName) + ' (' + im.format + ') lido</strong>Confira os dados abaixo antes de salvar.</div><div class="grid2"><div><h3>Encontrado</h3>' + ul(im.found) + '</div>' + (im.missing.length ? '<div><h3>Não disponível no arquivo</h3>' + ul(im.missing) + '</div>' : '') + '</div>' +
      (im.warnings.length ? '<div class="note warn"><strong>Limitações desta importação</strong>' + ul(im.warnings) + '</div>' : '') : '') +
    '<p class="small muted">O arquivo é lido aqui no seu aparelho e não é enviado a nenhum serviço. Prefira TCX: ele traz a distância e o tempo exatos do relógio.</p></section>';
  h += '<form id="f" class="panel" novalidate><fieldset id="f-a"><legend>' + (im ? 'Revise os dados' : 'Ou preencha manualmente') + '</legend><div class="grid2">' +
    fld('f-date', 'Data', inp('f-date', v.date, 'type="date"')) + fld('f-time', 'Hora', inp('f-time', v.time, 'type="time"'), '(opcional)') +
    fld('f-dist', 'Distância', inp('f-dist', v.dist, 'inputmode="decimal" placeholder="5,00"'), '(km)') + fld('f-dur', 'Tempo de corrida', inp('f-dur', v.dur, 'placeholder="32:30"'), '(min:seg)') +
    fld('f-hr', 'FC média', inp('f-hr', v.hr, 'inputmode="numeric"'), '(bpm)') + fld('f-hrx', 'FC máxima', inp('f-hrx', v.hrx, 'inputmode="numeric"'), '(bpm)') + '</div>' +
    '<p class="small">Ritmo calculado (duração ÷ distância): <output id="f-pace" class="num">–</output></p><div class="grid2">' +
    '</div>' + linkHtml + '<div class="grid2">' +
    fld('f-type', 'Tipo de treino', sel('f-type', [['leve', 'Corrida leve'], ['longo', 'Corrida longa'], ['qualidade', 'Intensidade (tiros, fartlek, limiar)'], ['prova', 'Prova ou teste'], ['outro', 'Outro']], ss ? ss.kind : pick[0] === 'r' ? 'prova' : 'leve')) +
    fld('f-terr', 'Terreno', sel('f-terr', [['', 'Não informar'], ['asfalto', 'Rua ou asfalto'], ['parque', 'Parque ou terra'], ['esteira', 'Esteira'], ['pista', 'Pista']], S.profile && S.profile.terrain || '')) + '</div>' +
    (im && im.splits.length ? '<h3>Parciais do arquivo</h3>' + splitsTable(im.splits)
      : fld('f-splits', 'Parciais por km', '<textarea id="f-splits" placeholder="6:25&#10;6:31&#10;6:40"></textarea>', '(opcional; uma por linha, em min:seg)')) +
    fld('f-notes', 'Observações', inp('f-notes', ''), '(opcional)') +
    '<p id="f-err" class="note crit" hidden></p><div class="row"><button type="button" class="primary" data-act="reg-next">Continuar</button>' + (im || r.error ? '<button type="button" data-act="reg-reset">Descartar arquivo</button>' : '') + '</div></fieldset>' +
    '<fieldset id="f-b" hidden><legend>Como foi o treino?</legend><p id="f-warn" class="note warn" hidden></p>' +
    fld('f-rpe', 'Esforço percebido: <output id="f-rpe-o">5</output> de 10', '<input type="range" id="f-rpe" min="1" max="10" step="1" value="5"><span class="scale"><span>1 muito leve</span><span>5 firme</span><span>10 máximo</span></span>') + '<div class="grid2">' +
    fld('f-feel', 'Como se sentiu durante?', sel('f-feel', [['', 'Não informar'], ['muito bem', 'Muito bem, sobrou'], ['bem', 'Bem'], ['normal', 'Normal'], ['dificil', 'Difícil'], ['muito dificil', 'Muito difícil']], '')) +
    fld('f-done', 'Fez como planejado?', sel('f-done', [['sim', 'Sim'], ['parcial', 'Em parte'], ['nao', 'Não consegui'], ['', 'Não tinha plano']], ss ? 'sim' : '')) +
    fld('f-sleep', 'Sono na noite anterior', sel('f-sleep', [['', 'Não informar'], ['bom', 'Bom'], ['regular', 'Regular'], ['ruim', 'Ruim']], '')) +
    fld('f-disp', 'Disposição hoje', sel('f-disp', [['', 'Não informar'], ['alta', 'Alta'], ['normal', 'Normal'], ['baixa', 'Baixa']], '')) +
    fld('f-pain', 'Sentiu dor durante ou depois?', sel('f-pain', [['nao', 'Não'], ['sim', 'Sim']], 'nao')) + '</div>' +
    '<div id="f-painbox" class="stack" hidden><div class="grid2">' + fld('f-pwhere', 'Onde?', inp('f-pwhere', '', 'placeholder="ex.: joelho direito"')) +
    fld('f-pwhen', 'Quando?', sel('f-pwhen', [['durante', 'Durante a corrida'], ['depois', 'Depois'], ['ambos', 'Durante e depois']], 'durante')) + '</div>' +
    fld('f-pint', 'Intensidade da dor: <output id="f-pint-o">3</output> de 10', '<input type="range" id="f-pint" min="1" max="10" step="1" value="3">') +
    chk('f-pnew', 'É uma dor nova', false) + chk('f-pworse', 'Piora enquanto corro', false) + chk('f-pgait', 'Mudou meu jeito de correr (mancar, encurtar o passo)', false) + chk('f-ppersist', 'Continua depois do treino', false) + '</div>' +
    '<div class="stack"><span class="small" style="font-weight:600">Teve algum destes sintomas?</span>' + ['dor no peito', 'tontura ou desmaio', 'falta de ar fora do normal', 'palpitações'].map((x, i) => chk('f-flag' + i, x[0].toUpperCase() + x.slice(1), false, 'data-flag="' + x + '"')).join('') + '</div>' +
    '<div class="stack"><span class="small" style="font-weight:600">Algo afetou o treino?</span><div class="grid2">' + ['calor', 'subidas', 'vento', 'estresse', 'pausas no percurso', 'terreno ruim'].map((x, i) => chk('f-cond' + i, x[0].toUpperCase() + x.slice(1), false, 'data-cond="' + x + '"')).join('') + '</div></div>' +
    '<div class="row"><button type="submit" class="primary">Salvar e analisar</button><button type="button" data-act="reg-back">Voltar</button></div></fieldset></form>';
  return h;
}
function splitsTable(sp) {
  const mx = Math.max(...sp.map(s => s.sec / s.km)), mn = Math.min(...sp.map(s => s.sec / s.km));
  let km = 0;
  return '<div class="scroll"><table><thead><tr><th>Km</th><th>Ritmo</th><th style="width:45%"></th>' + (sp.some(s => s.hr) ? '<th>FC</th>' : '') + '</tr></thead><tbody>' + sp.map(s => {
    km += s.km; const p = s.sec / s.km, w = mx > mn ? 100 - (p - mn) / (mx - mn) * 60 : 70;
    return '<tr><td>' + (s.partial ? C.fmt1(km) : Math.round(km)) + '</td><td class="num">' + C.fmtPace(p) + '</td><td><div class="bar" style="width:' + Math.round(w) + '%"></div></td>' + (sp.some(x => x.hr) ? '<td>' + (s.hr || '–') + '</td>' : '') + '</tr>';
  }).join('') + '</tbody></table></div>';
}
function readForm() {
  const g = id => { const e = $('#' + id); return e ? e.value.trim() : ''; }, n = id => { const x = C.parseNum(g(id)); return isFinite(x) ? x : null; }, im = ui.reg && ui.reg.imp;
  const a = { date: g('f-date'), time: g('f-time'), distKm: C.parseNum(g('f-dist')), durSec: C.parseDur(g('f-dur')), hrAvg: n('f-hr'), hrMax: n('f-hrx'), type: g('f-type'), terrain: g('f-terr'), notes: g('f-notes'), sessionId: null, source: im ? im.format.toLowerCase() : 'manual' };
  const v = C.validate(a); a.splits = []; a.movingSec = a.durSec; a.pausedSec = 0;
  const lk = $('input[name=f-link]:checked'), lv = lk ? lk.value : '';
  if (!lv) v.errors.push('Diga se este treino é a sessão do plano, uma prova ou um treino extra.');
  else if (lv[0] === 's') a.sessionId = lv.slice(2); else if (lv[0] === 'r') a.raceId = lv.slice(2); else a.extra = true;
  if (im) {
    const same = Math.abs(a.distKm - im.distKm) < 0.011 && Math.abs(a.durSec - im.durSec) < 1.5;
    if (same) { a.splits = im.splits; a.movingSec = im.movingSec; a.pausedSec = im.pausedSec; }
    else { a.splits = im.splits; a.edited = true; v.warnings.push('Você corrigiu distância ou duração: os totais passam a ser os que você digitou. As parciais continuam sendo as calculadas pelo GPS do arquivo e podem não somar exatamente o total.'); }
    a.elevGain = im.elevGain; a.cadence = im.cadence;
  } else {
    g('f-splits').split('\n').map(x => x.trim()).filter(Boolean).forEach((line, i) => { const s = C.parsePace(line); if (s > 0) a.splits.push({ km: 1, sec: s }); else v.errors.push('Parcial ' + (i + 1) + ' ("' + line + '") não está no formato min:seg.'); });
    if (a.splits.length && a.distKm > 0 && a.splits.length > Math.ceil(a.distKm)) v.errors.push('Há mais parciais (' + a.splits.length + ') do que quilômetros no treino.');
  }
  return { a, v };
}
function readFeedback(a) {
  const g = id => $('#' + id).value, c = id => $('#' + id).checked;
  a.rpe = Number(g('f-rpe')); a.feel = g('f-feel'); a.done = g('f-done'); a.sleep = g('f-sleep'); a.disp = g('f-disp');
  a.pain = g('f-pain') === 'sim' ? { has: true, where: g('f-pwhere').trim(), when: g('f-pwhen'), intensity: Number(g('f-pint')), isNew: c('f-pnew'), worse: c('f-pworse'), gait: c('f-pgait'), persist: c('f-ppersist') } : { has: false };
  a.flags = $$('[data-flag]').filter(e => e.checked).map(e => e.dataset.flag);
  a.conditions = $$('[data-cond]').filter(e => e.checked).map(e => e.dataset.cond);
  return a;
}
function addActivity(a) {
  a.id = 'a' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6); a.createdAt = Date.now();
  S.activities.push(a);
  const s = a.sessionId && sessById(a.sessionId), rc = a.raceId && raceById(a.raceId);
  if (s) { s.status = 'feito'; s.activityId = a.id; }
  if (rc) rc.activityId = a.id;
  Store.save({ act: a });
  return a;
}

/* ---------- Análise de um treino ---------- */
function vTreino() {
  const a = S.activities.find(x => x.id === ui.actId);
  if (!a) return '<h1>Análise</h1><p class="note">Treino não encontrado.</p>';
  const s = a.sessionId ? sessById(a.sessionId) : null, race = a.raceId ? raceById(a.raceId) : null, r = C.analyze(a, { profile: S.profile, session: s, race, activities: S.profile && S.profile.since && a.date >= S.profile.since ? actsSince() : S.activities }), nx = C.nextAdvice(a, r, S, today());
  const icon = { good: ic(I.check), att: ic(I.alert), nxt: ic(I.next) };
  const sec = (cls, title, items) => (items.length ? '<section class="panel sec ' + cls + '"><h3>' + (icon[cls] || '') + title + '</h3>' + ul(items) + '</section>' : '');
  const tl = C.TYPE_LABEL[a.type] || 'corrida';
  let h = '<div class="stack tight"><span class="eyebrow">' + C.fmtDate(a.date) + (a.time ? ' · ' + a.time : '') + '</span><h1>' + esc(tl[0].toUpperCase() + tl.slice(1)) + '</h1></div>';
  if (r.alert) h += '<div class="note ' + r.alert.level + '"><strong>' + (r.alert.level === 'crit' ? 'Atenção: procure avaliação médica' : 'Atenção') + '</strong>' + esc(r.alert.text) + '</div>';
  h += '<section class="board"><div><span class="num">' + C.fmtPace(paceA(a)) + '</span><span class="u">min/km</span></div><div><span class="num">' + C.fmtKm(a.distKm) + '</span><span class="u">km</span></div><div><span class="num">' + C.fmtDur(a.durSec) + '</span><span class="u">tempo</span></div></section>' +
    '<div class="row">' + (r.good.length ? '<span class="pill ok">' + ic(I.check) + r.good.length + (r.good.length > 1 ? ' acertos' : ' acerto') + '</span>' : '') + (r.attention.length ? '<span class="pill att">' + ic(I.alert) + r.attention.length + (r.attention.length > 1 ? ' pontos de atenção' : ' ponto de atenção') + '</span>' : '') + '</div>';
  h += '<dl class="stats">' + r.summary.slice(3).map(x => '<div><dt>' + x[0] + '</dt><dd class="v num" style="margin:0">' + esc(x[1]) + '</dd></div>').join('') + '</dl>';
  h += sec('good', 'O que foi bem', r.good) + sec('att', 'O que merece atenção', r.attention);
  h += '<section class="panel sec nxt"><h3>' + icon.nxt + 'Próximo treino</h3>' + ul(nx.lines) + ((nx.light || nx.skip) && nx.session ? '<div class="row">' + (nx.light ? '<button type="button" class="primary" data-act="lighten" data-id="' + nx.session.id + '">Trocar pela versão leve</button>' : '') + (nx.skip ? '<button type="button" class="primary" data-act="skip" data-id="' + nx.session.id + '">Marcar próxima sessão como pulada</button>' : '') + '</div>' : '') + '<h3>Para levar deste treino</h3>' + ul(r.next) + '</section>';
  h += sec('', 'Comparação com o planejado e contexto', r.plan);
  if (a.splits && a.splits.length) h += '<section class="panel"><h3>Parciais</h3>' + splitsTable(a.splits) + (r.splits.length ? ul(r.splits) : '') + '</section>'; else h += sec('', 'Parciais', r.splits);
  h += sec('', 'Perguntas para completar a análise', r.questions);
  if (r.limits.length) h += '<section class="stack"><h3>Limites desta análise</h3><div class="small muted">' + ul(r.limits) + '</div></section>';
  if (a.notes) h += '<p class="small muted">Sua observação: ' + esc(a.notes) + '</p>';
  const linkOpts = C.allSessions(S.plan).filter(x => x.status === 'pendente' && Math.abs(C.daysBetween(x.date, a.date)) <= 4).map(x => ['s:' + x.id, 'Sessão de ' + C.fmtDate(x.date) + ': ' + x.title])
    .concat((S.races || []).filter(x => !x.activityId && Math.abs(C.daysBetween(x.date, a.date)) <= 4).map(x => ['r:' + x.id, 'Prova ' + x.name + ' (' + C.fmtDate(x.date) + ')']));
  h += '<section class="panel"><h3>Vínculo com o plano</h3>' + (s ? '<p>Registrado como a sessão <strong>' + esc(s.title) + '</strong> de ' + C.fmtDate(s.date) + '.</p><div class="row"><button type="button" data-act="unlink" data-id="' + a.id + '">Tratar como treino extra</button></div><p class="small muted">A sessão volta a ficar pendente no plano.</p>'
    : race ? '<p>Registrado como a prova <strong>' + esc(race.name) + '</strong>.</p><div class="row"><button type="button" data-act="unlink" data-id="' + a.id + '">Tratar como treino extra</button></div>'
    : '<p>Treino extra, fora do plano. Nenhuma sessão foi marcada como feita.</p>' + (linkOpts.length ? '<div class="row" style="align-items:flex-end">' + fld('lnk-sel', 'Era, na verdade', '<select id="lnk-sel">' + opts(linkOpts) + '</select>') + '<button type="button" data-act="link" data-id="' + a.id + '">Vincular</button></div>' : '')) + '</section>';
  h += '<details class="sess plain"><summary><strong>Corrigir distância e tempo</strong><span class="chev">' + ic(I.chev) + '</span></summary><div class="body"><p class="small muted">Use os valores que o relógio mostra. Eles passam a valer para o ritmo, a análise e os gráficos.</p><div class="grid2">' +
    fld('e-dist', 'Distância', inp('e-dist', a.distKm.toFixed(2).replace('.', ','), 'inputmode="decimal"'), '(km)') + fld('e-dur', 'Tempo de corrida', inp('e-dur', C.fmtDur(a.durSec)), '(min:seg)') + '</div><p id="e-err" class="note crit" hidden></p><div class="row"><button type="button" class="primary" data-act="edit-act" data-id="' + a.id + '">Salvar correção</button></div></div></details>';
  h += '<div class="row"><button type="button" data-go="evolucao">Ver evolução</button><button type="button" class="danger" data-act="del-act" data-id="' + a.id + '">Excluir este treino</button></div>';
  return h + DISCLAIMER;
}

/* ---------- Evolução ---------- */
function vEvolucao() {
  const t = today(), all = sortActs(), acts = C.inPeriod(all, t, ui.period);
  let h = '<h1>Evolução</h1><div class="chips" role="group" aria-label="Período">' + [[28, '4 semanas'], [84, '12 semanas'], [0, 'Tudo']].map(p => '<button type="button" data-period="' + p[0] + '" aria-pressed="' + (ui.period === p[0]) + '">' + p[1] + '</button>').join('') + '</div>';
  if (!all.length) return h + '<div class="panel"><h2>Ainda sem treinos</h2><p>Os gráficos de distância semanal, ritmo e esforço aparecem aqui depois do primeiro registro. A tendência só é calculada a partir de 4 treinos parecidos.</p><div class="row"><button type="button" class="primary" data-go="registrar">Registrar um treino</button></div></div>';
  const km = acts.reduce((s, a) => s + a.distKm, 0), hard = acts.filter(C.isHard).length, pain = acts.filter(a => a.pain && a.pain.has).length;
  const past = C.allSessions(S.plan).filter(s => s.date < t && (!ui.period || C.daysBetween(s.date, t) < ui.period)), done = past.filter(s => s.status === 'feito').length;
  h += '<div class="stats"><div><span class="k">Distância</span><span class="v num">' + C.fmt1(km) + '<span class="unit">km</span></span></div><div><span class="k">Treinos</span><span class="v num">' + acts.length + '</span></div>' +
    '<div><span class="k">Tempo correndo</span><span class="v num">' + C.fmtDur(acts.reduce((s, a) => s + a.durSec, 0)) + '</span></div><div><span class="k">Leves / fortes</span><span class="v num">' + (acts.length - hard) + ' / ' + hard + '</span></div>' +
    '<div><span class="k">Relatos de dor</span><span class="v num">' + pain + '</span></div><div><span class="k">Plano cumprido</span><span class="v num">' + (past.length ? done + ' de ' + past.length : '–') + '</span></div></div>';
  const since = S.profile && S.profile.since, base = since ? acts.filter(a => a.date >= since) : acts, tr = C.trend(base), mono = C.monotony(base);
  h += '<section class="panel"><h3>Tendência</h3>' + (since && base.length < acts.length ? '<p class="small muted">Desde o recomeço em ' + C.fmtDM(since) + ', a tendência considera só os treinos novos. Os anteriores continuam no gráfico e no histórico.</p>' : '') + '<p class="' + (tr.ok ? '' : 'muted') + '">' + esc(tr.text) + '</p>' + (mono ? '<p>' + esc(mono) + '</p>' : '') +
    (acts.length && hard / acts.length > 0.4 && acts.length >= 5 ? '<p>Mais de 40% dos treinos do período foram fortes. A referência usual é manter cerca de 80% leves.</p>' : '') + '</section>';
  const first = all[0].date, wn = ui.period ? ui.period / 7 : Math.min(26, Math.max(4, Math.ceil((C.daysBetween(C.mondayOf(first), t) + 1) / 7))), wk = C.weekly(all, t, wn);
  h += '<section class="panel"><h2>Distância por semana (km)</h2>' + barChart(wk.map(w => ({ label: C.fmtDM(w.start), value: Math.round(w.km * 10) / 10, tip: 'Semana de ' + C.fmtDM(w.start) + ': ' + C.fmt1(w.km) + ' km em ' + w.n + ' treino(s)' })), 'km', 'Distância semanal em quilômetros') +
    tableOf(['Semana de', 'Km', 'Treinos'], wk.map(w => [C.fmtDM(w.start), C.fmt1(w.km), w.n])) + '</section>';
  const list = tr.list && tr.list.length >= 2 ? tr.list : null;
  if (list) h += '<section class="panel"><h2>Ritmo em treinos parecidos (min/km)</h2><p class="small muted">' + list.length + ' sessões de ' + esc(C.TYPE_LABEL[tr.type]) + ' com distância próxima. Mais alto no gráfico é mais rápido.</p>' +
    lineChart(list.map(a => ({ label: C.fmtDM(a.date), value: paceA(a), tip: C.fmtDM(a.date) + ': ' + C.fmtPace(paceA(a)) + ' min/km, ' + C.fmtKm(a.distKm) + ' km' + (a.rpe ? ', esforço ' + a.rpe : '') })), C.fmtPace, 'Ritmo em treinos comparáveis', true) +
    tableOf(['Data', 'Ritmo', 'Km', 'Esforço'], list.map(a => [C.fmtDM(a.date), C.fmtPace(paceA(a)), C.fmtKm(a.distKm), a.rpe || '–'])) + '</section>';
  const rp = acts.filter(a => a.rpe);
  if (rp.length >= 2) h += '<section class="panel"><h2>Esforço percebido (1 a 10)</h2>' + lineChart(rp.map(a => ({ label: C.fmtDM(a.date), value: a.rpe, tip: C.fmtDM(a.date) + ': esforço ' + a.rpe + ' (' + (C.TYPE_LABEL[a.type] || 'corrida') + ')' })), v => String(Math.round(v * 10) / 10).replace('.', ','), 'Esforço percebido por treino', false) + '</section>';
  const five = all.filter(a => a.distKm >= 4.9 && a.distKm <= 5.3).sort((a, b) => paceA(a) - paceA(b))[0], lg = all.slice().sort((a, b) => b.distKm - a.distKm)[0];
  h += '<section class="panel"><h3>Melhores registros</h3><dl class="steps">' + (five ? '<dt>Cerca de 5 km</dt><dd><span class="num">' + C.fmtDur(five.durSec) + '</span> em ' + C.fmtKm(five.distKm) + ' km, ' + C.fmtDM(five.date) + '</dd>' : '') + '<dt>Maior corrida</dt><dd><span class="num">' + C.fmtKm(lg.distKm) + ' km</span>, ' + C.fmtDM(lg.date) + '</dd>' +
    (S.profile && S.profile.best5k ? '<dt>5 km informado</dt><dd class="num">' + esc(S.profile.best5k) + '</dd>' : '') + '</dl><p class="small muted">Calculados a partir dos treinos registrados; treinos leves não são tentativas de recorde.</p></section>';
  h += '<section class="stack"><h3>Histórico</h3>' + acts.slice().reverse().map(actRow).join('') + '</section>';
  return h;
}

/* ---------- Conversar ---------- */
const SUGG = ['Por que meu pace piorou hoje?', 'Como devo correr leve?', 'O que fazer se perdi um treino?', 'Por que estagnei?', 'Qual é meu próximo treino?', 'Estou pronto para 10 km?'];
function vConversar() {
  const c = S.settings.chatHistory;
  let h = '<h1>Conversar</h1>';
  h += c === null ? '<div class="note"><strong>Posso usar seus treinos e seu plano nas respostas?</strong>As respostas são geradas aqui no aparelho, por regras fixas. Nada é enviado a uma IA externa.<div class="row"><button type="button" class="primary" data-act="hist-on">Sim, pode usar</button><button type="button" data-act="hist-off">Não, só respostas gerais</button></div></div>'
    : '<p class="small muted">' + (c ? 'Usando seus treinos e seu plano nas respostas.' : 'Respostas gerais, sem usar seu histórico.') + ' <button type="button" class="link" data-act="' + (c ? 'hist-off' : 'hist-on') + '">' + (c ? 'Parar de usar' : 'Permitir uso') + '</button></p>';
  h += '<div class="msgs" id="msgs">' + (S.chat.length ? S.chat.map(m => '<div class="msg ' + (m.me ? 'me' : 'bot') + '">' + esc(m.text) + (m.used ? '<span class="tag">Resposta com base nos seus registros</span>' : '') + '</div>').join('')
    : '<div class="msg bot">Olá! Tire dúvidas sobre o plano, ritmo leve, treino perdido, estagnação, calor, prova e recuperação. Respondo por regras fixas de treinamento; quando não souber, eu digo.</div>') + '</div>';
  h += '<div class="chips">' + SUGG.map(s => '<button type="button" data-ask="' + esc(s) + '">' + esc(s) + '</button>').join('') + '</div>' +
    '<form id="chat" class="send"><input id="chat-in" placeholder="Escreva sua dúvida" aria-label="Sua dúvida" autocomplete="off"><button type="submit" class="primary">Enviar</button></form>' +
    (S.chat.length ? '<div class="row"><button type="button" class="link" data-act="chat-clear">Limpar conversa</button></div>' : '');
  return h + DISCLAIMER;
}
function ask(q) {
  q = q.trim(); if (!q) return;
  const r = C.reply(q, S, today());
  S.chat.push({ me: true, text: q }, { me: false, text: r.text, used: r.used });
  if (S.chat.length > 120) S.chat = S.chat.slice(-120);
  Store.save(); render();
  const m = $('#msgs'); if (m && m.lastElementChild) m.lastElementChild.scrollIntoView({ block: 'nearest' });
  const i = $('#chat-in'); if (i) i.focus();
}

/* ---------- Entrar (versão com login) ---------- */
function vEntrar() {
  if (ui.newpw) return '<section class="hero"><span class="eyebrow" style="color:var(--board-muted)">Nova senha</span><h1>Escolha uma nova senha</h1></section><form id="newpw" class="panel" novalidate>' + fld('np-pw', 'Nova senha', inp('np-pw', '', 'type="password" autocomplete="new-password"'), '(pelo menos 8 caracteres)') + '<p id="login-msg" class="note" hidden></p><div class="row"><button type="submit" class="primary">Salvar senha e entrar</button></div></form>';
  return '<section class="hero"><span class="eyebrow" style="color:var(--board-muted)">Treinador virtual</span><h1>Um plano para você sair do mesmo ritmo</h1><p>Monto suas semanas, analiso cada treino que você enviar do relógio e digo como fazer o próximo.</p></section>' +
    '<form id="login" class="panel" novalidate><h2>Entre ou crie sua conta</h2><p class="small muted">Com a conta, seus treinos ficam guardados na nuvem e aparecem em qualquer aparelho. É gratuito.</p>' +
    fld('lg-email', 'E-mail', inp('lg-email', ui.email || '', 'type="email" autocomplete="email" inputmode="email"')) + fld('lg-pw', 'Senha', inp('lg-pw', '', 'type="password" autocomplete="current-password"'), '(pelo menos 8 caracteres)') +
    '<p id="login-msg" class="note" hidden></p><div class="row"><button type="submit" class="primary">Entrar</button><button type="button" data-act="signup">Criar conta</button></div><div class="row"><button type="button" class="link" data-act="forgot">Esqueci minha senha</button></div></form>' + DISCLAIMER;
}
function vAcesso() {
  const a = Acc.cur, mail = esc(Supa.ses.email || ''), foot = '<div class="row"><button type="button" class="primary" data-act="recheck">Verificar de novo</button><button type="button" data-act="logout">Sair</button></div>';
  if (!a) return '<section class="hero"><span class="eyebrow" style="color:var(--board-muted)">Acesso</span><h1>Verificando seu acesso</h1><p>' + mail + '</p></section>' + (Acc.err ? '<div class="panel"><p class="note crit">' + esc(Acc.err) + '</p>' + foot + '</div>' : '');
  const exp = a.liberado && a.valido_ate && a.valido_ate < today();
  return '<section class="hero"><span class="eyebrow" style="color:var(--board-muted)">Acesso</span><h1>' + (exp ? 'Seu acesso venceu' : 'Aguardando liberação') + '</h1><p>' + (exp ? 'O período contratado terminou em ' + C.fmtDM(a.valido_ate) + '/' + a.valido_ate.slice(0, 4) + '.' : 'Sua conta foi criada, mas ainda não está liberada para usar o Treinador de Corrida.') + '</p></section>' +
    '<div class="panel"><h2>' + (exp ? 'Para renovar' : 'Como liberar') + '</h2><p>Fale com quem te vendeu o acesso e informe o e-mail desta conta:</p><p class="num" style="font-size:20px;overflow-wrap:anywhere;user-select:all">' + mail + '</p><p class="small muted">Assim que a liberação for feita, toque em "Verificar de novo". Seus dados, se já existirem, continuam guardados.</p><p id="login-msg" class="note" hidden></p>' + foot + '</div>';
}
function vAdmin() {
  const l = ui.adm;
  let h = '<section class="panel"><h2>Administração de acessos</h2>';
  if (!l) return h + '<p class="small muted">' + (ui.admErr ? esc(ui.admErr) : 'Carregando contas…') + '</p><div class="row"><button type="button" data-act="adm-refresh">Atualizar lista</button></div></section>';
  const t = today(), stt = x => (x.admin ? ['ok', 'Administradora'] : !x.liberado ? ['att', 'Aguardando'] : x.valido_ate && x.valido_ate < t ? ['pulado', 'Vencido'] : ['ok', 'Liberado']);
  h += '<p class="small muted">' + l.length + ' conta(s): ' + l.filter(x => !x.admin && !x.liberado).length + ' aguardando liberação. Só contas liberadas conseguem usar o app e guardar dados.</p>';
  h += l.map(x => { const st = stt(x); return '<div class="stack tight" style="border-top:1px solid var(--line);padding-top:12px"><div class="row" style="justify-content:space-between"><strong style="overflow-wrap:anywhere;min-width:0">' + esc(x.email || '(sem e-mail)') + '</strong><span class="pill ' + st[0] + '">' + st[1] + '</span></div>' +
    '<span class="small muted">Conta criada em ' + C.fmtDM(String(x.criado_em).slice(0, 10)) + '/' + String(x.criado_em).slice(0, 4) + '</span>' +
    (x.admin ? '' : '<div class="row" style="align-items:flex-end">' + (x.liberado ? '<button type="button" class="danger" data-act="adm-off" data-id="' + x.user_id + '">Bloquear</button>' : '<button type="button" class="primary" data-act="adm-on" data-id="' + x.user_id + '">Liberar</button>') +
      '<label for="vd-' + x.user_id + '" style="flex:1;min-width:150px"><span>Válido até <span class="hint">(vazio = sem prazo)</span></span><input type="date" id="vd-' + x.user_id + '" data-admdate="' + x.user_id + '" value="' + esc(x.valido_ate || '') + '"></label></div>') + '</div>'; }).join('');
  return h + '<div class="row"><button type="button" data-act="adm-refresh">Atualizar lista</button></div></section>';
}
async function loadAdmin() {
  if (!Supa.cfg || !Acc.cur || !Acc.cur.admin) return;
  try { ui.adm = await Acc.list(); ui.admErr = null; } catch (x) { ui.admErr = x.message; }
  if ((ui.view === 'perfil' && !ui.wizard) || ui.view === 'inicio') render(); else badge();
}
const pending = () => (Acc.cur && Acc.cur.admin && ui.adm ? ui.adm.filter(x => !x.admin && !x.liberado) : []);
function badge() { const b = $('#btn-perfil'); if (b) b.classList.toggle('dot', pending().length > 0); }
function loginMsg(t, cls) { const m = $('#login-msg'); if (!m) return; m.className = 'note ' + (cls || ''); m.textContent = t; m.hidden = false; }
function loginFields() {
  const email = $('#lg-email').value.trim().toLowerCase(), pw = $('#lg-pw').value; ui.email = email;
  if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) { loginMsg('Informe um e-mail válido.', 'crit'); return null; }
  return { email, pw };
}
async function busy(fn) { const bs = $$('#view button'); bs.forEach(b => { b.disabled = true; }); try { await fn(); } catch (x) { loginMsg(x && x.message ? x.message : 'Erro inesperado.', 'crit'); } finally { $$('#view button').forEach(b => { b.disabled = false; }); } }
async function enter() { ui.newpw = false; ui.adm = null; Acc.cur = null; Acc.err = null; Acc.load(); S = Store.loadLocal() || blank(); Store.cloud = false; Store.err = false; ui.view = 'inicio'; render(); window.scrollTo(0, 0); await Store.init(); }

/* ---------- render ---------- */
function render() {
  const out = !!Supa.cfg && (!Supa.ses || !!ui.newpw), gate = !out && !!Supa.cfg && !Acc.ok();
  document.body.classList.toggle('out', out || gate);
  if (out) { $('#view').innerHTML = vEntrar(); return status(); }
  if (gate) { $('#view').innerHTML = vAcesso(); return status(); }
  const f = { inicio: vInicio, plano: vPlano, registrar: vRegistrar, evolucao: vEvolucao, conversar: vConversar, perfil: vPerfil, treino: vTreino, recomecar: vRecomecar }[ui.view] || vInicio;
  $('#view').innerHTML = f();
  $$('nav.tabs button').forEach(b => { if (b.dataset.go === (ui.view === 'treino' ? 'evolucao' : ui.view === 'recomecar' ? 'plano' : ui.view)) b.setAttribute('aria-current', 'page'); else b.removeAttribute('aria-current'); });
  if (ui.view === 'registrar') { updPace(); togglePain(); }
  badge(); status();
}
function updPace() { const o = $('#f-pace'); if (!o) return; const p = C.paceOf(C.parseDur($('#f-dur').value), C.parseNum($('#f-dist').value)); o.textContent = isFinite(p) ? C.fmtPace(p) + ' min/km (' + C.fmt1(3600 / p) + ' km/h)' : '–'; }
function togglePain() { const b = $('#f-painbox'); if (b) b.hidden = $('#f-pain').value !== 'sim'; }
function vRecomecar() {
  if (!S.profile) return '<h1>Recomeçar</h1><p class="note">Você ainda não fez a entrevista.</p><div class="row"><button type="button" class="primary" data-act="wizard">Começar a entrevista</button></div>';
  const n = S.activities.length, idle = idleDays();
  return '<div class="stack tight"><span class="eyebrow">Plano</span><h1>Recomeçar depois de uma pausa</h1></div>' +
    '<p>Use quando ficou um tempo sem correr' + (idle >= 14 ? ' (seu último treino registrado foi há ' + idle + ' dias)' : '') + '. Você refaz a entrevista com a sua situação de agora e recebe um plano de retorno de 4 semanas, só com corridas leves. Os treinos de intensidade voltam no bloco seguinte.</p>' +
    '<div class="note warn"><strong>Se a parada foi por lesão</strong>Volte só sem dor e, de preferência, com liberação de um profissional de saúde. Na entrevista, se ainda sentir dor, responda "Sim": assim os blocos seguintes também ficam só com corridas leves, até você mudar essa resposta.</div>' +
    '<section class="panel"><h3>O que muda</h3><ul class="plain"><li>O plano atual é substituído pelo plano de retorno.</li><li>Os ritmos voltam a ser calculados pela entrevista. Depois de 3 treinos novos, você pode recalibrar em Perfil.</li><li>Tendências e comparações passam a considerar só os treinos a partir de hoje.</li></ul></section>' +
    '<section class="panel"><h3>Seu histórico de treinos (' + n + ')</h3>' +
    '<label class="check" for="rs-keep"><input type="radio" name="rs-hist" id="rs-keep" value="keep" checked><span><strong>Manter</strong> <span class="muted">e continuar vendo os treinos antigos em Evolução</span></span></label>' +
    '<label class="check" for="rs-wipe"><input type="radio" name="rs-hist" id="rs-wipe" value="wipe"><span><strong>Apagar</strong> <span class="muted">todos os treinos registrados, sem como desfazer</span></span></label></section>' +
    '<div class="row"><button type="button" class="primary" data-act="restart-go">Começar a entrevista</button><button type="button" data-go="plano">Cancelar</button></div>' +
    '<p class="small muted">Nada é alterado até você terminar a entrevista.</p>';
}
function finishRestart(w) {
  const wipe = ui.restart.wipe, t = today();
  S.profile = clean(w); delete S.profile.calib; S.profile.since = t;
  if (wipe) {
    const ids = S.activities.map(a => a.id);
    S.activities = []; Store.bury(ids);
    if (Store.cloud) ids.forEach(id => Store.enqueue(() => Store.acts.doc(id).delete()));
  }
  ui.restart = null; ui.wizard = null;
  makePlan({ returning: true });
  toast('Plano de retorno criado'); go('plano');
}
function startWizard(restart) {
  ui.restart = restart || null;
  ui.wizard = Object.assign(Store.guest ? { goal: '5k', pain: 'nao', health: 'nao', strength: '0', prescription: 'distancia', days: [] } : { typDist: '5', typPace: '6:30', watch: 'Amazfit Active 2', goal: '5k', pain: 'nao', health: 'nao', strength: '0', prescription: 'distancia', days: [] }, clean(S.profile || {}));
  if (restart) ['best5k', 'best5kDate', 'calib', 'runsPerWeek'].forEach(k => { delete ui.wizard[k]; });
  ui.step = 0; go('perfil');
}
function makePlan(o) { S.plan = C.buildPlan(S.profile, today(), o); applyRaces(); Store.save(); }
function backupText() { return JSON.stringify(Object.assign({ app: 'treinador-corrida' }, clean(S)), null, 1); }
function fail(el, list) { el.innerHTML = list.length > 1 ? ul(list) : esc(list[0]); el.hidden = false; el.scrollIntoView({ block: 'nearest' }); }

/* ---------- eventos ---------- */
document.addEventListener('click', e => { onClick(e).catch(x => toast('Erro: ' + (x && x.message ? x.message : x))); });
async function onClick(e) {
  const gb = e.target.closest('[data-go]'); if (gb) { if (gb.dataset.go !== 'perfil') ui.wizard = null; if (gb.dataset.go === 'registrar' && ui.view !== 'registrar') ui.reg = null; return go(gb.dataset.go); }
  const pb = e.target.closest('[data-period]'); if (pb) { ui.period = Number(pb.dataset.period); return render(); }
  const ab = e.target.closest('[data-ask]'); if (ab) return ask(ab.dataset.ask);
  const b = e.target.closest('[data-act]'); if (!b) return;
  const act = b.dataset.act, id = b.dataset.id, s = id ? sessById(id) : null;
  if (act === 'signup') return busy(async () => {
    const f = loginFields(); if (!f) return;
    if (f.pw.length < 8) return loginMsg('A senha precisa ter pelo menos 8 caracteres.', 'crit');
    if (await Supa.signUp(f.email, f.pw)) return enter();
    loginMsg('Enviamos um link de confirmação para ' + f.email + '. Abra o link e depois toque em Entrar. Se não chegar em alguns minutos, veja a caixa de spam.', 'good');
  });
  if (act === 'forgot') return busy(async () => { const f = loginFields(); if (!f) return; await Supa.recover(f.email); loginMsg('Se existir uma conta com ' + f.email + ', enviamos um link para criar uma nova senha.', 'good'); });
  if (act === 'recheck') return busy(async () => { Acc.err = null; await Store.init(); if (Supa.ses && Acc.cur && !Acc.ok()) loginMsg('Ainda não liberado. Tente de novo depois que confirmarem a liberação.', 'warn'); });
  if (act === 'adm-refresh') { ui.adm = null; ui.admErr = null; render(); return loadAdmin(); }
  if (act === 'adm-on' || act === 'adm-off') { const on = act === 'adm-on'; try { await Acc.set(id, { liberado: on, liberado_em: on ? new Date().toISOString() : null }); toast(on ? 'Acesso liberado' : 'Acesso bloqueado'); } catch (x) { toast('Erro: ' + x.message); } return loadAdmin(); }
  if (act === 'logout') return confirmBox(Store.err ? 'Há alterações que ainda não foram enviadas para a nuvem e serão perdidas. Sair mesmo assim?' : 'Sair desta conta neste aparelho? Seus dados continuam guardados na nuvem.', 'Sair', () => {
    try { localStorage.removeItem(Store.key()); localStorage.removeItem(Acc.key()); } catch (x) {}
    Acc.cur = null; ui.adm = null; Supa.signOut(); S = blank(); Store.cloud = false; Store.err = false; ui.wizard = null; render(); window.scrollTo(0, 0);
  });
  if (act === 'wizard') return startWizard();
  if (act === 'restart-go') {
    const wipe = !!($('#rs-wipe') && $('#rs-wipe').checked);
    if (wipe) return confirmBox('Apagar os ' + S.activities.length + ' treinos registrados quando você terminar a entrevista? Isso não pode ser desfeito.', 'Apagar e recomeçar', () => startWizard({ wipe: true }));
    return startWizard({ wipe: false });
  }
  if (act === 'wz-back') { wzCollect(); ui.step--; return render(); }
  if (act === 'wz-cancel') { const back = ui.restart ? 'recomecar' : S.profile ? 'perfil' : 'inicio'; ui.wizard = null; ui.restart = null; return go(back); }
  if (act === 'reg-sess') { ui.reg = { sessionId: id }; return go('registrar'); }
  if (act === 'reg-race') { ui.reg = { raceId: id }; return go('registrar'); }
  if (act === 'del-race') { const rc = raceById(id); return confirmBox('Remover a prova ' + (rc ? rc.name : '') + '? Os treinos do plano que mudaram por causa dela voltam ao normal.', 'Remover prova', () => {
    C.unapplyRace(S.plan, id, S.profile); S.races = S.races.filter(x => x.id !== id);
    S.activities.forEach(a => { if (a.raceId === id) { a.raceId = null; a.extra = true; Store.save({ act: a }); } });
    Store.save(); toast('Prova removida'); render(); }); }
  if (act === 'unlink' || act === 'link') {
    const a = S.activities.find(x => x.id === id); if (!a) return;
    const old = a.sessionId && sessById(a.sessionId), orc = a.raceId && raceById(a.raceId);
    if (old && old.activityId === a.id) { old.status = 'pendente'; old.activityId = null; }
    if (orc && orc.activityId === a.id) orc.activityId = null;
    a.sessionId = null; a.raceId = null; a.extra = true;
    if (act === 'link') {
      const v = $('#lnk-sel').value, s2 = v[0] === 's' ? sessById(v.slice(2)) : null, r2 = v[0] === 'r' ? raceById(v.slice(2)) : null;
      if (s2) { s2.status = 'feito'; s2.activityId = a.id; a.sessionId = s2.id; a.extra = false; a.type = s2.kind; }
      if (r2) { r2.activityId = a.id; a.raceId = r2.id; a.extra = false; a.type = 'prova'; }
    }
    Store.save({ act: a }); toast(act === 'link' ? 'Treino vinculado ao plano' : 'Agora é um treino extra; a sessão voltou a ficar pendente'); return render();
  }
  if (act === 'lighten' && s) { C.lighten(s, S.profile); Store.save(); toast('Sessão trocada pela versão leve'); return render(); }
  if (act === 'hide-note') { S.plan.hidden = (S.plan.hidden || []).concat(id); Store.save(); return render(); }
  if (act === 'show-notes') { S.plan.hidden = []; Store.save(); return render(); }
  if (act === 'calib-on') { const c = C.calibrate(actsSince(), today()); if (c.ok) { S.profile.calib = c.calib; C.applyZones(S.plan, S.profile); Store.save(); toast('Ritmos atualizados no plano'); } return render(); }
  if (act === 'calib-off') { delete S.profile.calib; C.applyZones(S.plan, S.profile); Store.save(); toast('Ritmos voltaram aos da entrevista'); return render(); }
  if (act === 'restore' && s) { let done = false; try { done = C.restore(s, S.plan, S.profile); } catch (x) { toast('Erro ao restaurar: ' + (x && x.message)); return; } if (done) Store.save(); toast(done ? 'Treino original restaurado' : 'Não consegui recuperar o original. Use "Refazer plano" em Plano.'); return render(); }
  if (act === 'skip' && s) { s.status = 'pulado'; Store.save(); toast('Sessão marcada como pulada. Não precisa repor.'); return render(); }
  if (act === 'unskip' && s) { s.status = 'pendente'; Store.save(); return render(); }
  if (act === 'open-act') { ui.actId = id; return go('treino'); }
  if (act === 'pause') { S.plan.paused = true; S.plan.pausedAt = today(); Store.save(); toast('Plano pausado'); return render(); }
  if (act === 'resume') { const long = C.daysBetween(S.plan.pausedAt || today(), today()) >= 10; makePlan({ returning: long, base: S.plan.base }); toast(long ? 'Plano retomado com uma semana leve' : 'Plano retomado'); return render(); }
  if (act === 'regen') return confirmBox('Refazer o plano a partir de hoje? As sessões pendentes atuais serão substituídas. Seus treinos registrados continuam salvos.', 'Refazer plano', () => { makePlan(); toast('Plano refeito'); render(); });
  if (act === 'new-block') { const rv = C.blockReview(S, today()); makePlan({ base: rv.base, returning: !!rv.returning }); toast(rv.returning ? 'Bloco de retorno criado' : 'Novo bloco de 4 semanas criado'); return go('plano'); }
  if (act === 'reg-reset') { ui.reg = null; return render(); }
  if (act === 'reg-next') {
    const { v } = readForm(), er = $('#f-err');
    if (v.errors.length) return fail(er, v.errors);
    er.hidden = true; const w = $('#f-warn'); if (v.warnings.length) { w.innerHTML = ul(v.warnings); w.hidden = false; } else w.hidden = true;
    $('#f-a').hidden = true; $('#f-b').hidden = false; $('#f-b legend').scrollIntoView({ block: 'start' }); return;
  }
  if (act === 'reg-back') { $('#f-b').hidden = true; $('#f-a').hidden = false; return; }
  if (act === 'save-multi') { const n = ui.reg.multi.activities.length; ui.reg.multi.activities.forEach(a => addActivity(Object.assign({ type: 'outro', splits: [], movingSec: a.durSec, pausedSec: 0, sessionId: null }, a))); ui.reg = null; toast(n + ' treino(s) salvos. Veja a calibração de ritmos abaixo.'); return go('perfil'); }
  if (act === 'del-act') return confirmBox('Excluir este treino? A ação não pode ser desfeita.', 'Excluir treino', () => {
    S.activities = S.activities.filter(a => a.id !== id); C.allSessions(S.plan).forEach(x => { if (x.activityId === id) { x.activityId = null; x.status = 'pendente'; } });
    (S.races || []).forEach(x => { if (x.activityId === id) x.activityId = null; });
    Store.save({ del: id }); toast('Treino excluído'); go('evolucao');
  });
  if (act === 'edit-act') {
    const a = S.activities.find(x => x.id === id), d = C.parseNum($('#e-dist').value), t = C.parseDur($('#e-dur').value), v = C.validate(Object.assign({}, a, { distKm: d, durSec: t }));
    if (v.errors.length) return fail($('#e-err'), v.errors);
    Object.assign(a, { distKm: d, durSec: t, movingSec: t, pausedSec: 0, edited: true }); Store.save({ act: a }); toast('Treino corrigido'); return render();
  }
  if (act === 'hist-on' || act === 'hist-off') { S.settings.chatHistory = act === 'hist-on'; Store.save(); return render(); }
  if (act === 'chat-clear') { S.chat = []; Store.save(); return render(); }
  if (act === 'export-copy') { const t = $('#bk-text'); t.value = backupText(); t.hidden = false; t.select(); try { await navigator.clipboard.writeText(t.value); toast('Backup copiado'); } catch (x) { toast('Selecione e copie o texto abaixo'); } return; }
  if (act === 'export') {
    const name = 'treinador-corrida-' + today() + '.json', data = backupText();
    try {
      const d = window.claude && window.claude.use ? await window.claude.use('downloads') : null;
      if (d) { await d.save({ filename: name, data }); toast('Backup salvo'); }
      else if (window.claude) throw new Error('indisponível');
      else { const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([data], { type: 'application/json' })); a.download = name; document.body.appendChild(a); a.click(); a.remove(); toast('Backup baixado'); }
    } catch (x) { if (!x || x.code !== 'declined') toast('Não foi possível baixar aqui. Use "Copiar backup".'); }
    return;
  }
  if (act === 'wipe') return confirmBox('Apagar o perfil, o plano, a conversa e todos os treinos' + (Store.cloud ? ', neste aparelho e na sua conta' : '') + '? A ação não pode ser desfeita.', 'Apagar tudo', () => { Store.wipe(); ui.wizard = null; toast('Dados apagados'); go('inicio'); });
  if (act === 'confirm-yes') { $('#modal').hidden = true; const f = ui.confirmFn; ui.confirmFn = null; if (f) f(); return; }
  if (act === 'confirm-no') { $('#modal').hidden = true; ui.confirmFn = null; }
}
document.addEventListener('submit', e => {
  e.preventDefault();
  if (e.target.id === 'login') return busy(async () => { const f = loginFields(); if (!f) return; if (!f.pw) return loginMsg('Informe a senha.', 'crit'); await Supa.signIn(f.email, f.pw); await enter(); });
  if (e.target.id === 'newpw') return busy(async () => { const pw = $('#np-pw').value; if (pw.length < 8) return loginMsg('A senha precisa ter pelo menos 8 caracteres.', 'crit'); await Supa.setPassword(pw); await enter(); });
  if (e.target.id === 'race') {
    const g = k => $('#' + k).value.trim(), name = g('r-name') || 'Prova', date = g('r-date'), dist = C.parseNum(g('r-dist')), goal = g('r-goal'), errs = [];
    if (!C.parseDate(date)) errs.push('Informe a data da prova.'); else if (date < today()) errs.push('A data da prova já passou. Para uma prova que você já correu, registre o treino e escolha o tipo "Prova ou teste".');
    if (!(dist > 0 && dist <= 100)) errs.push('Informe a distância em km (ex.: 5, 10 ou 21,1).');
    if (goal && !(C.parseDur(goal) > 0 && goal.includes(':'))) errs.push('Escreva a meta como min:seg ou h:min:seg (ex.: 30:00 ou 1:05:00).');
    else if (goal && dist > 0 && (C.parseDur(goal) / dist < 150 || C.parseDur(goal) / dist > 900)) errs.push('A meta dá um ritmo fora do esperado. Confira o tempo e a distância.');
    if (errs.length) return fail($('#r-err'), errs);
    const rc = { id: 'r' + Date.now().toString(36), name, date: C.parseDate(date).ymd, distKm: dist, goal: goal || '', activityId: null };
    S.races = (S.races || []).concat(rc); const n = S.plan ? C.applyRace(S.plan, rc, S.profile) : 0; Store.save();
    toast(n ? 'Prova adicionada. ' + n + ' treino(s) do plano foram ajustados.' : 'Prova adicionada'); return render();
  }
  if (e.target.id === 'chat') { const i = $('#chat-in'), q = i.value; i.value = ''; return ask(q); }
  if (e.target.id === 'wz') {
    wzCollect(); const w = ui.wizard, er = $('#wz-err'), errs = [];
    if (ui.step === 0) { if (w.typPace && !(C.parsePace(w.typPace) > 0)) errs.push('Escreva o ritmo como min:seg, por exemplo 6:30.'); if (w.typDist && !(C.parseNum(w.typDist) > 0)) errs.push('A distância típica deve ser um número em km.'); if (w.best5k && !(C.parseDur(w.best5k) > 600 && w.best5k.includes(':'))) errs.push('Escreva o tempo dos 5 km como min:seg, por exemplo 31:40.'); }
    if (ui.step === 2 && !(w.days && w.days.length)) errs.push('Escolha pelo menos um dia para correr.');
    if (ui.step === 2 && w.maxWeekday && !(C.parseNum(w.maxWeekday) >= 25 && C.parseNum(w.maxWeekday) <= 180)) errs.push('O tempo máximo em dia de semana deve ficar entre 25 e 180 min. Deixe em branco se não houver limite.');
    if (ui.step === 3 && w.hrMax && !(C.parseNum(w.hrMax) >= 120 && C.parseNum(w.hrMax) <= 230)) errs.push('A FC máxima deve ficar entre 120 e 230 bpm. Deixe em branco se não souber.');
    if (errs.length) return fail(er, errs);
    if (ui.step < WSTEPS.length - 1) { ui.step++; render(); window.scrollTo(0, 0); return; }
    if (ui.restart) return finishRestart(w);
    S.profile = clean(w); ui.wizard = null; makePlan(); toast('Plano criado'); return go('plano');
  }
  if (e.target.id === 'f') {
    const { a, v } = readForm();
    if (v.errors.length) { $('#f-b').hidden = true; $('#f-a').hidden = false; return fail($('#f-err'), v.errors); }
    readFeedback(a); addActivity(a); ui.reg = null; ui.actId = a.id; toast('Treino salvo'); go('treino');
  }
});
document.addEventListener('input', e => {
  const id = e.target.id;
  if (id === 'f-dist' || id === 'f-dur') updPace();
  if (id === 'f-rpe') $('#f-rpe-o').textContent = e.target.value;
  if (id === 'f-pint') $('#f-pint-o').textContent = e.target.value;
});
document.addEventListener('change', async e => {
  const el = e.target;
  if (el.id === 'f-pain') return togglePain();
  if (el.dataset.admdate) { try { await Acc.set(el.dataset.admdate, { valido_ate: el.value || null }); toast(el.value ? 'Validade salva' : 'Sem prazo de validade'); } catch (x) { toast('Erro: ' + x.message); } return loadAdmin(); }
  if (el.name === 'f-link') { if (ui.reg) ui.reg.link = el.value; const s = el.value[0] === 's' ? sessById(el.value.slice(2)) : null; $('#f-type').value = s ? s.kind : el.value[0] === 'r' ? 'prova' : $('#f-type').value; return; }
  if (el.id === 'pl-str') { const n = Number(el.value) || 0; S.profile.strength = String(n); if (S.plan) S.plan.strength = C.strengthText(n); if (S.plan && S.plan.hidden) S.plan.hidden = S.plan.hidden.filter(k => k !== 'str'); Store.save(); toast(n ? 'Fortalecimento: ' + n + '× por semana' : 'Fortalecimento retirado do plano'); return render(); }
  if (el.dataset.move && el.value) {
    const s = sessById(el.dataset.move), others = C.allSessions(S.plan).filter(x => x.id !== s.id && x.status === 'pendente' && x.kind !== 'leve');
    s.date = el.value; Store.save();
    toast(s.kind !== 'leve' && others.some(x => Math.abs(C.daysBetween(x.date, s.date)) === 1) ? 'Movido. Atenção: ficou colado em outro treino forte.' : 'Sessão movida para ' + C.fmtDate(s.date));
    return render();
  }
  if (el.id === 'f-file' && el.files.length > 1) {
    const fs = Array.from(el.files), out = [];
    for (const f of fs) { try { out.push({ name: f.name, text: f.size > 30 * 1024 * 1024 ? '' : await f.text() }); } catch (x) { out.push({ name: f.name, text: '' }); } }
    ui.reg = { fileName: fs.length + ' arquivos', multi: C.importMany(out, S.activities) };
    return render();
  }
  if (el.id === 'f-file' && el.files[0]) {
    const file = el.files[0], keep = ui.reg && ui.reg.sessionId;
    ui.reg = { fileName: file.name, sessionId: keep };
    try {
      if (file.size > 30 * 1024 * 1024) throw new Error('O arquivo tem mais de 30 MB, grande demais para um treino.');
      const res = C.importFile(file.name, await file.text());
      if (res.kind === 'multi') ui.reg.multi = res; else ui.reg.imp = res.summary;
    } catch (x) { ui.reg.error = x && x.message ? x.message : 'Erro desconhecido ao ler o arquivo.'; }
    return render();
  }
  if (el.id === 'bk-file' && el.files[0]) {
    try {
      const o = JSON.parse(await el.files[0].text());
      if (!o || o.v !== 1 || !Array.isArray(o.activities)) throw new Error();
      confirmBox('Restaurar este backup (' + o.activities.length + ' treinos)? Os dados atuais serão substituídos.', 'Restaurar', () => {
        const old = S.activities.map(a => a.id); delete o.app; S = Object.assign(blank(), o); S.updatedAt = Date.now(); Store.saveLocal(); if (Store.cloud) Store.pushAll(old); toast('Backup restaurado'); go('inicio');
      });
    } catch (x) { toast('Este arquivo não é um backup válido do Treinador de Corrida.'); }
    el.value = '';
  }
});
const tip = $('#tip');
function showTip(el) { const t = el.closest && el.closest('[data-tip]'); if (!t) { tip.hidden = true; return; } tip.textContent = t.dataset.tip; tip.hidden = false; const r = t.getBoundingClientRect(), w = tip.offsetWidth; tip.style.left = Math.max(8, Math.min(window.innerWidth - w - 8, r.left + r.width / 2 - w / 2)) + 'px'; tip.style.top = Math.max(8, r.top - tip.offsetHeight - 6) + 'px'; }
document.addEventListener('pointerover', e => showTip(e.target));
document.addEventListener('focusin', e => showTip(e.target));
document.addEventListener('focusout', () => { tip.hidden = true; });
window.addEventListener('scroll', () => { tip.hidden = true; }, { passive: true });
window.addEventListener('hashchange', () => { const v = location.hash.slice(1); if (VIEWS.includes(v) && v !== ui.view && v !== 'treino') go(v); });

/* ---------- início ---------- */
Supa.load(); if (Supa.cfg && Supa.ses) Acc.load();
(async () => {
  if (Supa.cfg) { try { if ((await Supa.fromHash()) === 'recovery') ui.newpw = true; } catch (x) {} }
  S = Store.loadLocal() || blank();
  const h0 = location.hash.slice(1);
  ui.view = VIEWS.includes(h0) && h0 !== 'treino' ? h0 : 'inicio';
  render();
  Store.init();
})();
// ao voltar para o app ou recuperar a conexão, busca o que mudou em outros aparelhos (sem atrapalhar um formulário aberto)
function resync() {
  if (!Supa.cfg || !Supa.ses || document.hidden) return;
  if (!Store.cloud) return void Store.init(); // a inicialização já confere o acesso
  Acc.recheck().then(() => {
    if (!Acc.ok()) return;
    if (Acc.cur.admin && !ui.wizard && ui.view !== 'registrar') loadAdmin();
    if (ui.wizard || ui.view === 'registrar' || Date.now() - (Store.synced || 0) < 30000) return;
    Store.q = Store.q.then(() => Store.sync()).then(() => { Store.err = false; status(); }, () => { Store.err = true; status(); });
  });
}
document.addEventListener('visibilitychange', resync); window.addEventListener('online', resync);
setInterval(() => { if (!document.hidden && Store.cloud) Acc.recheck(); }, 60000);
window.__app = { get state() { return S; }, Store, Supa, go };
})();
