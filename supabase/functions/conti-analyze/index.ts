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

/* 가사 찾기: 악보에서 잘 못 읽는 가사를 웹에서 찾아온다.
   번안곡처럼 가사 버전이 여럿일 수 있으므로, 찾은 버전들을 악보 그림과 대조해 악보와 가장 맞는 버전을 먼저 둔다.
   줄 나눔은 악보의 줄(오선 단)을 따른다 */
// deno-lint-ignore no-explicit-any
async function lyricsFix(b: any): Promise<[number, unknown]> {
  const KEY = Deno.env.get("ANTHROPIC_API_KEY")!;
  const title = str(b.title, 80), secs = b.sections;
  if (!title || !secs || typeof secs !== "object" || JSON.stringify(secs).length > 20_000) return [400, { error: "bad_request" }];
  const imgs: string[] = Array.isArray(b.images) ? b.images.filter((d: unknown) => typeof d === "string" && d.length <= MAX_IMAGE_B64).slice(0, MAX_IMAGES) : [];
  const prompt =
    "Korean worship song title: " + title + "\n" +
    (imgs.length ? "The images are the printed sheet of this song, top to bottom (red vertical lines were drawn by software over barlines; ignore them).\n" : "") +
    "OCR read the lyrics below from the sheet. OCR is unreliable for this kind of sheet: many syllables are wrong or missing. " +
    "Shape: sections -> verses -> one string per staff system (line of music) that carries lyrics of that section:\n" + JSON.stringify(secs) + "\n\n" +
    "Task:\n" +
    "1. Search the web for the lyrics of this song. Many songs are translations (번안곡) and several Korean lyric versions exist; also look for the version printed on this sheet.\n" +
    "2. Compare every version you find with the sheet" + (imgs.length ? " (read the printed lyrics in the images carefully)" : " (the OCR text)") + ". Decide how closely each version matches the words actually printed on the sheet.\n" +
    "3. For up to 3 versions, ordered from best match to worst, write the lyrics in EXACTLY the input shape: same section keys, same number of verses, same number of lines in each verse. " +
    "Split the words into lines exactly where the sheet's staff systems break them" + (imgs.length ? " (check the images)" : " (follow the OCR lines)") + ". Use natural Korean spacing. No hyphens or melisma dashes.\n" +
    "4. match: 0-100, how well that version agrees with the words printed on the sheet. If no version clearly matches the sheet, still return the closest ones with low match values.\n" +
    "5. If you cannot find this song at all, return found false and no versions.\n" +
    'Reply with ONLY one JSON object: {"found":boolean,"versions":[{"label":string,"source":string,"match":number,"sections":{...same shape as input...}}]}. ' +
    "label: a short Korean description of that version (for example 원곡 번역, 예수전도단 버전, 악보와 같음).";
  const content = [
    ...imgs.map((d) => ({ type: "image", source: { type: "base64", media_type: "image/jpeg", data: d } })),
    { type: "text", text: prompt },
  ];
  // deno-lint-ignore no-explicit-any
  const messages: any[] = [{ role: "user", content }];
  // deno-lint-ignore no-explicit-any
  let j: any = null;
  for (let turn = 0; turn < 3; turn++) {
    const r = await fetch(API, {
      method: "POST",
      headers: { "content-type": "application/json", "x-api-key": KEY, "anthropic-version": "2023-06-01" },
      body: JSON.stringify({ model: MODEL, max_tokens: 12000, messages,
        tools: [{ type: "web_search_20250305", name: "web_search", max_uses: 4, user_location: { type: "approximate", country: "KR" } }] }),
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

/* 유튜브로 송폼 읽기: Gemini API는 공개 유튜브 영상의 소리와 화면을 직접 분석한다(Claude는 소리를 못 듣는다).
   악보에서 읽은 구간별 가사를 같이 주고, 영상에서 실제로 부른 순서를 받아 온다 */
const GEMINI_URL = Deno.env.get("GEMINI_URL") || "https://generativelanguage.googleapis.com/v1beta/interactions";
const GEMINI_MODEL = Deno.env.get("GEMINI_MODEL") || "gemini-3.8-flash";
// deno-lint-ignore no-explicit-any
async function youtubeForm(b: any): Promise<[number, unknown]> {
  const GKEY = Deno.env.get("GEMINI_API_KEY");
  if (!GKEY) return [500, { error: "no_gemini" }];
  const m = String(b.url || "").match(/(?:youtu\.be\/|[?&]v=|\/(?:shorts|live|embed)\/)([A-Za-z0-9_-]{11})/);
  if (!m) return [400, { error: "bad_url" }];
  const uri = "https://www.youtube.com/watch?v=" + m[1];
  const secs = b.sections && typeof b.sections === "object" && JSON.stringify(b.sections).length <= 20_000 ? b.sections : {};
  const start = Math.max(0, Math.floor(Number(b.start) || 0)), span = 600;
  const mmss = (t: number) => Math.floor(t / 60) + ":" + String(t % 60).padStart(2, "0");
  const prompt =
    "Listen to this worship song video and report its song form: the order of sections as actually performed.\n" +
    "Song title: " + (str(b.title, 80) || "(unknown)") + ".\n" +
    (start ? "The video holds several songs. This song starts at about " + mmss(start) + ". Analyse only this one song, from there until it ends (stop when the next song or talking begins).\n" : "") +
    (Object.keys(secs).length
      ? "Sections and lyrics from the team's sheet (section -> verses -> lines). Match what is sung to these to name each part and its verse number:\n" + JSON.stringify(secs) + "\n"
      : "No sheet lyrics are available; name the parts from the music itself.\n") +
    "Section names you may use: Intro, V (verse), P (pre-chorus), C (chorus), B (bridge), Tag, Inter (instrumental between sung parts), Outro, Ending.\n" +
    "Rules:\n" +
    "- List every part in order, including each repeat as its own item (a chorus sung twice in a row is two C items).\n" +
    "- verse: for sung parts with several verses, which verse's lyrics were sung (1, 2, ...); otherwise null.\n" +
    "- start and end: seconds from the beginning of the video.\n" +
    "- bars: for Intro, Inter and Outro, count the bars played; null for sung parts.\n" +
    "- bpm: the tempo in beats per minute if you can tell, else null.\n" +
    "- If the video is not this song, or you cannot hear it, set found to false.\n" +
    'Reply with ONLY one JSON object: {"found":boolean,"bpm":number|null,"parts":[{"section":string,"verse":number|null,"start":number,"end":number,"bars":number|null}]}';
  // deno-lint-ignore no-explicit-any
  const call = (clip: boolean): Promise<Response> => {
    // deno-lint-ignore no-explicit-any
    const video: any = { type: "video", uri };
    if (clip) video.processing = { type: "static", start_offset: start, end_offset: start + span };
    return fetch(GEMINI_URL, {
      method: "POST", signal: AbortSignal.timeout(135_000),
      headers: { "content-type": "application/json", "x-goog-api-key": GKEY },
      body: JSON.stringify({ model: GEMINI_MODEL, input: [video, { type: "text", text: prompt }] }),
    });
  };
  let r: Response;
  try {
    r = await call(start > 0);
    if (r.status === 400 && start > 0) r = await call(false); // 잘라 보내기가 안 되면 통째로 보내고 시작 시각은 지시문으로만
  } catch (e) { console.error("gemini", e); return [504, { error: "yt_timeout" }]; }
  // deno-lint-ignore no-explicit-any
  const j: any = await r.json().catch(() => null);
  if (!r.ok) {
    const msg = String(j?.error?.message || "");
    console.error("gemini", r.status, msg.slice(0, 300));
    return [r.status === 429 ? 429 : 502, { error: r.status === 429 ? "yt_quota" : /private|unlisted|unavailable|not (?:available|found|public)/i.test(msg) ? "yt_private" : r.status === 401 || r.status === 403 ? "gemini_key" : "yt_failed" }];
  }
  let text = typeof j?.output_text === "string" ? j.output_text : "";
  // deno-lint-ignore no-explicit-any
  const grab = (c: any) => { if (c && c.type === "text" && typeof c.text === "string") text += c.text; };
  // deno-lint-ignore no-explicit-any
  if (!text) for (const st of (Array.isArray(j?.steps) ? j.steps : [])) (Array.isArray(st?.content) ? st.content : []).forEach(grab);
  if (!text) (Array.isArray(j?.outputs) ? j.outputs : []).forEach(grab);
  const a = text.indexOf("{"), z = text.lastIndexOf("}");
  if (a < 0 || z <= a) { console.error("gemini shape", JSON.stringify(j).slice(0, 300)); return [200, { found: false }]; }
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
  if (body.action === "youtube") {
    try { const [st, res] = await youtubeForm(body); return out(st, res); }
    catch (e) { console.error("youtube", e); return out(502, { error: "server" }); }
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
