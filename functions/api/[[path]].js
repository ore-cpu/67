// Cloudflare Pages Function：/api/* 由 Cloudflare 边缘转发到云主机 TMB 服务
const ORIGIN = "https://lhwgq-182-92-95-43.run.pinggy-free.link";

export async function onRequest(context) {
  const { request } = context;
  const url = new URL(request.url);
  const target = new URL(url.pathname + url.search, ORIGIN);

  const headers = new Headers();
  for (const [k, v] of request.headers) {
    const lk = k.toLowerCase();
    if (lk === "host" || lk.startsWith("cf-") || lk === "x-forwarded-proto" || lk === "x-forwarded-for" || lk === "x-real-ip") continue;
    headers.set(k, v);
  }

  const init = { method: request.method, headers, redirect: "manual" };
  if (request.method !== "GET" && request.method !== "HEAD") init.body = request.body;

  const resp = await fetch(target, init);
  const out = new Headers(resp.headers);
  out.delete("content-encoding");
  out.delete("content-length");
  return new Response(resp.body, { status: resp.status, headers: out });
}
