// The casino uses opaque session tokens. The database authenticates each participant.
import { replayChaos, VERSION } from "./rules.js";
const headers = {
  "access-control-allow-origin": "*",
  "access-control-allow-headers": "apikey, authorization, content-type",
  "access-control-allow-methods": "POST, OPTIONS",
  "content-type": "application/json",
};
const reply = (data: unknown, status = 200) =>
  new Response(JSON.stringify(data), { status, headers });
const fail = (error: string) => ({ ok: false, error });
async function rpc(fn: string, args: object, privileged = false) {
  const key = Deno.env.get(
    privileged ? "SUPABASE_SERVICE_ROLE_KEY" : "SUPABASE_ANON_KEY",
  )!;
  const response = await fetch(
    Deno.env.get("SUPABASE_URL") + "/rest/v1/rpc/" + fn,
    {
      method: "POST",
      headers: {
        apikey: key,
        Authorization: "Bearer " + key,
        "Content-Type": "application/json",
      },
      body: JSON.stringify(args),
    },
  );
  if (!response.ok) throw Error("database unavailable");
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
    if (n > 600000) {
      await reader.cancel();
      return null;
    }
    bytes.push(decoder.decode(value, { stream: true }));
  }
  return JSON.parse(bytes.join("") + decoder.decode());
}
Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response(null, { headers });
  if (req.method !== "POST") return reply(fail("method"), 405);
  let body;
  try {
    body = await readPayload(req);
  } catch {
    return reply(fail("bad_run"), 400);
  }
  if (!body || typeof body !== "object" || Array.isArray(body))
    return reply(fail("bad_run"), 400);
  try {
    if (body.action === "info")
      return reply({ ...(await rpc("cc_chaos_info", {})), physics: VERSION });
    if (body.action && !["solo", "duel"].includes(body.action))
      return reply(fail("action"), 400);
    const { p_token, p_id, p_run } = body;
    if (typeof p_token !== "string" || p_token.length > 256)
      return reply(fail("auth"));
    if (
      typeof p_id !== "string" ||
      !/^[a-f\d]{8}(-[a-f\d]{4}){3}-[a-f\d]{12}$/i.test(p_id)
    )
      return reply(fail("duel_missing"));
    if (body.action === "solo") {
      if (
        !Number.isInteger(body.p_round) ||
        body.p_round < 1 ||
        body.p_round > 3
      )
        return reply(fail("bad_round"));
      const snapshot = await rpc("cc_solo_get", { p_token, p_id });
      if (!snapshot.ok) return reply(snapshot);
      const s = snapshot.series;
      if (
        s.game !== "chaos" ||
        ![1, 2, 3, 4, VERSION].includes(s.terms.physics)
      )
        return reply(fail("solo_missing"));
      const round = s.rounds.find(
        (r: { number: number }) => r.number === body.p_round,
      );
      if (!round) return reply(fail("bad_round"));
      if (round.score !== null || s.state !== "playing") return reply(snapshot);
      if (s.round !== body.p_round) return reply(fail("bad_round"));
      const score = replayChaos(s.seed, p_run, s.terms.physics);
      if (score === null) return reply(fail("bad_run"));
      return reply(
        await rpc(
          "cc_solo_chaos_verified",
          {
            p_token,
            p_id,
            p_round: body.p_round,
            p_ticks: p_run.ticks,
            p_score: score,
          },
          true,
        ),
      );
    }
    const snapshot = await rpc("cc_duel_get", { p_token, p_id });
    if (!snapshot.ok) return reply(snapshot);
    const d = snapshot.duel;
    if (d.game !== "chaos" || d.seat < 0) return reply(fail("duel_missing"));
    if (d.seed === null) return reply(snapshot); // idempotent retry after settlement
    const score = replayChaos(d.seed, p_run, d.physics || 1);
    if (score === null) return reply(fail("bad_run"));
    return reply(
      await rpc(
        "cc_chaos_verified_finish",
        { p_token, p_id, p_ticks: p_run.ticks, p_score: score },
        true,
      ),
    );
  } catch {
    return reply(fail("server"), 503);
  }
});
