/* Azure Sky player. Vanilla JS, no build step, no analytics.
   Sources: (1) Dropbox /Logic Bounces via PKCE sign-in (off until DROPBOX_APP_KEY is set),
            (2) files added from this iPhone, saved in IndexedDB. */
(() => {
"use strict";
const CFG = window.AZ_CONFIG || {};
const APP_KEY = (CFG.DROPBOX_APP_KEY || "").trim();
const FOLDER = CFG.DROPBOX_FOLDER || "/Logic Bounces";
const ARTIST = CFG.ARTIST || "Azure Sky";
const COVER = "img/cover.jpg";
const AUDIO_EXT = /\.(mp3|wav|aif|aiff|m4a)$/i;
const MAX_OFFLINE_BYTES = 200 * 1024 * 1024; // don't auto-save single files bigger than this
const $ = id => document.getElementById(id);
const audio = $("audio");

/* ---------- icons ---------- */
const P = {
  play:'<svg viewBox="0 0 24 24"><path d="M7 4.5v15a1 1 0 0 0 1.5.86l12-7.5a1 1 0 0 0 0-1.72l-12-7.5A1 1 0 0 0 7 4.5z"/></svg>',
  pause:'<svg viewBox="0 0 24 24"><rect x="5.5" y="4" width="4.5" height="16" rx="1.2"/><rect x="14" y="4" width="4.5" height="16" rx="1.2"/></svg>',
  next:'<svg viewBox="0 0 24 24"><path d="M4 5.2v13.6a.9.9 0 0 0 1.4.75L15 13v5.5a1 1 0 0 0 2 0v-13a1 1 0 0 0-2 0V11L5.4 4.45A.9.9 0 0 0 4 5.2z"/><rect x="18" y="4.5" width="2.4" height="15" rx="1.2"/></svg>',
  prev:'<svg viewBox="0 0 24 24" style="transform:scaleX(-1)"><path d="M4 5.2v13.6a.9.9 0 0 0 1.4.75L15 13v5.5a1 1 0 0 0 2 0v-13a1 1 0 0 0-2 0V11L5.4 4.45A.9.9 0 0 0 4 5.2z"/><rect x="18" y="4.5" width="2.4" height="15" rx="1.2"/></svg>',
  refresh:'<svg viewBox="0 0 24 24"><path d="M12 4a8 8 0 0 1 7.4 5H17a1 1 0 0 0 0 2h4.5a1 1 0 0 0 1-1V5.5a1 1 0 0 0-2 0v1.7A10 10 0 1 0 22 13a1 1 0 0 0-2-.2A8 8 0 1 1 12 4z"/></svg>',
  more:'<svg viewBox="0 0 24 24"><circle cx="5" cy="12" r="2"/><circle cx="12" cy="12" r="2"/><circle cx="19" cy="12" r="2"/></svg>'
};
const setIcon = (el, n) => { el.innerHTML = P[n]; };
setIcon($("refreshBtn"), "refresh"); setIcon($("miniNext"), "next");
setIcon($("prevBtn"), "prev"); setIcon($("nextBtn"), "next");

/* ---------- tiny IndexedDB helper ---------- */
const DB = (() => {
  let p;
  const open = () => p || (p = new Promise((res, rej) => {
    const r = indexedDB.open("azure-sky", 1);
    r.onupgradeneeded = () => { const d = r.result;
      d.createObjectStore("local", { keyPath: "id" });   // files added from this iPhone
      d.createObjectStore("offline", { keyPath: "id" }); // Dropbox tracks saved for offline
    };
    r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error);
  }));
  const tx = async (store, mode, fn) => { const d = await open(); return new Promise((res, rej) => {
    const t = d.transaction(store, mode), s = t.objectStore(store); const out = fn(s);
    t.oncomplete = () => res(out && "result" in out ? out.result : out); t.onerror = () => rej(t.error); t.onabort = () => rej(t.error);
  }); };
  return {
    put: (st, v) => tx(st, "readwrite", s => s.put(v)),
    get: (st, k) => tx(st, "readonly", s => s.get(k)),
    del: (st, k) => tx(st, "readwrite", s => s.delete(k)),
    all: (st) => tx(st, "readonly", s => s.getAll()),
    keys: (st) => tx(st, "readonly", s => s.getAllKeys()),
  };
})();
if (navigator.storage && navigator.storage.persist) navigator.storage.persist().catch(() => {});

/* ---------- state ---------- */
const S = {
  local: [],            // {id,source:'local',name,title,date,size}
  dbx: JSON.parse(localStorage.getItem("az.dbxLib") || "[]"), // cached listing for offline use
  offline: new Set(),   // ids of Dropbox tracks saved on the phone
  queue: [], idx: -1, cur: null, objUrl: null, loadSeq: 0,
  loop: localStorage.getItem("az.loop") === "1",
  speed: parseFloat(localStorage.getItem("az.speed") || "1"),
  q: ""
};
const SPEEDS = [0.75, 1, 1.25, 1.5];
const titleOf = n => n.replace(/\.[^.]+$/, "").replace(/[_]+/g, " ").trim();
const fmtT = s => { if (!isFinite(s) || s < 0) s = 0; s = Math.floor(s); const h = Math.floor(s / 3600), m = Math.floor(s % 3600 / 60), x = String(s % 60).padStart(2, "0"); return h ? `${h}:${String(m).padStart(2,"0")}:${x}` : `${m}:${x}`; };
const fmtB = b => !b ? "" : b > 1e9 ? (b/1e9).toFixed(1)+" GB" : b > 1e6 ? (b/1e6).toFixed(1)+" MB" : Math.round(b/1e3)+" KB";
const fmtD = ms => { const d = new Date(ms), now = new Date(); const o = { month: "short", day: "numeric" }; if (d.getFullYear() !== now.getFullYear()) o.year = "numeric"; return d.toLocaleDateString(undefined, o); };
const esc = s => String(s).replace(/[&<>"']/g, c => ({ "&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;" }[c]));
let toastT; const toast = (m, ms = 2600) => { const t = $("toast"); t.textContent = m; t.hidden = false; clearTimeout(toastT); toastT = setTimeout(() => t.hidden = true, ms); };

/* ---------- Dropbox (PKCE, browser-only tokens) ---------- */
const Dbx = {
  redirectUri() { return location.origin + location.pathname.replace(/index\.html$/, ""); },
  tok() { try { return JSON.parse(localStorage.getItem("az.dbxTok") || "null"); } catch { return null; } },
  saveTok(t) { localStorage.setItem("az.dbxTok", JSON.stringify(t)); },
  connected() { return !!(APP_KEY && this.tok() && this.tok().refresh_token); },
  async signIn() {
    if (!APP_KEY) return;
    const rnd = n => { const a = new Uint8Array(n); crypto.getRandomValues(a); return b64u(a); };
    const verifier = rnd(48), state = rnd(16);
    const challenge = b64u(new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(verifier))));
    localStorage.setItem("az.pkce", JSON.stringify({ verifier, state }));
    const u = new URL("https://www.dropbox.com/oauth2/authorize");
    Object.entries({ client_id: APP_KEY, response_type: "code", redirect_uri: this.redirectUri(),
      code_challenge: challenge, code_challenge_method: "S256", token_access_type: "offline",
      scope: "files.metadata.read files.content.read", state }).forEach(([k, v]) => u.searchParams.set(k, v));
    location.href = u.toString(); // full-page redirect works inside an iOS home-screen app
  },
  async finishRedirect() {
    const qs = new URLSearchParams(location.search);
    if (!qs.has("code") && !qs.has("error")) return;
    history.replaceState(null, "", this.redirectUri());
    const saved = JSON.parse(localStorage.getItem("az.pkce") || "null"); localStorage.removeItem("az.pkce");
    if (qs.has("error")) { toast("Dropbox sign-in was cancelled."); return; }
    if (!APP_KEY || !saved || saved.state !== qs.get("state")) { toast("Dropbox sign-in didn't match. Try again."); return; }
    const r = await fetch("https://api.dropboxapi.com/oauth2/token", { method: "POST", body: new URLSearchParams({
      code: qs.get("code"), grant_type: "authorization_code", client_id: APP_KEY,
      code_verifier: saved.verifier, redirect_uri: this.redirectUri() }) });
    if (!r.ok) { toast("Dropbox sign-in failed."); return; }
    const j = await r.json();
    this.saveTok({ access_token: j.access_token, refresh_token: j.refresh_token, exp: Date.now() + (j.expires_in - 60) * 1000 });
    toast("Dropbox connected.");
  },
  async access() {
    const t = this.tok(); if (!t) throw new Error("signin");
    if (t.access_token && Date.now() < t.exp) return t.access_token;
    const r = await fetch("https://api.dropboxapi.com/oauth2/token", { method: "POST", body: new URLSearchParams({
      grant_type: "refresh_token", refresh_token: t.refresh_token, client_id: APP_KEY }) });
    if (r.status === 400 || r.status === 401) { localStorage.removeItem("az.dbxTok"); throw new Error("signin"); }
    if (!r.ok) throw new Error("net");
    const j = await r.json(); t.access_token = j.access_token; t.exp = Date.now() + (j.expires_in - 60) * 1000; this.saveTok(t);
    return t.access_token;
  },
  async rpc(path, body) {
    const r = await fetch("https://api.dropboxapi.com/2/" + path, { method: "POST",
      headers: { Authorization: "Bearer " + await this.access(), "Content-Type": "application/json" }, body: JSON.stringify(body) });
    if (r.status === 401) { localStorage.removeItem("az.dbxTok"); throw new Error("signin"); }
    if (!r.ok) { const e = new Error("api"); e.detail = await r.text(); throw e; }
    return r.json();
  },
  async list() {
    let j = await this.rpc("files/list_folder", { path: FOLDER, recursive: true, limit: 2000 });
    const out = [...j.entries];
    while (j.has_more) { j = await this.rpc("files/list_folder/continue", { cursor: j.cursor }); out.push(...j.entries); }
    return out.filter(e => e[".tag"] === "file" && AUDIO_EXT.test(e.name)).map(e => ({
      id: "dbx:" + e.id, source: "dbx", path: e.path_lower, name: e.name, title: titleOf(e.name),
      date: Date.parse(e.client_modified || e.server_modified), size: e.size, rev: e.rev,
      folder: e.path_display.slice(FOLDER.length + 1, -e.name.length - 1)
    }));
  },
  async link(path) { return (await this.rpc("files/get_temporary_link", { path })).link; } // 4-hour streaming URL
};
function b64u(a) { let s = ""; a.forEach(b => s += String.fromCharCode(b)); return btoa(s).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, ""); }

