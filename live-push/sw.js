/* Match-stream notices have a separate subscription from the root worker. */
self.addEventListener("install", event => event.waitUntil(self.skipWaiting()));
self.addEventListener("activate", event => event.waitUntil(self.clients.claim()));
function liveVideoURL(value) {
  try {
    const url = new URL(value);
    if (url.protocol === "https:" && !url.username && !url.password && !url.port &&
        ["www.youtube.com", "youtube.com", "m.youtube.com", "youtu.be"].includes(url.hostname)) return url.href;
  } catch (_) {}
  return new URL("/", self.location.origin).href;
}
self.addEventListener("push", event => {
  let data = {};
  try { data = event.data ? event.data.json() : {}; } catch (_) {}
  if (!data || typeof data !== "object") data = {};
  event.waitUntil(self.registration.showNotification(String(data.title || "塚口AFC 配信のお知らせ").slice(0, 160), {
    body: String(data.body || "試合の視聴リンクが届きました。タップして開けます。").slice(0, 500),
    icon: "/icon-512.png", badge: "/icon-192.png", tag: String(data.tag || "afc-live-video").slice(0, 160),
    data: { url: liveVideoURL(data.url) }
  }));
});
self.addEventListener("notificationclick", event => {
  event.notification.close();
  event.waitUntil(self.clients.openWindow(liveVideoURL(event.notification.data && event.notification.data.url)));
});
