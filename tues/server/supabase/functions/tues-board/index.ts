// 화요모임 일정 보드 서버. 팀 암호를 확인한 뒤 보드 자료(tues_docs 표)와 이미지(비공개 저장소 tues)를 읽고 쓴다.
// 멤버는 자기 이름의 투표 응답·읽음·신청만 쓰고, 나머지는 '관리자'로 들어온 사람만 쓴다.
// 사람 이름과 일정은 이 코드에 없다. 모두 표에만 있다.
const ORIGINS = ["https://ssberry.github.io"];
const SB_URL = Deno.env.get("SUPABASE_URL") || "", SB_KEY = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") || "";
const AI_URL = Deno.env.get("ANTHROPIC_URL") || "https://api.anthropic.com/v1/messages";
const AI_MODEL = Deno.env.get("CONTI_MODEL") || "claude-sonnet-5-5";
const ADMIN = "관리자";
const ADMIN_KINDS = new Set(["update", "notice", "vote", "fixed", "score"]);
const MEMBER_KINDS = new Set(["ans", "resp", "read"]);
const ASSET = /^[0-9a-f-]{16,40}$/, EXT = /^(png|jpg|webp|gif)$/;
const REST = SB_URL + "/rest/v1/tues_docs", STORE = SB_URL + "/storage/v1";
const URL_TTL = 7 * 86400;

type Row = { kind: string; id: string; data: unknown };
// deno-lint-ignore no-explicit-any
type Any = any;

class Fail extends Error {
  constructor(public status: number, public code: string) { super(code); }
}
function sbHeaders(extra: Record<string, string> = {}): Record<string, string> {
  const h: Record<string, string> = { apikey: SB_KEY, ...extra };
  if (SB_KEY.startsWith("eyJ")) h.authorization = "Bearer " + SB_KEY;
  return h;
}
const JSON_H = { "content-type": "application/json" };

async function rows(filter = ""): Promise<Row[]> {
  const all: Row[] = [];
  for (let from = 0;; from += 1000) {
    const r = await fetch(`${REST}?select=kind,id,data&order=kind,id&limit=1000&offset=${from}${filter}`, { headers: sbHeaders() });
    if (!r.ok) { console.error("read", r.status, await r.text()); throw new Fail(502, "db"); }
    const part = await r.json();
    all.push(...part);
    if (part.length < 1000) return all;
  }
}
async function upsert(list: Row[]): Promise<void> {
  if (!list.length) return;
  const at = new Date().toISOString();
  const r = await fetch(REST + "?on_conflict=kind,id", { method: "POST",
    headers: sbHeaders({ ...JSON_H, prefer: "resolution=merge-duplicates,return=minimal" }),
    body: JSON.stringify(list.map((x) => ({ kind: x.kind, id: x.id, data: x.data, updated_at: at }))) });
  if (!r.ok) { console.error("write", r.status, await r.text()); throw new Fail(502, "db"); }
}
const eq = (k: string, v: string) => `&${k}=eq.${encodeURIComponent(v)}`;
async function remove(kind: string, id: string): Promise<Row[]> {
  const r = await fetch(`${REST}?select=kind,id,data${eq("kind", kind)}${eq("id", id)}`, { method: "DELETE", headers: sbHeaders({ prefer: "return=representation" }) });
  if (!r.ok) { console.error("delete", r.status, await r.text()); throw new Fail(502, "db"); }
  return await r.json();
}
const okDoc = (x: Any): x is Row => x && typeof x.kind === "string" && typeof x.id === "string" && x.id.length > 0 && x.id.length <= 120 &&
  x.data && typeof x.data === "object" && JSON.stringify(x.data).length <= 60_000;
const okScore = (d: Any) => typeof d.slot === "string" && ASSET.test(String(d.asset)) && (EXT.test(String(d.ext)) || d.ext === "mp4") && typeof d.ts === "number";

/* 관리자 암호: 값이 아니라 소금 친 해시만 표(kind sys)에 둔다. sys는 화면에 절대 내려주지 않는다.
   아직 없으면 처음 관리자로 들어온 사람이 정한다. 10분 안에 10번 틀리면 잠시 막는다 */