function renderDbx() {
  const st = $("dbxStatus"), b = $("dbxBtn");
  if (!APP_KEY) {
    b.disabled = true; b.textContent = "Not connected yet";
    st.className = "src-sub"; st.textContent = "Dropbox sign-in isn't set up yet. Use Add from this iPhone for now.";
  } else if (!Dbx.connected()) {
    b.disabled = false; b.textContent = "Connect Dropbox";
    st.className = "src-sub"; st.textContent = `Sign in once to see everything in ${FOLDER}.`;
  } else {
    b.disabled = false; b.textContent = "Disconnect"; b.className = "btn ghost";
    st.className = "src-sub ok"; st.textContent = `Connected · ${S.dbx.length} track${S.dbx.length === 1 ? "" : "s"} in ${FOLDER}`;
    return;
  }
  b.className = "btn";
}
$("dbxBtn").onclick = () => {
  if (!APP_KEY) return;
  if (Dbx.connected()) { if (confirm("Disconnect Dropbox on this phone? Saved offline tracks stay.")) { localStorage.removeItem("az.dbxTok"); renderDbx(); } return; }
  Dbx.signIn();
};

async function refresh(manual) {
  const btn = $("refreshBtn"); btn.classList.add("spin");
  try {
    S.local = (await DB.all("local")).map(({ blob, ...m }) => m);
    S.offline = new Set(await DB.keys("offline"));
    if (Dbx.connected()) {
      try { S.dbx = await Dbx.list(); localStorage.setItem("az.dbxLib", JSON.stringify(S.dbx)); if (manual) toast("Library up to date."); }
      catch (e) {
        if (e.message === "signin") toast("Dropbox needs you to sign in again.");
        else if (e.detail && e.detail.includes("not_found")) toast(`Can't find ${FOLDER} in Dropbox.`);
        else toast("Offline: showing your saved library.");
      }
    } else if (manual) toast(APP_KEY ? "Connect Dropbox to load Logic bounces." : "Library refreshed.");
  } finally { btn.classList.remove("spin"); renderDbx(); renderList(); }
}
$("refreshBtn").onclick = () => refresh(true);
document.addEventListener("visibilitychange", () => { if (document.visibilityState === "visible" && Dbx.connected()) refresh(false); });

