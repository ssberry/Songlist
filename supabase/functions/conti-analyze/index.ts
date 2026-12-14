// 콘티 편집기 서버. 팀 암호를 확인한 뒤
//  - 분석: 악보 이미지를 Anthropic에 대신 보내고 답의 글자만 돌려준다.
//  - 보관함(action list/load/save/delete): 작업한 곡을 conti_songs 표와 비공개 저장소 conti에 남기고 꺼낸다.
// API 키와 팀 암호는 Supabase 함수 비밀값(ANTHROPIC_API_KEY, TEAM_PASS)에만 있다.
// 표와 저장소는 서비스 키로만 읽고 쓴다(공개 키로는 막혀 있다).
const API = Deno.env.get("ANTHROPIC_URL") || "https://api.anthropic.com/v1/messages";
const MODEL = Deno.env.get("CONTI_MODEL") || "claude-sonnet-5-5";
const ORIGINS = ["https://ssberry.github.io"];
const MAX_IMAGES = 6, MAX_IMAGE_B64 = 3_000_000, MAX_PROMPT = 12_000;
const MAX_SHEET_B64 = 8_000_000, MAX_STATE = 400_000;
const SB_URL = Deno.env.get("SUPABASE_URL") || "", SB_KEY = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") || "";
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

function sbHeaders(extra: Record<string, string> = {}): Record<string, string> {
  const h: Record<string, string> = { apikey: SB_KEY, ...extra };
  if (SB_KEY.startsWith("eyJ")) h.authorization = "Bearer " + SB_KEY;
  return h;
}
function b64ToBytes(b64: string): Uint8Array<ArrayBuffer> {
  const bin = atob(b64), u = new Uint8Array(new ArrayBuffer(bin.length));
  for (let i = 0; i < bin.length; i++) u[i] = bin.charCodeAt(i);
  return u;
}
function bytesToB64(u: Uint8Array): string {
  let s = "";
  for (let i = 0; i < u.length; i += 0x8000) s += String.fromCharCode(...u.subarray(i, i + 0x8000));
  return btoa(s);
}
function str(v: unknown, n: number): string { return typeof v === "string" ? v.slice(0, n) : ""; }

/* 가사 맞추기: 악보에서 읽은 가사를 웹 검색으로 찾은 가사와 대조해 잘못 읽은 글자만 고친다.
   줄 나눔과 줄 수는 악보 그대로 둔다. 찾지 못하면 그대로 돌려준다 */
// deno-lint-ignore no-explicit-any
async function lyricsFix(b: any): Promise<[number, unknown]> {
  const KEY = Deno.env.get("ANTHROPIC_API_KEY")!;
  const title = str(b.title, 80), secs = b.sections;
  if (!title || !secs || typeof secs !== "object" || JSON.stringify(secs).length > 20_000) return [400, { error: "bad_request" }];
  const prompt =
    "Korean worship song title: " + title + (b.alt ? " (also known as " + str(b.alt, 80) + ")" : "") + "\n" +
    "These lyrics were read by OCR from a printed sheet, so some syllables may be misread. Search the web for the official lyrics of this song and correct ONLY misread or missing characters.\n" +
    "Input JSON: sections -> list of verses -> list of lines (one line per printed staff system):\n" + JSON.stringify(secs) + "\n\n" +
    "Rules: keep exactly the same sections, the same number of verses and the same number of lines in each, in the same order; never move words between lines, never merge or split lines, never add lines. " +
    "Use natural Korean word spacing. If you cannot find this song with confidence, or the sheet clearly uses a different version, return the input unchanged and set found to false.\n" +
    'Reply with ONLY one JSON object: {"found":boolean,"source":string|null,"sections":{...same shape as input...}}';
  // deno-lint-ignore no-explicit-any
  const messages: any[] = [{ role: "user", content: prompt }];
  // deno-lint-ignore no-explicit-any
  let j: any = null;
  for (let turn = 0; turn < 3; turn++) {
    const r = await fetch(API, {
      method: "POST",
      headers: { "content-type": "application/json", "x-api-key": KEY, "anthropic-version": "2023-06-01" },
      body: JSON.stringify({ model: MODEL, max_tokens: 6000, messages,
        tools: [{ type: "web_search_20250305", name: "web_search", max_uses: 3, user_location: { type: "approximate", country: "KR" } }] }),
    });
    j = await r.json().catch(() => null);
    if (!r.ok) {
      const m = String(j?.error?.message || "");
      console.error("lyrics", r.status, m.slice(0, 200));
      return [r.status === 429 ? 429 : 502, { error: /web search/i.test(m) ? "search_disabled" : /credit|limit/i.test(m) ? "no_credit" : "upstream" }];
    }
    if (j.stop_reason !== "pause_turn") break;
    messages.push({ role: "assistant", content: j.content });
  }
  // deno-lint-ignore no-explicit-any
  const text = (j?.content || []).filter((c: any) => c.type === "text").map((c: any) => c.text).join("");
  const a = text.indexOf("{"), z = text.lastIndexOf("}");
  if (a < 0 || z <= a) return [200, { found: false }];
  try { return [200, JSON.parse(text.slice(a, z + 1))]; } catch { return [200, { found: false }]; }
}

