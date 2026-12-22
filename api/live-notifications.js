"use strict";
// Public subscription only; notice sending stays in the score camera's authenticated API.
const BASE = "https://afc-live-notify.vercel.app";
const CHANNEL = "live-azlskgqwl41ovhei";
function validEndpoint(value) {
  try {
    const url = new URL(value);
    return typeof value === "string" && value.length <= 4096 && url.protocol === "https:" &&
      !url.username && !url.password && !url.port &&
      (url.hostname === "fcm.googleapis.com" || /(^|\.)push\.apple\.com$/.test(url.hostname) ||
       /(^|\.)push\.services\.mozilla\.com$/.test(url.hostname) || /(^|\.)notify\.windows\.com$/.test(url.hostname));
  } catch (_) { return false; }
}
async function readBody(req) {
  if (req.body !== undefined) {
    const body = typeof req.body === "string" ? JSON.parse(req.body) : req.body;
    if (JSON.stringify(body).length > 8192) throw new Error("size");
    return body;
  }
  const chunks = []; let size = 0;
  for await (const chunk of req) { size += Buffer.byteLength(chunk); if (size > 8192) throw new Error("size"); chunks.push(Buffer.from(chunk)); }
  return JSON.parse(Buffer.concat(chunks).toString("utf8"));
}
module.exports = async function handler(req, res) {
  res.setHeader("Cache-Control", "no-store");
  if (!["GET", "POST"].includes(req.method)) { res.setHeader("Allow", "GET, POST"); return res.status(405).json({ error: "許可されていない操作です。" }); }
  let url = BASE + "/api/key", options = { redirect: "error", signal: AbortSignal.timeout(10000) };
  if (req.method === "POST") {
    if (req.headers && req.headers["sec-fetch-site"] === "cross-site") return res.status(403).json({ error: "塚口アプリから操作してください。" });
    let body;
    try { body = await readBody(req); } catch (_) { return res.status(400).json({ error: "通知登録情報を確認できませんでした。" }); }
    if (!body || !["subscribe", "unsubscribe"].includes(body.action)) return res.status(400).json({ error: "許可されていない操作です。" });
    const sub = body.subscription;
    if (!sub || !validEndpoint(sub.endpoint)) return res.status(400).json({ error: "通知の接続先が不正です。" });
    const clean = { endpoint: sub.endpoint };
    // The upstream unsubscribe API validates the full subscription, including both keys.
    if (body.action === "subscribe" || body.action === "unsubscribe") {
      const keys = sub.keys || {};
      if (!/^[A-Za-z0-9_-]{87}=?$/.test(keys.p256dh || "") || !/^[A-Za-z0-9_-]{22}={0,2}$/.test(keys.auth || "")) {
        return res.status(400).json({ error: "通知登録の鍵を確認できませんでした。" });
      }
      clean.keys = { p256dh: keys.p256dh, auth: keys.auth };
      clean.expirationTime = null;
    }
    url = BASE + "/api/channels/" + CHANNEL + "/" + body.action;
    options = { ...options, method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(clean) };
  }
  try {
    const upstream = await fetch(url, options);
    if (!upstream.ok) return res.status(502).json({ error: "配信通知を変更できませんでした。時間をおいてもう一度お試しください。" });
    const data = await upstream.json();
    if (req.method === "GET") {
      if (typeof data.key !== "string" || !/^[A-Za-z0-9_-]{87}$/.test(data.key)) throw new Error("key");
      return res.status(200).json({ key: data.key });
    }
    return res.status(200).json({ ok: true });
  } catch (_) {
    return res.status(502).json({ error: "配信通知の登録先に接続できませんでした。時間をおいてもう一度お試しください。" });
  }
};