/* ---------- add from this iPhone ---------- */
$("filePick").onchange = async e => {
  const files = [...e.target.files].filter(f => AUDIO_EXT.test(f.name) || (f.type || "").startsWith("audio/"));
  e.target.value = "";
  if (!files.length) { toast("Those weren't audio files."); return; }
  let n = 0;
  for (const f of files) {
    const id = "local:" + f.name + ":" + f.size;
    try { await DB.put("local", { id, source: "local", name: f.name, title: titleOf(f.name), date: f.lastModified || Date.now(), added: Date.now(), size: f.size, type: f.type, blob: f }); n++; }
    catch { toast("Your iPhone is out of space for this app."); break; }
  }
  toast(`Added ${n} track${n === 1 ? "" : "s"}.`); refresh(false);
};

/* ---------- library list ---------- */
function allTracks() {
  const m = new Map(); [...S.dbx, ...S.local].forEach(t => m.set(t.id, t));
  return [...m.values()].sort((a, b) => b.date - a.date || a.title.localeCompare(b.title));
}
function visible() { const q = S.q.trim().toLowerCase(); const a = allTracks(); return q ? a.filter(t => t.name.toLowerCase().includes(q) || (t.folder || "").toLowerCase().includes(q)) : a; }
function renderList() {
  const items = visible(), all = allTracks().length;
  $("count").textContent = all ? (S.q ? `${items.length} of ${all}` : `${all} track${all === 1 ? "" : "s"}`) : "";
  $("empty").hidden = all > 0;
  const curId = S.cur && S.cur.id, paused = audio.paused;
  $("list").innerHTML = items.map(t => {
    const on = t.id === curId;
    const src = t.source === "dbx" ? `<span class="badge dbx">DROPBOX</span>` : `<span class="badge phone">iPHONE</span>`;
    const off = t.source === "dbx" && S.offline.has(t.id) ? " · saved offline" : "";
    const fold = t.folder ? esc(t.folder) + " · " : "";
    return `<li class="trk${on ? " on" + (paused ? " paused" : "") : ""}" data-id="${esc(t.id)}">
      <img class="art" src="${COVER}" alt="" loading="lazy">
      <div class="meta"><div class="t">${on ? '<span class="eq"><i></i><i></i><i></i></span>' : ""}${esc(t.title)}</div>
      <div class="s">${src}${fold}${fmtD(t.date)}${t.size ? " · " + fmtB(t.size) : ""}${off}</div></div>
      <button class="iconbtn more" data-more="${esc(t.id)}" aria-label="More">${P.more}</button></li>`;
  }).join("") || (all ? `<li class="footnote">No tracks match “${esc(S.q)}”.</li>` : "");
}
$("search").oninput = e => { S.q = e.target.value; renderList(); };
$("list").onclick = e => {
  const more = e.target.closest("[data-more]");
  if (more) { trackMenu(more.dataset.more); return; }
  const li = e.target.closest(".trk"); if (!li) return;
  const q = visible(); const i = q.findIndex(t => t.id === li.dataset.id);
  if (S.cur && S.cur.id === li.dataset.id) { togglePlay(); return; }
  S.queue = q; playAt(i);
};
async function trackMenu(id) {
  const t = allTracks().find(x => x.id === id); if (!t) return;
  if (t.source === "local") {
    if (confirm(`Remove “${t.title}” from this iPhone?`)) { await DB.del("local", id); if (S.cur && S.cur.id === id) stop(); refresh(false); }
  } else if (S.offline.has(id)) {
    if (confirm(`Remove the offline copy of “${t.title}”? It stays in Dropbox.`)) { await DB.del("offline", id); refresh(false); }
  } else if (confirm(`Save “${t.title}” on this iPhone for offline listening?`)) { saveOffline(t, true); }
}

