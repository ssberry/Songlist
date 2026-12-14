// 콘티 편집기 분석 서버. 팀 암호를 확인한 뒤 악보 이미지를 Anthropic에 대신 보내고 답의 글자만 돌려준다.
// API 키와 팀 암호는 Supabase 함수 비밀값(ANTHROPIC_API_KEY, TEAM_PASS)에만 있다.
const API = Deno.env.get("ANTHROPIC_URL") || "https://api.anthropic.com/v1/messages";
const MODEL = Deno.env.get("CONTI_MODEL") || "claude-sonnet-5-5";
const ORIGINS = ["https://ssberry.github.io"];
const MAX_IMAGES = 6, MAX_IMAGE_B64 = 3_000_000, MAX_PROMPT = 12_000;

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

  let body: { pass?: unknown; check?: unknown; prompt?: unknown; images?: unknown };
  try { body = await req.json(); } catch { return out(400, { error: "bad_request" }); }
  if (typeof body.pass !== "string" || !same(body.pass, PASS)) {
    await new Promise((r) => setTimeout(r, 1500)); // 암호 맞히기를 느리게
    return out(401, { error: "bad_pass" });
  }
  if (body.check === true) return out(200, { ok: true }); // 입장 화면의 암호 확인만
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