/* 보관함. 성공하면 [상태코드, 내용]을 돌려준다 */
// deno-lint-ignore no-explicit-any
async function library(action: string, b: any): Promise<[number, unknown]> {
  if (!SB_URL || !SB_KEY) return [500, { error: "not_configured" }];
  const rest = SB_URL + "/rest/v1/conti_songs", store = SB_URL + "/storage/v1/object/conti/";
  if (action === "list") {
    const r = await fetch(rest + "?select=id,title,song_key,bpm,updated_at&order=updated_at.desc&limit=500", { headers: sbHeaders() });
    if (!r.ok) { console.error("list", r.status, await r.text()); return [502, { error: "db" }]; }
    return [200, { songs: await r.json() }];
  }
  if (action === "load") {
    if (typeof b.id !== "string" || !UUID.test(b.id)) return [400, { error: "bad_request" }];
    const r = await fetch(rest + "?select=*&id=eq." + b.id, { headers: sbHeaders() });
    const rows = r.ok ? await r.json() : null;
    if (!rows) { console.error("load", r.status); return [502, { error: "db" }]; }
    if (!rows.length) return [404, { error: "not_found" }];
    const row = rows[0];
    const im = await fetch(store.replace("/object/conti/", "/object/authenticated/conti/") + row.image_path, { headers: sbHeaders() });
    if (!im.ok) { console.error("image", im.status, await im.text()); return [502, { error: "storage" }]; }
    return [200, { song: { id: row.id, title: row.title, key: row.song_key, bpm: row.bpm, state: row.state, updated_at: row.updated_at },
      image: bytesToB64(new Uint8Array(await im.arrayBuffer())) }];
  }
  if (action === "save") {
    if (!b.state || typeof b.state !== "object" || JSON.stringify(b.state).length > MAX_STATE) return [400, { error: "bad_request" }];
    const meta = { title: str(b.title, 80), song_key: str(b.key, 4), bpm: str(b.bpm, 4), state: b.state, updated_at: new Date().toISOString() };
    if (typeof b.id === "string" && UUID.test(b.id)) {
      const r = await fetch(rest + "?id=eq." + b.id, { method: "PATCH",
        headers: sbHeaders({ "content-type": "application/json", prefer: "return=representation" }), body: JSON.stringify(meta) });
      const rows = r.ok ? await r.json() : null;
      if (!rows) { console.error("update", r.status); return [502, { error: "db" }]; }
      if (!rows.length) return [404, { error: "not_found" }];
      return [200, { id: b.id, updated_at: meta.updated_at }];
    }
    if (typeof b.image !== "string" || !b.image || b.image.length > MAX_SHEET_B64) return [413, { error: "image_rejected" }];
    const id = crypto.randomUUID(), path = "songs/" + id + ".jpg";
    const up = await fetch(store + path, { method: "POST",
      headers: sbHeaders({ "content-type": "image/jpeg", "x-upsert": "true" }), body: new Blob([b64ToBytes(b.image)], { type: "image/jpeg" }) });
    if (!up.ok) { console.error("upload", up.status, await up.text()); return [502, { error: "storage" }]; }
    const r = await fetch(rest, { method: "POST", headers: sbHeaders({ "content-type": "application/json", prefer: "return=minimal" }),
      body: JSON.stringify({ id, ...meta, image_path: path, image_w: Number(b.w) || null, image_h: Number(b.h) || null }) });
    if (!r.ok) { console.error("insert", r.status, await r.text()); return [502, { error: "db" }]; }
    return [200, { id, updated_at: meta.updated_at }];
  }
  if (action === "delete") {
    if (typeof b.id !== "string" || !UUID.test(b.id)) return [400, { error: "bad_request" }];
    const r = await fetch(rest + "?id=eq." + b.id, { method: "DELETE", headers: sbHeaders({ prefer: "return=representation" }) });
    const rows = r.ok ? await r.json() : null;
    if (!rows) return [502, { error: "db" }];
    if (rows[0]?.image_path) {
      await fetch(SB_URL + "/storage/v1/object/conti", { method: "DELETE",
        headers: sbHeaders({ "content-type": "application/json" }), body: JSON.stringify({ prefixes: [rows[0].image_path] }) });
    }
    return [200, { ok: true }];
  }
  return [400, { error: "bad_request" }];
}