/* ---------- embedded cover art (ID3v2 APIC, MP3) ---------- */
async function embeddedArt(blob) {
  try {
    const h = new Uint8Array(await blob.slice(0, 10).arrayBuffer());
    if (h[0] !== 0x49 || h[1] !== 0x44 || h[2] !== 0x33) return null;
    const ver = h[3]; if (ver < 3) return null;
    const ss = (b, o) => (b[o] << 21) | (b[o+1] << 14) | (b[o+2] << 7) | b[o+3];
    const u32 = (b, o) => ((b[o] << 24) >>> 0) + (b[o+1] << 16) + (b[o+2] << 8) + b[o+3];
    const size = ss(h, 6); if (size > 20e6) return null;
    const b = new Uint8Array(await blob.slice(0, size + 10).arrayBuffer());
    let p = 10; if (h[5] & 0x40) p += ver === 4 ? ss(b, 10) : u32(b, 10) + 4;
    while (p + 10 < size + 10) {
      const id = String.fromCharCode(b[p], b[p+1], b[p+2], b[p+3]); if (!/^[A-Z0-9]{4}$/.test(id)) break;
      const fs = ver === 4 ? ss(b, p + 4) : u32(b, p + 4), end = p + 10 + fs;
      if (id === "APIC") {
        let q = p + 10; const enc = b[q++]; let z = q; while (b[z] !== 0 && z < end) z++;
        let mime = String.fromCharCode(...b.slice(q, z)) || "image/jpeg"; if (!mime.includes("/")) mime = "image/" + mime.toLowerCase();
        q = z + 2; // skip null + picture type
        if (enc === 1 || enc === 2) { while (q < end - 1 && !(b[q] === 0 && b[q+1] === 0)) q += 2; q += 2; } else { while (q < end && b[q] !== 0) q++; q++; }
        return new Blob([b.slice(q, end)], { type: mime });
      }
      p = end;
    }
  } catch {}
  return null;
}

