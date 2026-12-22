(function (root) {
  "use strict";
  const SCOPE = "/live-push/";
  const SCRIPT = "/live-push/sw.js?v=1";
  const API = "/api/live-notifications";
  const RECEIPT = "afc_live_notification_subscription_v1";

  function environmentMessage() {
    const apple = /iPhone|iPad|iPod/.test(navigator.userAgent || "") ||
      (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
    const installed = navigator.standalone === true ||
      (typeof root.matchMedia === "function" && root.matchMedia("(display-mode: standalone)").matches);
    if (apple && !installed) return "Safariの共有メニューから塚口アプリを「ホーム画面に追加」し、追加したアイコンから開いて配信通知をONにしてください。";
    if (!root.isSecureContext || !("serviceWorker" in navigator) || !("PushManager" in root) || !("Notification" in root)) {
      return "この画面では通知を登録できません。iPhone・iPadはホーム画面の塚口アプリ、Android・PCは通知に対応したブラウザで開いてください。";
    }
    return "";
  }
  function readReceipt() { try { return root.localStorage.getItem(RECEIPT); } catch (_) { return null; } }
  function writeReceipt(value) { try { root.localStorage.setItem(RECEIPT, value); } catch (_) {} }
  async function api(action, subscription) {
    const response = await root.fetch(API, action ? {
      method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action, subscription }), cache: "no-store", signal: AbortSignal.timeout(15000)
    } : { cache: "no-store", signal: AbortSignal.timeout(15000) });
    const data = await response.json().catch(() => ({}));
    if (!response.ok) throw new Error(data.error || "配信通知の登録先に接続できませんでした。時間をおいてもう一度お試しください。");
    return data;
  }
  function publicKeyBytes(key) {
    if (typeof key !== "string" || !/^[A-Za-z0-9_-]{86,88}$/.test(key)) throw new Error("配信通知の公開鍵を取得できませんでした。");
    const padded = key.replace(/-/g, "+").replace(/_/g, "/") + "=".repeat((4-key.length%4)%4);
    const bytes = Uint8Array.from(atob(padded), ch => ch.charCodeAt(0));
    if (bytes.length !== 65) throw new Error("配信通知の公開鍵が不正です。");
    return bytes;
  }
  function waitForActive(registration) {
    if (registration.active) return Promise.resolve(registration);
    const worker = registration.installing || registration.waiting;
    if (!worker) return Promise.reject(new Error("配信通知を準備できませんでした。アプリを開き直してください。"));
    return new Promise((resolve, reject) => {
      const done = () => { clearTimeout(timer); worker.removeEventListener("statechange", check); };
      const check = () => {
        if (worker.state === "activated") { done(); resolve(registration); }
        else if (worker.state === "redundant") { done(); reject(new Error("配信通知の準備に失敗しました。もう一度お試しください。")); }
      };
      const timer = setTimeout(() => { done(); reject(new Error("配信通知の準備に時間がかかっています。もう一度お試しください。")); }, 12000);
      worker.addEventListener("statechange", check);
      check();
    });
  }
  async function getRegistration(create) {
    // A broad getRegistration(url) can return the root worker. Leave that worker untouched.
    const scopeURL = new URL(SCOPE, root.location.origin).href;
    const registrations = await navigator.serviceWorker.getRegistrations();
    const exact = registrations.find(reg => reg.scope === scopeURL);
    if (!create) return exact || null;
    return waitForActive(exact || await navigator.serviceWorker.register(SCRIPT, { scope: SCOPE }));
  }
  async function status() {
    if (environmentMessage() || Notification.permission !== "granted") return false;
    const registration = await getRegistration(false);
    const sub = registration && await registration.pushManager.getSubscription();
    return !!sub && readReceipt() === sub.endpoint;
  }
  async function subscribe() {
    const unsupported = environmentMessage();
    if (unsupported) throw new Error(unsupported);
    // iOS needs permission requested directly from the button tap, before network/SW awaits.
    const permission = Notification.permission === "granted" ? "granted" : await Notification.requestPermission();
    if (permission !== "granted") throw new Error(permission === "denied"
      ? "通知が許可されていません。端末の設定から塚口アプリの通知を許可してください。"
      : "通知の許可を確認できませんでした。もう一度「配信通知」を押してください。");
    const { key } = await api();
    const bytes = publicKeyBytes(key);
    const registration = await getRegistration(true);
    let sub = await registration.pushManager.getSubscription();
    if (sub && sub.options && sub.options.applicationServerKey) {
      const previous = new Uint8Array(sub.options.applicationServerKey);
      if (previous.length !== bytes.length || previous.some((byte, i) => byte !== bytes[i])) {
        await api("unsubscribe", sub.toJSON());
        if (!await sub.unsubscribe()) throw new Error("以前の配信通知を解除できませんでした。もう一度お試しください。");
        sub = null;
      }
    }
    if (!sub) sub = await registration.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: bytes });
    try {
      await api("subscribe", sub.toJSON());
    } catch (error) {
      // A timed-out registration might still reach the server. Invalidate this dedicated endpoint.
      await sub.unsubscribe().catch(() => false);
      writeReceipt("off");
      throw error;
    }
    writeReceipt(sub.endpoint);
  }
  async function unsubscribe() {
    const registration = await getRegistration(false);
    const sub = registration && await registration.pushManager.getSubscription();
    if (sub) {
      // Keep ON if the server cannot confirm removal; do not show a false success.
      await api("unsubscribe", sub.toJSON());
      await sub.unsubscribe().catch(() => false);
    }
    writeReceipt("off");
  }
  root.AFCLiveNotifications = { status, subscribe, unsubscribe };
  if (!root.preact || !root.preactHooks) return;
  const { h } = root.preact;
  const { useState, useEffect, useRef } = root.preactHooks;
  root.LiveNotificationsButton = function LiveNotificationsButton() {
    const [enabled, setEnabled] = useState(false);
    const [checking, setChecking] = useState(true);
    const [busy, setBusy] = useState(false);
    const [message, setMessage] = useState("");
    const lock = useRef(false);
    const alive = useRef(true);
    useEffect(() => {
      alive.current = true;
      status().then(value => { if (alive.current) setEnabled(value); })
        .catch(() => { if (alive.current) setMessage("配信通知の状態を確認できませんでした。ボタンを押して登録を確認できます。"); })
        .finally(() => { if (alive.current) setChecking(false); });
      return () => { alive.current = false; };
    }, []);
    const toggle = async () => {
      if (lock.current || checking) return;
      lock.current = true; setBusy(true); setMessage("");
      const wasEnabled = enabled;
      try {
        if (wasEnabled) await unsubscribe(); else await subscribe();
        if (alive.current) {
          setEnabled(!wasEnabled);
          setMessage(wasEnabled ? "この端末の配信通知をOFFにしました。" : "配信通知をONにしました。スコアカメラから通知された試合の視聴リンクが届きます。");
        }
      } catch (error) {
        if (alive.current) setMessage(error && error.name === "TimeoutError"
          ? "通知の登録先に接続できませんでした。時間をおいてもう一度お試しください。"
          : (error.message || "配信通知を変更できませんでした。"));
      } finally {
        lock.current = false;
        if (alive.current) setBusy(false);
      }
    };
    return h("span", { style: { display: "inline-flex", position: "relative", flexShrink: 0 } },
      h("button", { type: "button", className: "header-action header-live-notifications", onClick: toggle,
        disabled: checking || busy, "aria-pressed": enabled, "aria-busy": checking || busy,
        "aria-label": enabled ? "Live配信通知をOFFにする" : "Live配信通知をONにする",
        style: { padding: "9px 12px", minHeight: 44, gap: 9, fontSize: 12, fontWeight: 800,
          background: enabled ? "#E6F3ED" : "#fff", color: "#183A59", border: "1px solid " + (enabled ? "#B4D7C7" : "#DFE6EF"), borderRadius: 8 } },
        h("svg", { width: 16, height: 16, viewBox: "0 0 24 24", fill: "none", stroke: "currentColor", strokeWidth: 1.8, "aria-hidden": "true" },
          h("path", { d: "M18 8a6 6 0 0 0-12 0c0 7-3 7-3 9h18c0-2-3-2-3-9M10 21h4" })),
        h("span", {}, "Live配信通知"),
        h("span", { style: { padding: "2px 7px", borderRadius: 4, fontSize: 10, letterSpacing: ".03em",
          background: enabled ? "#557B6C" : "#E9EEF4", color: enabled ? "#fff" : "#52657C" } },
          busy ? "変更中…" : (checking ? "確認中…" : enabled ? "ON" : "OFF"))),
      message && h("span", { role: "status", style: { position: "absolute", top: "calc(100% + 8px)", right: 0,
        zIndex: 1510, width: "min(300px, calc(100vw - 32px))", padding: 12, background: "#fff", color: "#183A59",
        border: "1px solid #DFE6EF", borderRadius: 10, fontSize: 12, fontWeight: 500, lineHeight: 1.7,
        boxShadow: "0 4px 20px rgba(0,0,0,.16)", textAlign: "left" } }, message,
        h("button", { type: "button", onClick: () => setMessage(""), style: { display: "block", margin: "8px 0 0 auto",
          padding: "4px 8px", border: "1px solid #DFE6EF", borderRadius: 6, color: "#183A59", background: "#F7F9FC", fontSize: 11 } }, "閉じる")));
  };
})(window);
