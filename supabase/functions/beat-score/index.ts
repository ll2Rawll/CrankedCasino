// The casino uses opaque session tokens. The database authenticates each participant.
import { replayBeat } from './rules-v2.js';
import { parseRoom } from './charts-v2.js';
const headers = {
  'access-control-allow-origin': '*',
  'access-control-allow-headers': 'apikey, authorization, content-type',
  'access-control-allow-methods': 'POST, OPTIONS',
  'content-type': 'application/json',
};
const reply = (data: unknown, status = 200) => new Response(JSON.stringify(data), { status, headers });
const fail = (error: string) => ({ ok: false, error });
async function rpc(fn: string, args: object, privileged = false) {
  const modern = Deno.env.get(privileged ? 'SUPABASE_SECRET_KEYS' : 'SUPABASE_PUBLISHABLE_KEYS');
  const key =
    (modern && JSON.parse(modern).default) ||
    Deno.env.get(privileged ? 'SUPABASE_SERVICE_ROLE_KEY' : 'SUPABASE_ANON_KEY')!;
  const response = await fetch(Deno.env.get('SUPABASE_URL') + '/rest/v1/rpc/' + fn, {
    method: 'POST',
    headers: {
      apikey: key,
      ...(key.startsWith('eyJ') ? { Authorization: 'Bearer ' + key } : {}),
      'Content-Type': 'application/json',
    },
    body: JSON.stringify(args),
  });
  if (!response.ok) throw Error('database unavailable');
  return response.json();
}
async function readPayload(req: Request) {
  const reader = req.body?.getReader();
  if (!reader) return null;
  let n = 0;
  const bytes = [];
  const decoder = new TextDecoder();
  while (true) {
    const { value, done } = await reader.read();
    if (done) break;
    n += value.length;
    if (n > 800000) {
      await reader.cancel();
      return null;
    }
    bytes.push(decoder.decode(value, { stream: true }));
  }
  return JSON.parse(bytes.join('') + decoder.decode());
}
Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response(null, { headers });
  if (req.method !== 'POST') return reply(fail('method'), 405);
  let body;
  try {
    body = await readPayload(req);
  } catch {
    return reply(fail('bad_run'), 400);
  }
  if (!body || typeof body !== 'object') return reply(fail('bad_run'), 400);
  try {
    if (body.action === 'info')
      return reply(
        await rpc(body.version === 2 ? 'cc_beat_info_v2' : 'cc_beat_info', {
          p_token: typeof body.p_token === 'string' ? body.p_token : null,
        }),
      );
    const { p_token, p_id, p_run } = body;
    if (typeof p_token !== 'string' || p_token.length > 256) return reply(fail('auth'));
    if (typeof p_id !== 'string' || !/^[a-f\d]{8}(-[a-f\d]{4}){3}-[a-f\d]{12}$/i.test(p_id))
      return reply(fail('duel_missing'));
    if (body.action === 'solo') {
      const ticket = await rpc('cc_beat_ticket', { p_token, p_id });
      if (!ticket.ok || ticket.result) return reply(ticket);
      const expected = parseRoom('beat-' + ticket.chart);
      const result = replayBeat(p_run, expected, ticket.elapsed);
      if (!result) return reply(fail('bad_run'));
      return reply(await rpc('cc_beat_verified', { p_token, p_id, p_ms: p_run.endMs, p_result: result }, true));
    }
    if (body.action !== 'duel') return reply(fail('bad_run'), 400);
    const snapshot = await rpc('cc_duel_get', { p_token, p_id });
    if (!snapshot.ok) return reply(snapshot);
    const d = snapshot.duel,
      expected = parseRoom(d.game);
    if (!expected || d.seat < 0) return reply(fail('duel_missing'));
    if (d.seed === null) return reply(snapshot);
    const result = replayBeat(p_run, expected);
    if (!result) return reply(fail('bad_run'));
    return reply(
      await rpc(
        'cc_beat_duel_verified',
        { p_token, p_id, p_ms: p_run.endMs, p_score: result.score, p_result: result },
        true,
      ),
    );
  } catch {
    return reply(fail('server'), 503);
  }
});