/* ---------- playback ---------- */
let artUrl = null;
function setArt(url) {
  [$("npArt"), $("miniArt")].forEach(i => i.src = url || COVER);
  const li = S.cur && document.querySelector(`.trk[data-id="${CSS.escape(S.cur.id)}"] .art`); if (li) li.src = url || COVER;
}
async function sourceFor(t) {
  if (t.source === "local") { const r = await DB.get("local", t.id); return r && r.blob ? { blob: r.blob } : null; }
  const off = await DB.get("offline", t.id); if (off && off.blob && off.rev === t.rev) return { blob: off.blob };
  return { url: await Dbx.link(t.path) };
}
async function saveOffline(t, manual) {
  if (S.offline.has(t.id) || (!manual && t.size > MAX_OFFLINE_BYTES)) return;
  try {
    const r = await fetch(await Dbx.link(t.path)); if (!r.ok) throw 0;
    await DB.put("offline", { id: t.id, rev: t.rev, blob: await r.blob() });
    S.offline.add(t.id); renderList(); if (manual) toast("Saved for offline.");
  } catch { if (manual) toast("Couldn't save that one offline."); }
}
async function playAt(i) {
  if (i < 0 || i >= S.queue.length) return;
  const t = S.queue[i], seq = ++S.loadSeq;
  S.idx = i; S.cur = t; showNowPlaying(t); $("npStatus").textContent = t.source === "dbx" ? "Loading from Dropbox…" : "";
  let src;
  try { src = await sourceFor(t); } catch (e) {
    if (seq !== S.loadSeq) return;
    $("npStatus").textContent = e.message === "signin" ? "Sign in to Dropbox to play this." : "Can't reach Dropbox. Saved tracks still play offline.";
    return;
  }
  if (seq !== S.loadSeq) return;
  if (!src) { toast("That file is missing."); return; }
  if (S.objUrl) URL.revokeObjectURL(S.objUrl); S.objUrl = null;
  if (artUrl) URL.revokeObjectURL(artUrl); artUrl = null; setArt(null);
  if (src.blob) { S.objUrl = URL.createObjectURL(src.blob); audio.src = S.objUrl;
    embeddedArt(src.blob).then(a => { if (a && seq === S.loadSeq) { artUrl = URL.createObjectURL(a); setArt(artUrl); updateSession(); } }); }
  else audio.src = src.url;
  audio.playbackRate = S.speed; audio.defaultPlaybackRate = S.speed; audio.loop = S.loop;
  try { await audio.play(); } catch { /* iOS may need a tap; play button is there */ }
  $("npStatus").textContent = "";
  updateSession(); renderList();
  if (t.source === "dbx" && src.url) saveOffline(t, false); // background copy for offline listening
}
function stop() { audio.pause(); audio.removeAttribute("src"); audio.load(); S.cur = null; S.idx = -1; $("mini").hidden = true; closeSheet(); renderList(); }
function togglePlay() { if (!S.cur) { const q = visible(); if (q.length) { S.queue = q; playAt(0); } return; } audio.paused ? audio.play().catch(() => {}) : audio.pause(); }
function next() { if (!S.queue.length) return; playAt((S.idx + 1) % S.queue.length); }
function prev() { if (audio.currentTime > 3) { audio.currentTime = 0; return; } if (S.queue.length) playAt((S.idx - 1 + S.queue.length) % S.queue.length); }
function showNowPlaying(t) {
  $("mini").hidden = false; $("miniTitle").textContent = t.title; $("npTitle").textContent = t.title;
  const sub = t.source === "dbx" ? "Dropbox" + (t.folder ? " · " + t.folder : "") : "On this iPhone";
  $("miniSub").textContent = ARTIST + " · " + sub; $("npSub").textContent = ARTIST;
  document.title = t.title + " · Azure Sky";
}
function updateSession() {
  if (!("mediaSession" in navigator) || !S.cur) return;
  const abs = u => new URL(u, location.href).href;
  const art = artUrl ? [{ src: artUrl, sizes: "512x512" }] : [
    { src: abs("icons/icon-192.jpg"), sizes: "192x192", type: "image/jpeg" },
    { src: abs("icons/icon-512.jpg"), sizes: "512x512", type: "image/jpeg" }, { src: abs(COVER), sizes: "800x800", type: "image/jpeg" }];
  navigator.mediaSession.metadata = new MediaMetadata({ title: S.cur.title, artist: ARTIST, album: S.cur.folder || "Logic Bounces", artwork: art });
}
function setPos() {
  if (!("mediaSession" in navigator) || !navigator.mediaSession.setPositionState || !isFinite(audio.duration)) return;
  try { navigator.mediaSession.setPositionState({ duration: audio.duration, playbackRate: audio.playbackRate, position: Math.min(audio.currentTime, audio.duration) }); } catch {}
}
if ("mediaSession" in navigator) {
  const h = (a, f) => { try { navigator.mediaSession.setActionHandler(a, f); } catch {} };
  h("play", () => audio.play()); h("pause", () => audio.pause());
  h("previoustrack", prev); h("nexttrack", next);
  h("seekto", d => { audio.currentTime = d.seekTime; setPos(); });
  h("seekbackward", d => { audio.currentTime = Math.max(0, audio.currentTime - (d.seekOffset || 15)); setPos(); });
  h("seekforward", d => { audio.currentTime = Math.min(audio.duration || 0, audio.currentTime + (d.seekOffset || 15)); setPos(); });
}

