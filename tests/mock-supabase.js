// Servidor mínimo que imita as rotas do Supabase usadas pelo app (login e duas tabelas), só para testes.
const http = require('http');
module.exports = function start(port, opts) {
  opts = opts || {};
  const users = {}, tok = {}, rows = { tc_estado: [], tc_treinos: [], tc_acesso: [] }, day = () => new Date().toISOString().slice(0, 10), acc = id => rows.tc_acesso.find(r => r.user_id === id) || {}, allowed = id => !opts.gate || acc(id).admin || (acc(id).liberado && (!acc(id).valido_ate || acc(id).valido_ate >= day())), log = [];
  let n = 0;
  const session = u => { const at = 'at' + (++n), rt = 'rt' + n; tok[at] = u.id; tok[rt] = u.id; return { access_token: at, refresh_token: rt, expires_in: opts.expires || 3600, user: { id: u.id, email: u.email } }; };
  const srv = http.createServer((req, res) => {
    let raw = ''; req.on('data', c => { raw += c; }); req.on('end', () => {
      const u = new URL(req.url, 'http://x'), body = raw ? JSON.parse(raw) : {}, send = (st, j) => { res.writeHead(st, { 'Content-Type': 'application/json', 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': '*', 'Access-Control-Allow-Methods': '*' }); res.end(j === undefined ? '' : JSON.stringify(j)); };
      if (req.method === 'OPTIONS') return send(204);
      log.push(req.method + ' ' + u.pathname);
      const uid = tok[(req.headers.authorization || '').replace('Bearer ', '')];
      if (u.pathname === '/auth/v1/signup') { if (users[body.email]) return send(422, { msg: 'User already registered' }); if (String(body.password).length < 6) return send(422, { msg: 'Password should be at least 6 characters' }); const x = users[body.email] = { id: 'u' + Object.keys(users).length, email: body.email, pw: body.password }; rows.tc_acesso.push({ user_id: x.id, email: x.email, liberado: body.email === opts.admin, admin: body.email === opts.admin, valido_ate: null, criado_em: new Date().toISOString() }); return opts.confirm ? send(200, { id: x.id, email: x.email }) : send(200, session(x)); }
      if (u.pathname === '/auth/v1/token') { if (u.searchParams.get('grant_type') === 'refresh_token') { const id = tok[body.refresh_token], x = Object.values(users).find(y => y.id === id); return x ? send(200, session(x)) : send(400, { error_description: 'Invalid Refresh Token' }); } const x = users[body.email]; return x && x.pw === body.password ? send(200, session(x)) : send(400, { error_description: 'Invalid login credentials' }); }
      if (u.pathname === '/auth/v1/logout') return send(204);
      if (u.pathname.startsWith('/rest/v1/')) {
        if (!uid) return send(401, { message: 'JWT expired' });
        const name = u.pathname.slice(9), t = rows[name]; if (!t || (name === 'tc_acesso' && !opts.gate)) return send(404, { code: 'PGRST205' });
        if (name === 'tc_acesso') {
          const f = (u.searchParams.get('user_id') || '').replace('eq.', ''), adm = !!acc(uid).admin, vis = t.filter(r => (adm || r.user_id === uid) && (!f || r.user_id === f));
          if (req.method === 'GET') return send(200, vis);
          if (req.method === 'PATCH') { if (adm) vis.forEach(r => Object.assign(r, body)); return /representation/.test(req.headers.prefer || '') ? send(200, adm ? vis : []) : send(204); }
          return send(403, { message: 'row-level security' });
        }
        if (!allowed(uid)) return req.method === 'GET' ? send(200, []) : req.method === 'DELETE' ? send(204) : send(403, { message: 'new row violates row-level security policy' });
        const idf = (u.searchParams.get('id') || '').replace('eq.', ''), mine = r => r.user_id === uid && (!idf || r.id === idf);
        if ((u.searchParams.get('user_id') || 'eq.' + uid) !== 'eq.' + uid && req.method !== 'POST') return send(200, []);
        if (req.method === 'GET') return send(200, t.filter(mine).map(r => ({ dados: r.dados })));
        if (req.method === 'DELETE') { for (let i = t.length - 1; i >= 0; i--) if (mine(t[i])) t.splice(i, 1); return send(204); }
        if (req.method === 'POST') { if (body.user_id !== uid) return send(403, { message: 'new row violates row-level security policy' }); const i = t.findIndex(r => r.user_id === uid && (body.id === undefined || r.id === body.id)); if (i >= 0) t[i] = body; else t.push(body); return send(201); }
      }
      send(404, {});
    });
  });
  return new Promise(r => srv.listen(port, '127.0.0.1', () => r({ srv, rows, users, log })));
};
