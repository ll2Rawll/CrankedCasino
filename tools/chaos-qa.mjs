// Local disposable database transport. Never points at the connected casino project.
import { spawn } from "node:child_process";
import assert from "node:assert/strict";
export const db = process.env.MULTIPLAYER_DB;
assert(db, "Set MULTIPLAYER_DB to a disposable PostgreSQL container");
assert(/^[a-zA-Z0-9_.-]+$/.test(db));
export const lit = (v) =>
  v == null
    ? "NULL"
    : "'" +
      (typeof v === "object" ? JSON.stringify(v) : String(v)).replaceAll(
        "'",
        "''",
      ) +
      "'";
export function sql(query) {
  return new Promise((resolve, reject) => {
    const c = spawn("docker", [
      "exec",
      "-i",
      db,
      "psql",
      "-U",
      "postgres",
      "-Atq",
      "-v",
      "ON_ERROR_STOP=1",
    ]);
    let out = "",
      err = "";
    c.stdout.on("data", (v) => (out += v));
    c.stderr.on("data", (v) => (err += v));
    c.on("close", (n) =>
      n
        ? reject(Error(err))
        : resolve(out.trim() ? JSON.parse(out.trim()) : null),
    );
    c.stdin.end(query);
  });
}
export const rpc = (name, args = {}, role = "anon") => {
  assert(/^cc_[a-z_]+$/.test(name));
  assert(["anon", "authenticated", "service_role"].includes(role));
  return sql(
    `set role ${role};select public.${name}(${Object.entries(args)
      .map(([k, v]) => {
        assert(/^p_[a-z_]+$/.test(k));
        return k + "=>" + lit(v);
      })
      .join(",")});`,
  );
};
let handler;
globalThis.Deno = {
  serve: (f) => (handler = f),
  env: { get: (k) => (k === "SUPABASE_URL" ? "https://chaos-db.test" : k) },
};
const nativeFetch = globalThis.fetch;
globalThis.fetch = async (url, opts) => {
  if (!String(url).startsWith("https://chaos-db.test/rest/v1/rpc/"))
    return nativeFetch(url, opts);
  const fn = String(url).split("/").pop();
  try {
    return Response.json(
      await rpc(
        fn,
        JSON.parse(opts.body),
        opts.headers.apikey === "SUPABASE_SERVICE_ROLE_KEY"
          ? "service_role"
          : "anon",
      ),
    );
  } catch {
    return Response.json(
      { message: "database rejected request" },
      { status: 500 },
    );
  }
};
await import("../supabase/functions/chaos-score/index.ts");
export async function edge(body, options = {}) {
  return handler(
    new Request("https://chaos-db.test/functions/v1/chaos-score", {
      method: "POST",
      body: JSON.stringify(body),
      ...options,
    }),
  );
}
export const post = async (body) => (await edge(body)).json();
export async function account(label) {
  const name = "CQ" + label.slice(0, 4) + crypto.randomUUID().slice(0, 6);
  const a = await rpc("cc_signup", {
    p_username: name,
    p_password: crypto.randomUUID(),
  });
  assert(a.ok, JSON.stringify(a));
  return { ...a, name };
}