/* ---------- UI wiring ---------- */
const seek = $("seek"); let dragging = false;
function paint() {
  const d = audio.duration, c = audio.currentTime, p = isFinite(d) && d > 0 ? c / d : 0;
  if (!dragging) { seek.value = Math.round(p * 1000); seek.style.setProperty("--p", p * 100 + "%"); $("tCur").textContent = fmtT(c); }
  $("tDur").textContent = isFinite(d) ? fmtT(d) : "0:00"; $("miniFill").style.width = p * 100 + "%";
}
function paintPlay() {
  const playing = !audio.paused; setIcon($("playBtn"), playing ? "pause" : "play"); setIcon($("miniPlay"), playing ? "pause" : "play");
  $("playBtn").setAttribute("aria-label", playing ? "Pause" : "Play"); $("miniPlay").setAttribute("aria-label", playing ? "Pause" : "Play");
  $("sheet").classList.toggle("paused", !playing);
  if ("mediaSession" in navigator) navigator.mediaSession.playbackState = playing ? "playing" : "paused";
  const li = document.querySelector(".trk.on"); if (li) li.classList.toggle("paused", !playing);
}
audio.addEventListener("timeupdate", paint); audio.addEventListener("durationchange", () => { paint(); setPos(); });
audio.addEventListener("play", paintPlay); audio.addEventListener("pause", paintPlay);
audio.addEventListener("ratechange", setPos); audio.addEventListener("seeked", setPos);
audio.addEventListener("ended", () => { if (!S.loop) next(); });
audio.addEventListener("error", () => { if (S.cur && audio.getAttribute("src")) $("npStatus").textContent = "This iPhone can't play that file type."; });
seek.addEventListener("input", () => { dragging = true; const p = seek.value / 1000; seek.style.setProperty("--p", p * 100 + "%"); $("tCur").textContent = fmtT(p * (audio.duration || 0)); });
seek.addEventListener("change", () => { if (isFinite(audio.duration)) audio.currentTime = seek.value / 1000 * audio.duration; dragging = false; });
$("playBtn").onclick = togglePlay; $("miniPlay").onclick = togglePlay;
$("nextBtn").onclick = next; $("miniNext").onclick = next; $("prevBtn").onclick = prev;
$("back15").onclick = () => audio.currentTime = Math.max(0, audio.currentTime - 15);
$("fwd15").onclick = () => audio.currentTime = Math.min(audio.duration || 0, audio.currentTime + 15);
function paintExtras() {
  $("loopBtn").setAttribute("aria-pressed", S.loop); $("loopBtn").textContent = S.loop ? "Looping track" : "Loop track";
  $("speedBtn").textContent = `Speed ${S.speed}×`;
}
$("loopBtn").onclick = () => { S.loop = !S.loop; audio.loop = S.loop; localStorage.setItem("az.loop", S.loop ? "1" : "0"); paintExtras(); };
$("speedBtn").onclick = () => { S.speed = SPEEDS[(SPEEDS.indexOf(S.speed) + 1) % SPEEDS.length]; audio.playbackRate = S.speed; audio.defaultPlaybackRate = S.speed; localStorage.setItem("az.speed", S.speed); paintExtras(); };
function openSheet() { $("sheet").hidden = false; document.body.style.overflow = "hidden"; }
function closeSheet() { $("sheet").hidden = true; document.body.style.overflow = ""; }
$("miniOpen").onclick = openSheet; $("sheetClose").onclick = closeSheet;
let ty = null; const si = document.querySelector(".sheet-inner");
si.addEventListener("touchstart", e => { ty = e.touches[0].clientY; }, { passive: true });
si.addEventListener("touchend", e => { if (ty !== null && e.changedTouches[0].clientY - ty > 90 && e.target !== seek) closeSheet(); ty = null; });

/* ---------- start ---------- */
setIcon($("playBtn"), "play"); setIcon($("miniPlay"), "play"); paintExtras();
if (!SPEEDS.includes(S.speed)) S.speed = 1;
Dbx.finishRedirect().catch(() => toast("Dropbox sign-in failed.")).finally(() => refresh(false));
if ("serviceWorker" in navigator) navigator.serviceWorker.register("sw.js").catch(() => {});
window.__az = { S, refresh, playAt, openSheet }; // handy for testing
})();