function cors(origin: string | null): Record<string, string> {
  const ok = origin && (ORIGINS.includes(origin) || /^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/.test(origin));
  return {
    "access-control-allow-origin": ok ? origin! : ORIGINS[0],
    "access-control-allow-headers": "content-type",
    "access-control-allow-methods": "POST, OPTIONS",
    "vary": "origin",
  };
}
function same(a: string, b: string): boolean {
  const x = new TextEncoder().encode(a), y = new TextEncoder().encode(b);
  let d = x.length ^ y.length;
  for (let i = 0; i < Math.max(x.length, y.length); i++) d |= (x[i] ?? 0) ^ (y[i] ?? 0);
  return d === 0;
}

Deno.serve(async (req) => {
  const h = { ...cors(req.headers.get("origin")), "content-type": "application/json" };
  const out = (status: number, body: unknown) => new Response(JSON.stringify(body), { status, headers: h });
  if (req.method === "OPTIONS") return new Response(null, { status: 204, headers: h });
  if (req.method !== "POST") return out(405, { error: "method" });

  const KEY = Deno.env.get("ANTHROPIC_API_KEY"), PASS = Deno.env.get("TEAM_PASS");
  if (!KEY || !PASS) return out(500, { error: "not_configured" });

  // deno-lint-ignore no-explicit-any
  let body: any;
  try { body = await req.json(); } catch { return out(400, { error: "bad_request" }); }
  if (!body || typeof body.pass !== "string" || !same(body.pass, PASS)) {
    await new Promise((r) => setTimeout(r, 1500)); // 암호 맞히기를 느리게
    return out(401, { error: "bad_pass" });
  }
  if (body.check === true) return out(200, { ok: true }); // 입장 화면의 암호 확인만
  if (body.action === "lyrics") {
    try { const [st, res] = await lyricsFix(body); return out(st, res); }
    catch (e) { console.error("lyrics", e); return out(502, { error: "server" }); }
  }
  if (typeof body.action === "string") {
    try { const [st, res] = await library(body.action, body); return out(st, res); }
    catch (e) { console.error("library", e); return out(502, { error: "server" }); }
  }
  const prompt = body.prompt, images = body.images;
  if (typeof prompt !== "string" || prompt.length > MAX_PROMPT) return out(400, { error: "bad_request" });
  if (!Array.isArray(images) || images.length < 1 || images.length > MAX_IMAGES ||
      images.some((d) => typeof d !== "string" || d.length > MAX_IMAGE_B64)) return out(413, { error: "image_rejected" });

  const content = [
    ...images.map((d) => ({ type: "image", source: { type: "base64", media_type: "image/jpeg", data: d } })),
    { type: "text", text: prompt },
  ];
  let r: Response;
  try {
    r = await fetch(API, {
      method: "POST",
      headers: { "content-type": "application/json", "x-api-key": KEY, "anthropic-version": "2023-06-01" },
      body: JSON.stringify({ model: MODEL, max_tokens: 8000, messages: [{ role: "user", content }] }),
    });
  } catch { return out(502, { error: "upstream" }); }
  const j = await r.json().catch(() => null);
  if (!r.ok) {
    const m = String(j?.error?.message || "");
    const code = /credit balance|spend limit|usage limit/i.test(m) ? "no_credit"
      : r.status === 429 || r.status === 529 ? "rate_limited"
      : r.status === 401 || r.status === 403 ? "server_key"
      : r.status === 404 ? "bad_model" : r.status === 413 ? "image_rejected" : "upstream";
    console.error("anthropic", r.status, m.slice(0, 200));
    return out(code === "rate_limited" ? 429 : 502, { error: code });
  }
  if (!j || j.stop_reason === "refusal") return out(200, { error: "refused" });
  const text = (j.content || []).filter((c: { type: string }) => c.type === "text").map((c: { text: string }) => c.text).join("");
  return out(200, { text });
});
