#!/usr/bin/env node
/**
 * LOCAL-ONLY mock backend + static server for store screenshots.
 *
 * Serves the web export (dist/) AND emulates the slice of Supabase the real app
 * talks to (GoTrue /auth/v1, PostgREST /rest/v1, Realtime websocket), all from
 * ONE origin so the real, unmodified screens render with believable fake data.
 * Nothing here is imported by the app and nothing ships in a production build.
 *
 *   node scripts/store-screenshots/server.mjs [--port 8099] [--dist dist] [--work dir]
 *
 * Control endpoints (used by capture.sh):
 *   GET /__scenario/<name>   chat | chat-empty | waiting | reveal | onboarding
 *   GET /__typing            push a "partner is typing" broadcast to chat sockets
 *   GET /__work/<file>       static files from --work (frames, fonts, raw PNGs)
 */
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { WebSocketServer } = require('ws');

const arg = (n, d) => { const i = process.argv.indexOf(`--${n}`); return i > 0 ? process.argv[i + 1] : d; };
const PORT = Number(arg('port', 8099));
const DIST = path.resolve(arg('dist', 'dist'));
const WORK = path.resolve(arg('work', 'store-screenshots-work'));

const ME = '11111111-1111-4111-8111-111111111111';
const PARTNER = '22222222-2222-4222-8222-222222222222';
const PAIR = '33333333-3333-4333-8333-333333333333';
const EMAIL = 'student@example.edu'; // reserved example domain, not a real account

let scenario = 'chat';
const sockets = new Set();

const ago = (min) => new Date(Date.now() - min * 60000).toISOString();
// Message times are pinned to an afternoon today (UTC) so frames never show 1 AM chat timestamps.
const day = new Date(); day.setUTCHours(15, 40, 0, 0);
const at = (minAgo) => new Date(day.getTime() - minAgo * 60000).toISOString();
const msg = (i, mine, content, minAgo) => ({
  id: `00000000-0000-4000-8000-${String(i).padStart(12, '0')}`, pair_id: PAIR,
  sender_id: mine ? ME : PARTNER, content, created_at: at(minAgo),
  client_id: null, edited_at: null, deleted_at: null,
});
const CHAT = [
  msg(1, false, 'how are you doing with finals?', 46),
  msg(2, true, 'honestly kind of struggling but getting through it', 44),
  msg(3, false, 'same. what’s your major?', 42),
  msg(4, true, 'english lit, you?', 41),
  msg(5, false, 'cs. night and day lol', 40),
  msg(6, true, 'ha, I read a novel a week and you read stack traces', 38),
  msg(7, false, 'pretty much. what’s the best thing you’ve read this semester?', 36),
];

function usersRow() {
  const matched = !['waiting', 'onboarding'].includes(scenario);
  return {
    id: ME, email: EMAIL, grad_year: 2028, prompt: null,
    status: scenario === 'waiting' ? 'waiting' : 'matched',
    pair_id: matched ? PAIR : null,
    is_banned: false, is_admin: false,
    onboarding_completed: scenario !== 'onboarding',
    created_at: ago(60 * 24 * 40),
  };
}

function rpc(name) {
  switch (name) {
    case 'get_wait_estimate': return { bucket: 'short' };
    case 'get_my_match_prefs': return { same_school_only: false };
    case 'get_my_pair_staleness': return { stale: false, days_silent: 0 };
    case 'get_unread_count': return 0;
    case 'get_push_prefs': return { enabled: true, quiet_start_hour: 22, quiet_end_hour: 8 };
    case 'get_my_pending_warnings': return [];
    case 'get_read_state': return [{ enabled: true, partner_last_read_at: ago(30) }];
    case 'get_reveal_status': {
      const base = {
        available: false, available_on: '2028-05-12', my_opted_in: false, my_first_name: null, my_contact: null,
        waiting_for_partner: null, revealed: false, confirmed: false, partner_first_name: null, partner_contact: null,
        filter_relaxed: false,
      };
      if (scenario === 'reveal') {
        return { ...base, available: true, my_opted_in: true, my_first_name: 'Sam', my_contact: 'sam.example', revealed: true,
          partner_first_name: 'Jordan', partner_contact: 'jordan.example', filter_relaxed: true };
      }
      return base;
    }
    default: return null; // get_my_mute_until, log_event, mark_read, register_push_token ... no-ops
  }
}

function restTable(table, wantObject, method, body) {
  let rows;
  if (table === 'users') rows = [usersRow()];
  else if (table === 'pairs') rows = [{ id: PAIR, user1_id: ME, user2_id: PARTNER, active: true, last_message_at: ago(36), created_at: ago(60 * 24 * 30) }];
  else if (table === 'messages') {
    if (method === 'POST') return { status: 201, body: { ...body, id: `00000000-0000-4000-8000-${Date.now()}`.slice(0, 36), created_at: new Date().toISOString() } };
    // the client asks newest-first (order desc) and reverses; mirror that.
    rows = ['chat', 'reveal'].includes(scenario) ? [...CHAT].reverse() : [];
  } else rows = [];
  if (wantObject) {
    return rows.length ? { status: 200, body: rows[0] }
      : { status: 406, body: { code: 'PGRST116', message: 'The result contains 0 rows', details: null, hint: null } };
  }
  return { status: 200, body: rows };
}

