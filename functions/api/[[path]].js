// Cloudflare Pages Function：/api/* 由 Cloudflare 边缘转发到云主机 TMB 服务
// 带重试：pinggy 免费隧道偶发抖动时，自动再试，避免前端拿到 520 页面
const ORIGIN = "https://afjqp-182-92-95-43.run.pinggy-free.link";

async function proxy(request) {
  const url = new URL(request.url);
  const target = new URL(url.pathname + url.search, ORIGIN);

  const headers = new Headers();
  for (const [k, v] of request.headers) {
    const lk = k.toLowerCase();
    if (lk === "host" || lk.startsWith("cf-") || lk === "x-forwarded-proto" || lk === "x-forwarded-for" || lk === "x-real-ip") continue;
    if (lk === "user-agent" || lk.startsWith("sec-") || lk === "referer" || lk === "origin" || lk === "accept-language" || lk === "cookie" || lk === "priority") continue;
    headers.set(k, v);
  }
  headers.set("User-Agent", "tmb-pages-proxy/1.0");

  let body = null;
  if (request.method !== "GET" && request.method !== "HEAD") body = await request.arrayBuffer();

  let resp = null;
  for (let i = 0; i < 3; i++) {
    try {
      resp = await fetch(target, { method: request.method, headers, body, redirect: "manual" });
      break;
    } catch (e) {
      await new Promise(r => setTimeout(r, 400));
    }
  }
  if (!resp) {
    return new Response(JSON.stringify({ error: "服务器隧道暂时连不上，请重试" }), {
      status: 502,
      headers: { "content-type": "application/json; charset=utf-8", "access-control-allow-origin": "*" }
    });
  }

  const out = new Headers(resp.headers);
  out.delete("content-encoding");
  out.delete("content-length");
  return new Response(resp.body, { status: resp.status, headers: out });
}

export async function onRequest(context) { return proxy(context.request); }