const WINDOW = 600_000, TRIES = 10;
async function hash(pw: string, salt: string): Promise<string> {
  const k = await crypto.subtle.importKey("raw", new TextEncoder().encode(pw), "PBKDF2", false, ["deriveBits"]);
  const d = await crypto.subtle.deriveBits({ name: "PBKDF2", hash: "SHA-256", salt: new TextEncoder().encode(salt), iterations: 20_000 }, k, 256);
  return Array.from(new Uint8Array(d), (x) => x.toString(16).padStart(2, "0")).join("");
}
async function sys(): Promise<Record<string, Any>> {
  return Object.fromEntries((await rows(eq("kind", "sys"))).map((x) => [x.id, x.data]));
}
async function needAdmin(b: Any, who: string): Promise<void> {
  if (who !== ADMIN) throw new Fail(403, "forbidden");
  const s = await sys(), f = s.fail && Date.now() - s.fail.at < WINDOW ? s.fail : { n: 0, at: Date.now() };
  if (!s.admin) throw new Fail(403, "admin_unset");
  if (f.n >= TRIES) throw new Fail(429, "locked");
  if (typeof b.admin === "string" && b.admin.length <= 60 && same(await hash(b.admin, s.admin.salt), s.admin.hash)) return;
  if (typeof b.admin === "string") await upsert([{ kind: "sys", id: "fail", data: { n: f.n + 1, at: f.at } }]);
  throw new Fail(403, "bad_admin");
}
/* 영상은 관리자에게만 내려준다. 화면이 계속 물어보므로 틀린 횟수는 따로 세어, 관리자 들어오기까지 막히지 않게 한다 */
async function seesVideo(b: Any, who: string): Promise<boolean> {
  if (who !== ADMIN || typeof b.admin !== "string" || !b.admin || b.admin.length > 60) return false;
  const s = await sys(), f = s.failview && Date.now() - s.failview.at < WINDOW ? s.failview : { n: 0, at: Date.now() };
  if (!s.admin || f.n >= TRIES) return false;
  if (same(await hash(b.admin, s.admin.salt), s.admin.hash)) return true;
  await upsert([{ kind: "sys", id: "failview", data: { n: f.n + 1, at: f.at } }]);
  return false;
}
async function state(b: Any, who: string): Promise<unknown> {
  const docs = await rows("&kind=neq.sys");
  return { docs: await seesVideo(b, who) ? docs : docs.filter((d) => !(d.kind === "score" && (d.data as Any)?.ext === "mp4")) };
}
async function adminEnter(b: Any): Promise<unknown> {
  const s = await sys();
  if (typeof b.admin !== "string") return { set: !!s.admin };
  if (!s.admin) {
    if (b.admin.length < 4 || b.admin.length > 60) throw new Fail(400, "short");
    const salt = crypto.randomUUID();
    await upsert([{ kind: "sys", id: "admin", data: { salt, hash: await hash(b.admin, salt) } }]);
  } else await needAdmin(b, ADMIN);
  return { set: true };
}
/* ops: [{op:"put",kind,id,data} | {op:"del",kind,id}] */
async function write(b: Any, who: string): Promise<void> {
  const ops: Any[] = Array.isArray(b.ops) ? b.ops : [];
  if (!ops.length || ops.length > 60) throw new Fail(400, "bad_request");
  const base = (await rows(eq("kind", "base")))[0]?.data as Any;
  if (!base) throw new Fail(409, "empty");
  const admin = who === ADMIN;
  if (admin) await needAdmin(b, who);
  if (!admin && !(Array.isArray(base.members) && base.members.includes(who))) throw new Fail(403, "forbidden");
  for (const o of ops) {
    if (!o || typeof o.kind !== "string" || typeof o.id !== "string" || !o.id || (o.op !== "put" && o.op !== "del")) throw new Fail(400, "bad_request");
    if (MEMBER_KINDS.has(o.kind)) {
      if (o.kind === "read" ? o.id !== who : !o.id.endsWith("|" + who)) throw new Fail(403, "forbidden");
    } else if (!ADMIN_KINDS.has(o.kind) || !admin) throw new Fail(403, "forbidden");
    if (o.op === "put" && (!okDoc(o) || (o.kind === "score" && !okScore(o.data)))) throw new Fail(400, "bad_request");
  }
  for (const o of ops) {
    if (o.op === "put") { await upsert([o]); continue; }
    const gone = await remove(o.kind, o.id);
    if (o.kind === "score") {
      const paths = gone.flatMap((x) => { const d = x.data as Any; return d.ext === "mp4" ? [d.asset + ".mp4", d.asset + ".jpg"] : [d.asset + "." + d.ext]; });
      if (paths.length) await fetch(STORE + "/object/tues", { method: "DELETE", headers: sbHeaders(JSON_H), body: JSON.stringify({ prefixes: paths }) });
    }
  }
}
/* 처음 한 번, 표가 비어 있을 때만 자료를 통째로 넣는다. base를 마지막에 넣으면 끝난다 */
async function assertEmpty(): Promise<void> { if ((await rows(eq("kind", "base"))).length) throw new Fail(409, "not_empty"); }
async function seed(b: Any): Promise<void> {
  await assertEmpty();
  const docs: Any[] = Array.isArray(b.docs) ? b.docs : [];
  if (!docs.length || docs.length > 200 || !docs.every((d) => okDoc(d) && (d.kind === "base" || ADMIN_KINDS.has(d.kind)) && (d.kind !== "score" || okScore(d.data)))) throw new Fail(400, "bad_request");
  await upsert(docs);
}
async function uploadUrl(b: Any, who: string): Promise<unknown> {
  if (b.seed === true) await assertEmpty(); else await needAdmin(b, who);
  if (!EXT.test(String(b.ext))) throw new Fail(400, "bad_request");
  const asset = b.seed === true && ASSET.test(String(b.asset)) ? String(b.asset) : crypto.randomUUID();
  const r = await fetch(`${STORE}/object/upload/sign/tues/${asset}.${b.ext}`, { method: "POST", headers: sbHeaders({ ...JSON_H, "x-upsert": "true" }), body: "{}" });
  const j = await r.json().catch(() => null);
  if (!r.ok || !j?.url) { console.error("sign upload", r.status, JSON.stringify(j)); throw new Fail(502, "storage"); }
  return { asset, url: STORE + j.url };
}
async function urls(b: Any, who: string): Promise<unknown> {
  let paths: string[] = (Array.isArray(b.paths) ? b.paths : []).filter((p: unknown) => typeof p === "string" && /^[0-9a-f-]{16,40}\.(png|jpg|webp|gif|pdf|mp4)$/.test(p)).slice(0, 500);
  if (paths.some((p) => p.endsWith(".mp4")) && !await seesVideo(b, who)) paths = paths.filter((p) => !p.endsWith(".mp4"));
  if (!paths.length) return { urls: {}, ttl: URL_TTL };
  const r = await fetch(STORE + "/object/sign/tues", { method: "POST", headers: sbHeaders(JSON_H), body: JSON.stringify({ expiresIn: URL_TTL, paths }) });
  const j = await r.json().catch(() => null);
  if (!r.ok || !Array.isArray(j)) { console.error("sign", r.status, JSON.stringify(j)); throw new Fail(502, "storage"); }
  const out: Record<string, string> = {};
  for (const x of j) { const u = x.signedURL || x.signedUrl; if (u && x.path) out[x.path] = STORE + u; }
  return { urls: out, ttl: URL_TTL };
}
/* 글 붙여넣기: 관리자가 붙여넣은 공지를 날짜와 칸으로 나눈다 */
async function ai(b: Any, who: string): Promise<unknown> {
  const KEY = Deno.env.get("ANTHROPIC_API_KEY");
  await needAdmin(b, who);
  if (!KEY) throw new Fail(500, "not_configured");
  if (typeof b.prompt !== "string" || b.prompt.length > 40_000) throw new Fail(400, "bad_request");
  const r = await fetch(AI_URL, { method: "POST", headers: { ...JSON_H, "x-api-key": KEY, "anthropic-version": "2023-06-01" },
    body: JSON.stringify({ model: AI_MODEL, max_tokens: 8000, messages: [{ role: "user", content: b.prompt }] }) });
  const j = await r.json().catch(() => null);
  if (!r.ok) {
    const m = String(j?.error?.message || "");
    console.error("anthropic", r.status, m.slice(0, 200));
    throw new Fail(r.status === 429 || r.status === 529 ? 429 : 502, /credit balance|spend limit|usage limit/i.test(m) ? "no_credit" : r.status === 429 || r.status === 529 ? "rate_limited" : "upstream");
  }
  return { text: (j?.content || []).filter((c: Any) => c.type === "text").map((c: Any) => c.text).join("") };
}