const session = () => ({
  access_token: 'mock.' + Buffer.from(JSON.stringify({ sub: ME, exp: Math.floor(Date.now() / 1000) + 86400 })).toString('base64url') + '.sig',
  refresh_token: 'mock-refresh', token_type: 'bearer', expires_in: 86400, expires_at: Math.floor(Date.now() / 1000) + 86400,
  user: { id: ME, aud: 'authenticated', role: 'authenticated', email: EMAIL, app_metadata: {}, user_metadata: {}, created_at: ago(60 * 24 * 40) },
});

const MIME = { '.html': 'text/html', '.js': 'application/javascript', '.css': 'text/css', '.json': 'application/json', '.png': 'image/png', '.ttf': 'font/ttf', '.ico': 'image/x-icon', '.svg': 'image/svg+xml', '.map': 'application/json' };

function readBody(req) {
  return new Promise((res) => { const c = []; req.on('data', (d) => c.push(d)); req.on('end', () => { try { res(JSON.parse(Buffer.concat(c).toString() || 'null')); } catch { res(null); } }); });
}

// Minimal Phoenix/Realtime protocol (v2 array frames, v1 object frames).
const encode = (ws, v2, f) => ws.send(JSON.stringify(v2 ? [f.join_ref ?? null, f.ref ?? null, f.topic, f.event, f.payload] : f));

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, `http://localhost:${PORT}`);
  const send = (status, body, headers = {}) => {
    res.writeHead(status, { 'content-type': 'application/json', 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': '*', ...headers });
    res.end(typeof body === 'string' ? body : JSON.stringify(body));
  };
  if (req.method === 'OPTIONS') return send(204, '');

  if (url.pathname.startsWith('/__scenario/')) { scenario = url.pathname.split('/')[2]; return send(200, { scenario }); }
  if (url.pathname === '/__typing') {
    for (const s of sockets) if (s.topic?.includes('chat:')) {
      encode(s.ws, s.v2, { topic: s.topic, event: 'broadcast', payload: { type: 'broadcast', event: 'typing', payload: { sender_id: PARTNER } }, ref: null });
    }
    return send(200, { ok: true });
  }
  if (url.pathname.startsWith('/auth/v1/')) {
    const p = url.pathname.slice('/auth/v1/'.length);
    if (p === 'user') return send(200, session().user);
    if (p === 'token' || p === 'signup') return send(200, session());
    return send(200, {});
  }
  if (url.pathname.startsWith('/rest/v1/rpc/')) {
    await readBody(req);
    const out = rpc(url.pathname.split('/').pop());
    return send(200, out === null ? 'null' : out);
  }
  if (url.pathname.startsWith('/rest/v1/')) {
    const body = await readBody(req);
    const wantObject = (req.headers.accept || '').includes('vnd.pgrst.object');
    const r = restTable(url.pathname.split('/').pop(), wantObject, req.method, body);
    return send(r.status, r.body);
  }
  if (url.pathname.startsWith('/functions/v1/')) return send(200, {});
  if (url.pathname.startsWith('/__work/')) {
    const f = path.join(WORK, decodeURIComponent(url.pathname.slice(8)));
    if (!f.startsWith(WORK) || !fs.existsSync(f)) return send(404, 'not found');
    res.writeHead(200, { 'content-type': MIME[path.extname(f)] || 'application/octet-stream' });
    return fs.createReadStream(f).pipe(res);
  }

  // static (SPA fallback to index.html)
  let file = path.join(DIST, decodeURIComponent(url.pathname));
  if (!file.startsWith(DIST) || !fs.existsSync(file) || fs.statSync(file).isDirectory()) file = path.join(DIST, 'index.html');
  res.writeHead(200, { 'content-type': MIME[path.extname(file)] || 'application/octet-stream' });
  fs.createReadStream(file).pipe(res);
});

const wss = new WebSocketServer({ server, path: '/realtime/v1/websocket' });
wss.on('connection', (ws) => {
  const entry = { ws, topic: null, v2: true };
  sockets.add(entry);
  ws.on('close', () => sockets.delete(entry));
  ws.on('message', (raw) => {
    let d; try { d = JSON.parse(raw.toString()); } catch { return; }
    entry.v2 = Array.isArray(d);
    const m = entry.v2 ? { join_ref: d[0], ref: d[1], topic: d[2], event: d[3], payload: d[4] } : d;
    const reply = (payload) => encode(ws, entry.v2, { join_ref: m.join_ref, ref: m.ref, topic: m.topic, event: 'phx_reply', payload });
    if (m.event === 'phx_join') {
      entry.topic = m.topic;
      const pc = (m.payload?.config?.postgres_changes || []).map((c, i) => ({ ...c, id: i + 1 }));
      reply({ status: 'ok', response: { postgres_changes: pc } });
    } else if (m.event === 'heartbeat' || m.event === 'phx_leave') reply({ status: 'ok', response: {} });
  });
});

server.listen(PORT, () => console.log(`store-screenshot mock server on http://localhost:${PORT} (dist=${DIST})`));