function cors(origin: string | null): Record<string, string> {
  const ok = origin && (ORIGINS.includes(origin) || /^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/.test(origin));
  return { "access-control-allow-origin": ok ? origin! : ORIGINS[0], "access-control-allow-headers": "content-type",
    "access-control-allow-methods": "POST, OPTIONS", "access-control-max-age": "86400", "vary": "origin" };
}
function same(a: string, b: string): boolean {
  const x = new TextEncoder().encode(a), y = new TextEncoder().encode(b);
  let d = x.length ^ y.length;
  for (let i = 0; i < Math.max(x.length, y.length); i++) d |= (x[i] ?? 0) ^ (y[i] ?? 0);
  return d === 0;
}

Deno.serve(async (req) => {
  const h = { ...cors(req.headers.get("origin")), ...JSON_H };
  const out = (status: number, body: unknown) => new Response(JSON.stringify(body), { status, headers: h });
  if (req.method === "OPTIONS") return new Response(null, { status: 204, headers: h });
  if (req.method !== "POST") return out(405, { error: "method" });
  const PASS = Deno.env.get("TEAM_PASS");
  if (!PASS) return out(500, { error: "not_configured" });
  let b: Any;
  try { b = await req.json(); } catch { return out(400, { error: "bad_request" }); }
  if (!b || typeof b.pass !== "string" || !same(b.pass, PASS)) {
    await new Promise((r) => setTimeout(r, 1500)); // 암호 맞히기를 느리게
    return out(401, { error: "bad_pass" });
  }
  const who = typeof b.who === "string" ? b.who.slice(0, 40) : "";
  try {
    if (b.action === "state") return out(200, await state(b, who));
    if (b.action === "write") { await write(b, who); return out(200, { ok: true }); }
    if (b.action === "admin") return out(200, await adminEnter(b));
    if (b.action === "urls") return out(200, await urls(b, who));
    if (b.action === "upload") return out(200, await uploadUrl(b, who));
    if (b.action === "seed") { await seed(b); return out(200, { ok: true }); }
    if (b.action === "ai") return out(200, await ai(b, who));
    return out(400, { error: "bad_request" });
  } catch (e) {
    if (e instanceof Fail) return out(e.status, { error: e.code });
    console.error(e);
    return out(502, { error: "server" });
  }
});
