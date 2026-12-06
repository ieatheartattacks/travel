import { firebaseConfig } from "./firebase-config.js";
import { initializeApp } from "https://www.gstatic.com/firebasejs/10.14.1/firebase-app.js";
import {
  getAuth, GoogleAuthProvider, signInWithPopup, signInWithRedirect, getRedirectResult,
  onAuthStateChanged, signOut
} from "https://www.gstatic.com/firebasejs/10.14.1/firebase-auth.js";
import {
  initializeFirestore, persistentLocalCache, persistentMultipleTabManager,
  collection, doc, setDoc, addDoc, updateDoc, deleteDoc, onSnapshot, query, where,
  getDocs, getDoc, writeBatch, arrayUnion, arrayRemove, deleteField
} from "https://www.gstatic.com/firebasejs/10.14.1/firebase-firestore.js";

/* ---------- helpers ---------- */
const $ = (s, el = document) => el.querySelector(s);
const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const safeUrl = (u) => {
  u = String(u || "").trim();
  if (!u) return "";
  try {
    const x = new URL(/^https?:\/\//i.test(u) ? u : "https://" + u);
    return /^https?:$/.test(x.protocol) ? x.href : "";
  } catch { return ""; }
};
const mapsUrl = (a) => "https://www.google.com/maps/search/?api=1&query=" + encodeURIComponent(a);
const telHref = (p) => "tel:" + String(p).replace(/[^\d+]/g, "");
const isEmail = (e) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(e);
const todayStr = () => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`; };
const parseDate = (s) => { const [y, m, d] = String(s).split("-").map(Number); return new Date(y, m - 1, d); };
const fmtDate = (s, opts) => (s ? parseDate(s).toLocaleDateString(undefined, opts || { weekday: "short", month: "short", day: "numeric" }) : "");
const fmtTime = (t) => {
  if (!t) return "";
  const [h, m] = t.split(":").map(Number);
  const d = new Date(2000, 0, 1, h, m);
  return d.toLocaleTimeString(undefined, { hour: "numeric", minute: "2-digit" });
};
const fmtRange = (a, b) => {
  const o = { month: "short", day: "numeric", year: "numeric" };
  if (a && b) return `${fmtDate(a, o)} to ${fmtDate(b, o)}`;
  return a ? fmtDate(a, o) : b ? fmtDate(b, o) : "Dates not set";
};
const addDays = (s, n) => { const d = parseDate(s); d.setDate(d.getDate() + n); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`; };

let toastTimer;
function toast(msg) {
  const t = $("#toast");
  t.textContent = msg;
  t.classList.add("show");
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => t.classList.remove("show"), 2200);
}
async function copyText(text) {
  try { await navigator.clipboard.writeText(text); toast("Copied"); }
  catch {
    const ta = document.createElement("textarea");
    ta.value = text; document.body.appendChild(ta); ta.select();
    try { document.execCommand("copy"); toast("Copied"); } catch { toast("Could not copy"); }
    ta.remove();
  }
}
const fail = (e) => { console.error(e); toast("That did not save. Check your connection and permissions."); };

/* ---------- config check ---------- */
const root = $("#app");
if (String(firebaseConfig.apiKey).startsWith("YOUR_")) {
  root.innerHTML = `<div class="login"><h1>Almost there</h1><p>Open <b>firebase-config.js</b> and paste in your Firebase project settings. SETUP.md walks through it.</p></div>`;
  throw new Error("Firebase config not set");
}

/* ---------- firebase ---------- */
const fbApp = initializeApp(firebaseConfig);
const auth = getAuth(fbApp);
let db;
try {
  db = initializeFirestore(fbApp, { localCache: persistentLocalCache({ tabManager: persistentMultipleTabManager() }) });
} catch (e) {
  console.warn("Offline cache unavailable, continuing without it", e);
  db = initializeFirestore(fbApp, {});
}

if ("serviceWorker" in navigator) {
  window.addEventListener("load", () => navigator.serviceWorker.register("./sw.js").catch(() => {}));
}
const syncOnline = () => { $("#offline").hidden = navigator.onLine; };
window.addEventListener("online", syncOnline);
window.addEventListener("offline", syncOnline);
syncOnline();

/* ---------- state ---------- */
const S = {
  user: null, email: "", trips: new Map(), tripsUnsubs: [],
  tripId: null, trip: null, items: [], tripUnsubs: [], tripError: null, tab: "overview",
  theme: "nature", themeUnsub: null, defaultTheme: "nature",
  prefs: new Map(), prefsLoaded: false, prefsUnsub: null, showArchived: false,
  packing: [], comments: [], todoTouched: false
};


/* ---------- themes ---------- */
const THEMES = [
  { id: "nature", name: "Back to nature", dark: false,
    swatches: ["#393931", "#515f48", "#b3c08b", "#f5efef", "#edd0a8"],
    v: { bg: "#f3f1ea", card: "#ffffff", ink: "#393931", muted: "#5c6355", line: "#dcdfd2", brand: "#515f48", brandInk: "#ffffff", soft: "#e4ebd3", warn: "#7a5210", warnSoft: "#f6e6cb", danger: "#b42318" } },
  { id: "beach", name: "Tropical beach", dark: false,
    swatches: ["#006996", "#0699ba", "#20a4b0", "#8fc2b9", "#e0dcd3"],
    v: { bg: "#f3f2ee", card: "#ffffff", ink: "#0f2e3a", muted: "#52656b", line: "#ddd9d0", brand: "#006996", brandInk: "#ffffff", soft: "#d8ecee", warn: "#7a5210", warnSoft: "#f6e9cf", danger: "#b42318" } },
  { id: "sunset", name: "Sunset shore", dark: true,
    swatches: ["#ffd5a4", "#e9b6b5", "#ba7893", "#5a6cb8", "#342d66"],
    v: { bg: "#2a2457", card: "#342d66", ink: "#fbeee0", muted: "#c8bedf", line: "#4a4382", brand: "#ffd5a4", brandInk: "#2a2457", soft: "#443d7c", warn: "#f2b8b7", warnSoft: "#4d3a66", danger: "#ff9a8d" } },
  { id: "lake", name: "Misty lake", dark: false,
    swatches: ["#86cccc", "#a6b8b0", "#b3b1a4", "#4a6c6b", "#023630"],
    v: { bg: "#eef3f1", card: "#ffffff", ink: "#023630", muted: "#4a6c6b", line: "#d3dedb", brand: "#3e5f5e", brandInk: "#ffffff", soft: "#d9ecea", warn: "#6f5212", warnSoft: "#ece4cc", danger: "#b42318" } },
  { id: "heather", name: "Mountain heather", dark: false,
    swatches: ["#181c14", "#424735", "#915c6d", "#f4bbce", "#e8e8e8"],
    v: { bg: "#f3f1f1", card: "#ffffff", ink: "#181c14", muted: "#5d5a5c", line: "#dedbdc", brand: "#8a5265", brandInk: "#ffffff", soft: "#f8dfe7", warn: "#424735", warnSoft: "#e5e8d5", danger: "#b42318" } },
  { id: "night", name: "City at night", dark: true,
    swatches: ["#ffce6f", "#ff930c", "#5e9a67", "#3c657b", "#323850", "#020204"],
    v: { bg: "#0b0d14", card: "#171b2a", ink: "#f1efe8", muted: "#a7aec4", line: "#2c3350", brand: "#ff930c", brandInk: "#0b0d14", soft: "#2a2f47", warn: "#ffce6f", warnSoft: "#3a3320", danger: "#ff8a7d" } }
];
const CSS_VARS = { bg: "--bg", card: "--card", ink: "--ink", muted: "--muted", line: "--line", brand: "--brand", brandInk: "--brand-ink", soft: "--soft", warn: "--warn", warnSoft: "--warn-soft", danger: "--danger" };
const lsGet = (k) => { try { return localStorage.getItem(k); } catch { return null; } };
const lsSet = (k, v) => { try { localStorage.setItem(k, v); } catch { /* storage unavailable */ } };

function applyTheme(id) {
  const t = THEMES.find((x) => x.id === id) || THEMES[0];
  const r = document.documentElement;
  Object.entries(CSS_VARS).forEach(([k, cssVar]) => r.style.setProperty(cssVar, t.v[k]));
  r.style.colorScheme = t.dark ? "dark" : "light";
  const meta = document.querySelector('meta[name="theme-color"]');
  if (meta) meta.setAttribute("content", t.v.bg);
  S.theme = t.id;
}
const THEME_IDS = THEMES.map((x) => x.id);
const prefRef = (tripId) => doc(db, "users", S.user.uid, "trips", tripId);
function tripPref(id) { return (id && S.prefs.get(id)) || {}; }
function tripTheme(id) {
  if (!id || !S.user) return null;
  const t = S.prefsLoaded ? tripPref(id).theme : lsGet("th-" + S.user.uid + "-" + id);
  return THEME_IDS.includes(t) ? t : null;
}
// The color you see is your pick for this trip, or your default when you haven't picked one.
function refreshTheme() { applyTheme(tripTheme(S.tripId) || S.defaultTheme); syncThemeSheet(); }
function savePref(tripId, patch) {
  const cur = tripPref(tripId);
  const next = { theme: THEME_IDS.includes(cur.theme) ? cur.theme : "", archived: !!cur.archived, ...patch };
  S.prefs.set(tripId, next);
  lsSet("th-" + S.user.uid + "-" + tripId, next.theme);
  setDoc(prefRef(tripId), next).catch(() => {});
}
function chooseTheme(id) {
  if (S.tripId && S.user) {
    savePref(S.tripId, { theme: id === "default" ? "" : id });
    refreshTheme();
    return;
  }
  S.defaultTheme = id;
  applyTheme(id);
  lsSet("th-last", id);
  if (S.user) {
    lsSet("th-" + S.user.uid, id);
    setDoc(doc(db, "users", S.user.uid), { theme: id }).catch(() => {});
  }
}
function startThemeSync() {
  if (S.themeUnsub) S.themeUnsub();
  const cached = lsGet("th-" + S.user.uid);
  S.defaultTheme = THEME_IDS.includes(cached) ? cached : "nature";
  refreshTheme();
  S.themeUnsub = onSnapshot(doc(db, "users", S.user.uid), (snap) => {
    const th = snap.exists() ? snap.data().theme : null;
    if (th && THEME_IDS.includes(th) && th !== S.defaultTheme) {
      S.defaultTheme = th; lsSet("th-" + S.user.uid, th); lsSet("th-last", th);
      refreshTheme();
    }
  }, () => {});
  if (S.prefsUnsub) S.prefsUnsub();
  S.prefsUnsub = onSnapshot(collection(db, "users", S.user.uid, "trips"), (snap) => {
    const m = new Map();
    snap.docs.forEach((d) => m.set(d.id, d.data()));
    S.prefs = m; S.prefsLoaded = true;
    m.forEach((v, k) => lsSet("th-" + S.user.uid + "-" + k, v.theme || ""));
    refreshTheme();
    if (!S.tripId) renderHome();
    else if (S.trip && S.tab === "overview") renderTrip();
  }, () => { S.prefsLoaded = true; });
}
function stopThemeSync() {
  if (S.themeUnsub) { S.themeUnsub(); S.themeUnsub = null; }
  if (S.prefsUnsub) { S.prefsUnsub(); S.prefsUnsub = null; }
  S.prefs = new Map(); S.prefsLoaded = false;
}
const themeChoice = () => (S.tripId ? tripTheme(S.tripId) || "default" : S.defaultTheme);
function syncThemeSheet() {
  document.querySelectorAll(".theme-opt").forEach((b) => b.setAttribute("aria-pressed", String(b.dataset.theme === themeChoice())));
}
function themeSheet() {
  const sheet = $("#sheet");
  const inTrip = !!S.tripId;
  const dflt = THEMES.find((x) => x.id === S.defaultTheme) || THEMES[0];
  sheet.innerHTML = `<div class="scrim"><div class="sheet" role="dialog" aria-modal="true" aria-label="Choose a theme">
    <h2>${inTrip ? "Theme for this trip" : "Your default theme"}</h2>
    <p class="muted small" style="margin:2px 0 0">${inTrip
      ? "Only you see this. Everyone on the trip picks their own look for it, and it follows your Google account to your other devices."
      : "This is the look you get on trips where you haven't picked a color. It follows your Google account to your other devices."}</p>
    <div class="themes">${inTrip ? `<button class="theme-opt" data-theme="default" aria-pressed="false">
      <span><span class="name">Use my default</span><br><span class="sub">Currently ${esc(dflt.name)}</span></span></button>` : ""}
    ${THEMES.map((t) => `<button class="theme-opt" data-theme="${t.id}" aria-pressed="false">
      <span><span class="name">${esc(t.name)}</span><br><span class="sub">${t.dark ? "Dark" : "Light"}</span></span>
      <span class="dots">${t.swatches.map((c) => `<i style="background:${c}"></i>`).join("")}</span></button>`).join("")}</div>
    <div class="btns"><button class="primary" type="button" data-done>Done</button></div></div></div>`;
  const close = () => { sheet.innerHTML = ""; };
  $(".scrim", sheet).onclick = (e) => { if (e.target.classList.contains("scrim")) close(); };
  $("[data-done]", sheet).onclick = close;
  sheet.querySelectorAll(".theme-opt").forEach((b) => b.onclick = () => { chooseTheme(b.dataset.theme); syncThemeSheet(); });
  syncThemeSheet();
}
applyTheme(THEME_IDS.includes(lsGet("th-last")) ? lsGet("th-last") : "nature");

const TABS = [
  { id: "overview", label: "Overview" },
  { id: "today", label: "Today" },
  { id: "todo", label: "To-do", type: "todo" },
  { id: "plan", label: "Plan", type: "plan" },
  { id: "bookings", label: "Bookings", type: "booking" },
  { id: "lodging", label: "Stays", type: "lodging" },
  { id: "food", label: "Food", type: "restaurant" },
  { id: "ideas", label: "Maybe", type: "idea" },
  { id: "packing", label: "Packing", type: "packing", editorsOnly: true },
  { id: "budget", label: "Budget" },
  { id: "notes", label: "Notes", type: "note" }
];
const visibleTabs = () => TABS.filter((x) => !x.editorsOnly || canEdit());

const SCHEMAS = {
  booking: { name: "booking", fields: [
    { k: "kind", label: "Type", t: "select", opts: ["Flight", "Parking", "Rental car", "Train or bus", "Other"] },
    { k: "title", label: "Title", t: "text", req: 1, ph: "United 2251, EWR to PHX" },
    { k: "when", label: "Date and time", t: "text", ph: "Mon 1/24, departs 7:09 AM" },
    { k: "confirmation", label: "Confirmation number", t: "text" },
    { k: "phone", label: "Phone", t: "tel" },
    { k: "address", label: "Address", t: "text" },
    { k: "cost", label: "Cost (optional)", t: "number" },
    { k: "notes", label: "Notes", t: "textarea" }
  ] },
  lodging: { name: "stay", fields: [
    { k: "title", label: "Name", t: "text", req: 1, ph: "Sedona Airbnb" },
    { k: "address", label: "Address", t: "text" },
    { k: "checkIn", label: "Check in date", t: "date" },
    { k: "checkInTime", label: "Check in time (optional)", t: "time" },
    { k: "checkOut", label: "Check out date", t: "date" },
    { k: "checkOutTime", label: "Check out time (optional)", t: "time" },
    { k: "confirmation", label: "Confirmation number", t: "text" },
    { k: "phone", label: "Host or front desk phone", t: "tel" },
    { k: "cost", label: "Cost (optional)", t: "number" },
    { k: "notes", label: "Notes", t: "textarea" }
  ] },
  plan: { name: "plan item", fields: [
    { k: "date", label: "Day", t: "date", req: 1 },
    { k: "time", label: "Start time (optional)", t: "time" },
    { k: "endTime", label: "End time (optional)", t: "time" },
    { k: "title", label: "What", t: "text", req: 1, ph: "Hike, drive, dinner..." },
    { k: "address", label: "Address (opens in Google Maps)", t: "text", ph: "Street, town" },
    { k: "status", label: "Status", t: "select", opts: ["Confirmed", "Maybe"] },
    { k: "cost", label: "Cost (optional)", t: "number" },
    { k: "notes", label: "Notes", t: "textarea" }
  ] },
  idea: { name: "idea", fields: [
    { k: "title", label: "Idea", t: "text", req: 1 },
    { k: "address", label: "Address (opens in Google Maps)", t: "text", ph: "Street, town" },
    { k: "link", label: "Link", t: "url" },
    { k: "notes", label: "Notes", t: "textarea" }
  ] },
  restaurant: { name: "restaurant", fields: [
    { k: "title", label: "Name", t: "text", req: 1 },
    { k: "cuisine", label: "Kind of food", t: "text" },
    { k: "area", label: "Where", t: "text", ph: "Town or neighborhood" },
    { k: "address", label: "Address (opens in Google Maps)", t: "text", ph: "Street, town" },
    { k: "status", label: "Status", t: "select", opts: ["Option", "Booked", "Been there"] },
    { k: "link", label: "Link", t: "url" },
    { k: "phone", label: "Phone", t: "tel" },
    { k: "cost", label: "Cost (optional)", t: "number" },
    { k: "notes", label: "Notes", t: "textarea" }
  ] },
  todo: { name: "to-do", fields: [
    { k: "title", label: "What still needs planning", t: "text", req: 1, ph: "Book rental car, reserve dinner..." },
    { k: "assignee", label: "Who is handling it", t: "select", opts: ["Anyone"] },
    { k: "due", label: "Plan by (optional)", t: "date" },
    { k: "notes", label: "Notes", t: "textarea" }
  ] },
  packing: { name: "packing item", fields: [{ k: "title", label: "Item", t: "text", req: 1 }] },
  note: { name: "note", fields: [
    { k: "title", label: "Title", t: "text", req: 1 },
    { k: "body", label: "Note", t: "textarea" }
  ] }
};

/* ---------- roles ---------- */
function roleOf(t) {
  if (!t || !S.user) return null;
  if (t.ownerUid === S.user.uid) return "owner";
  if ((t.editors || []).includes(S.email)) return "editor";
  if ((t.viewers || []).includes(S.email)) return "viewer";
  return null;
}
const myRole = () => roleOf(S.trip);
const canEdit = () => ["owner", "editor"].includes(myRole());
const isOwner = () => myRole() === "owner";

/* ---------- auth ---------- */
getRedirectResult(auth).catch((e) => { if (e && e.code !== "auth/no-auth-event") console.error(e); });

onAuthStateChanged(auth, (user) => {
  S.user = user;
  S.email = (user && user.email ? user.email : "").toLowerCase();
  if (user) { startTripsListeners(); startThemeSync(); } else { stopTripsListeners(); stopThemeSync(); }
  S.tripId = null; // force the router to re-open the trip with the new identity
  if (user) refreshTheme(); else applyTheme(S.defaultTheme);
  route();
});

async function signIn() {
  const provider = new GoogleAuthProvider();
  provider.setCustomParameters({ prompt: "select_account" });
  try {
    await signInWithPopup(auth, provider);
  } catch (e) {
    if (["auth/popup-blocked", "auth/operation-not-supported-in-this-environment", "auth/web-storage-unsupported"].includes(e.code)) {
      signInWithRedirect(auth, provider);
    } else if (e.code !== "auth/popup-closed-by-user" && e.code !== "auth/cancelled-popup-request") {
      console.error(e); toast("Sign in failed. Try again.");
    }
  }
}

/* ---------- listeners ---------- */
function stopTripsListeners() {
  S.tripsUnsubs.forEach((u) => u()); S.tripsUnsubs = []; S.trips = new Map();
}
function startTripsListeners() {
  stopTripsListeners();
  const col = collection(db, "trips");
  const queries = [
    query(col, where("ownerUid", "==", S.user.uid)),
    query(col, where("editors", "array-contains", S.email)),
    query(col, where("viewers", "array-contains", S.email))
  ];
  const buckets = [new Map(), new Map(), new Map()];
  queries.forEach((q, i) => {
    S.tripsUnsubs.push(onSnapshot(q, (snap) => {
      const m = new Map();
      snap.forEach((d) => m.set(d.id, { id: d.id, ...d.data() }));
      buckets[i] = m;
      const all = new Map();
      buckets.forEach((b) => b.forEach((v, k) => all.set(k, v)));
      S.trips = all;
      if (!S.tripId) renderHome();
    }, (err) => console.error("trip list", err)));
  });
}
function stopTripListeners() { S.tripUnsubs.forEach((u) => u()); S.tripUnsubs = []; }

function openTrip(id) {
  if (S.tripId === id) return;
  stopTripListeners();
  S.tripId = id; S.trip = null; S.items = []; S.tripError = null; S.tab = "overview";
  S.packing = []; S.comments = []; S.opened = false; S.migrating = false;
  refreshTheme();
  root.innerHTML = `<p class="muted center pad">Opening trip...</p>`;
  S.tripUnsubs.push(onSnapshot(doc(db, "trips", id), (snap) => {
    if (!snap.exists()) {
      S.trip = null;
      S.tripError = snap.metadata.fromCache
        ? "This trip isn't saved on this device yet. Open it once while online."
        : "This trip doesn't exist, or you haven't been invited to it.";
    } else {
      S.trip = { id, ...snap.data() };
      S.tripError = roleOf(S.trip) ? null : "You haven't been invited to this trip. Ask the owner to add " + S.email + ".";
      if (!S.opened && roleOf(S.trip)) {
        S.opened = true;
        const today = todayStr();
        if (S.trip.startDate && S.trip.startDate <= today && (S.trip.endDate || S.trip.startDate) >= today) S.tab = "today";
      }
      migratePacking();
    }
    renderTrip();
  }, () => {
    S.trip = null;
    S.tripError = "You can't open this trip. Ask the owner to invite " + (S.email || "your Google account") + ".";
    renderTrip();
  }));
  S.tripUnsubs.push(onSnapshot(collection(db, "trips", id, "items"), (snap) => {
    S.items = snap.docs.map((d) => ({ id: d.id, ...d.data() }));
    migratePacking();
    const tb = $('.tab[data-tab="todo"]');
    if (tb) tb.textContent = "To-do" + (openTodos() ? ` (${openTodos()})` : "");
    renderList();
  }, () => {}));
  // Packing lists are private: this only ever asks for your own items.
  S.tripUnsubs.push(onSnapshot(query(collection(db, "trips", id, "packing"), where("uid", "==", S.user.uid)), (snap) => {
    S.packing = snap.docs.map((d) => ({ id: d.id, ...d.data() }));
    if (S.tab === "packing") renderList();
  }, () => { S.packing = []; }));
  S.tripUnsubs.push(onSnapshot(collection(db, "trips", id, "comments"), (snap) => {
    S.comments = snap.docs.map((d) => ({ id: d.id, ...d.data() }));
    refreshCommentSheet();
    if (S.tab === "food" || S.tab === "ideas") renderList();
  }, () => {}));
}

// Packing items made before lists became private move into the owner's own list, once.
function migratePacking() {
  if (S.migrating || !S.trip || !S.user || !isOwner()) return;
  const old = S.items.filter((i) => i.type === "packing");
  if (!old.length) return;
  S.migrating = true;
  const b = writeBatch(db);
  old.forEach((i) => {
    b.set(doc(collection(db, "trips", S.tripId, "packing")), { title: i.title, done: !!i.done, uid: S.user.uid, createdAt: i.createdAt || Date.now() });
    b.delete(doc(db, "trips", S.tripId, "items", i.id));
  });
  b.commit().catch(() => { S.migrating = false; });
}

/* ---------- router ---------- */
function route() {
  if (!S.user) { stopTripListeners(); S.tripId = null; renderLogin(); return; }
  const m = location.hash.match(/^#\/trip\/([A-Za-z0-9]+)/);
  if (m) openTrip(m[1]);
  else { stopTripListeners(); S.tripId = null; S.trip = null; refreshTheme(); renderHome(); }
}
window.addEventListener("hashchange", route);

/* ---------- login and home ---------- */
function renderLogin() {
  root.innerHTML = `<div class="login">
    <h1>Travel Hub</h1>
    <p>Trip itineraries you can share with the people who need them. Sign in with Google to see trips you own or were invited to.</p>
    <button class="primary" id="signin">Sign in with Google</button>
  </div>`;
  $("#signin").onclick = signIn;
}

function tripCard(t, archived) {
  const role = roleOf(t);
  const label = role === "owner" ? "Owner" : role === "editor" ? "Can edit" : "View only";
  return `<a class="card tap" href="#/trip/${t.id}" style="text-decoration:none;color:inherit">
    <div class="row"><span class="title">${esc(t.title || "Untitled trip")}</span><span class="chip ${role === "viewer" ? "muted" : ""}">${label}</span></div>
    <div class="meta">${esc(fmtRange(t.startDate, t.endDate))}</div>
    ${role !== "owner" ? `<div class="meta">Shared by ${esc(t.ownerEmail)}</div>` : ""}
  </a>${archived ? `<div class="actions" style="margin:-2px 2px 10px"><button class="mini" data-unarchive="${t.id}">Restore to my trips</button></div>` : ""}`;
}

function renderHome() {
  if (!S.user) return;
  const today = todayStr();
  const everything = [...S.trips.values()];
  const archivedTrips = everything.filter((t) => tripPref(t.id).archived).sort((a, b) => (b.startDate || "").localeCompare(a.startDate || ""));
  const all = everything.filter((t) => !tripPref(t.id).archived);
  const upcoming = all.filter((t) => !(t.endDate || t.startDate) || (t.endDate || t.startDate) >= today)
    .sort((a, b) => (a.startDate || "9999").localeCompare(b.startDate || "9999"));
  const past = all.filter((t) => (t.endDate || t.startDate) && (t.endDate || t.startDate) < today)
    .sort((a, b) => (b.startDate || "").localeCompare(a.startDate || ""));
  root.innerHTML = `
    <div class="top"><h1>Travel Hub</h1><button class="iconbtn" id="themebtn">Theme</button><button class="iconbtn" id="signout" title="Sign out">Sign out</button></div>
    <main>
      <p class="muted small" style="margin:10px 2px">Signed in as ${esc(S.email)}</p>
      ${all.length === 0 && !archivedTrips.length ? `<div class="empty">No trips yet. Tap <b>New trip</b> to start one, or ask a friend to invite ${esc(S.email)}.</div>` : ""}
      ${upcoming.length ? `<div class="section-title">Upcoming and undated</div>${upcoming.map((t) => tripCard(t)).join("")}` : ""}
      ${past.length ? `<div class="section-title">Past</div>${past.map((t) => tripCard(t)).join("")}` : ""}
      ${archivedTrips.length ? `<div class="actions" style="margin-top:22px"><button class="mini" id="togarch" aria-expanded="${S.showArchived}">${S.showArchived ? "Hide" : "Show"} archived trips (${archivedTrips.length})</button></div>
        ${S.showArchived ? archivedTrips.map((t) => tripCard(t, true)).join("") : ""}` : ""}
    </main>
    <button class="primary fab" id="newtrip">+ New trip</button>`;
  $("#signout").onclick = () => signOut(auth);
  $("#themebtn").onclick = themeSheet;
  $("#newtrip").onclick = newTripSheet;
  if ($("#togarch")) $("#togarch").onclick = () => { S.showArchived = !S.showArchived; renderHome(); };
}
document.addEventListener("click", (e) => {
  const u = e.target.closest("[data-unarchive]");
  if (u && S.user) { savePref(u.dataset.unarchive, { archived: false }); renderHome(); toast("Restored"); }
});

function newTripSheet() {
  openForm({
    heading: "New trip",
    fields: [
      { k: "title", label: "Trip name", t: "text", req: 1, ph: "Arizona with Libby" },
      { k: "startDate", label: "Start date", t: "date" },
      { k: "endDate", label: "End date", t: "date" }
    ],
    values: {},
    onSave: (v) => {
      if (v.startDate && v.endDate && v.endDate < v.startDate) { toast("End date is before the start date"); return false; }
      const ref = doc(collection(db, "trips"));
      setDoc(ref, {
        title: v.title, startDate: v.startDate || "", endDate: v.endDate || "", travelers: "",
        ownerUid: S.user.uid, ownerEmail: S.email, editors: [], viewers: [], createdAt: Date.now()
      }).catch(fail);
      location.hash = "#/trip/" + ref.id;
      return true;
    }
  });
}

/* ---------- trip view ---------- */
function renderTrip() {
  if (!S.tripId) return;
  const t = S.trip;
  if (!t || !roleOf(t)) {
    root.innerHTML = `<div class="top"><button class="iconbtn" id="back">&lsaquo; Trips</button><h1>Trip</h1><button class="iconbtn" id="themebtn">Theme</button></div>
      <div class="empty">${esc(S.tripError || "Loading...")}</div>`;
    $("#back").onclick = () => { location.hash = "#/"; };
    $("#themebtn").onclick = themeSheet;
    return;
  }
  if (S.tab === "packing" && !canEdit()) S.tab = "overview";
  // Don't clobber the overview form while someone is typing in it.
  if ((S.tab === "overview" || S.tab === "budget") && $("#content") && $("#content").contains(document.activeElement) && document.activeElement.matches("input,textarea,select")) return;

  const role = myRole();
  const roleLabel = role === "owner" ? "Owner" : role === "editor" ? "Can edit" : "View only";
  root.innerHTML = `
    <div class="top"><button class="iconbtn" id="back" aria-label="Back to trips">&lsaquo; Trips</button>
      <h1>${esc(t.title || "Untitled trip")}</h1><span class="chip ${role === "viewer" ? "muted" : ""}">${roleLabel}</span><button class="iconbtn" id="themebtn">Theme</button></div>
    <nav class="tabs" role="tablist">${visibleTabs().map((x) => `<button class="tab" role="tab" data-tab="${x.id}" aria-selected="${x.id === S.tab}">${x.label}${x.id === "todo" && openTodos() ? ` (${openTodos()})` : ""}</button>`).join("")}</nav>
    <main id="content"></main>`;
  $("#back").onclick = () => { location.hash = "#/"; };
  $("#themebtn").onclick = themeSheet;
  root.querySelectorAll(".tab").forEach((b) => b.onclick = () => { S.tab = b.dataset.tab; renderTrip(); window.scrollTo(0, 0); });
  renderTabShell();
}

function renderTabShell() {
  const c = $("#content");
  if (S.tab === "overview") { renderOverview(c); return; }
  if (S.tab === "today") { renderToday(c); return; }
  if (S.tab === "budget") { renderBudget(c); return; }
  const tab = TABS.find((x) => x.id === S.tab);
  const sc = SCHEMAS[tab.type];
  const quick = (tab.type === "packing" || tab.type === "todo") && canEdit();
  c.innerHTML = `${tab.type === "plan" ? `<div class="actions" style="margin:12px 0 2px"><button class="mini" id="exportics">Download whole trip (.ics)</button></div>
    <p class="muted small" style="margin:4px 2px 0">Tap Add to Google Calendar on any entry for just that one, or download the whole trip as one calendar file to import.</p>` : ""}
    ${(tab.type === "booking" || tab.type === "lodging") && canEdit() ? `<div class="actions" style="margin:12px 0 2px"><button class="mini js-import" type="button">Import from confirmations</button></div>` : ""}
    ${tab.type === "packing" ? `<p class="muted small" style="margin:12px 2px 0">This is your own list. Nobody else on the trip can see it.</p>` : ""}
    ${tab.type === "todo" ? `<p class="muted small" style="margin:12px 2px 0">Things that still need to be planned. Everyone on the trip sees the same list.</p>` : ""}
    ${quick ? `<form id="quickadd" class="inline" style="margin:10px 0"><input id="quickin" placeholder="${tab.type === "todo" ? "Add a to-do and press enter" : "Add an item and press enter"}" autocomplete="off"><button class="primary" type="submit">Add</button></form>` : ""}
    <div id="list"></div>
    ${canEdit() && tab.type !== "packing" ? `<button class="primary fab" id="add">+ Add ${sc.name}</button>` : ""}`;
  if ($("#add")) $("#add").onclick = () => itemSheet(tab.type, null, defaultsFor(tab.type));
  if ($("#exportics")) $("#exportics").onclick = downloadIcs;
  c.querySelectorAll(".js-import").forEach((b) => b.onclick = importSheet);
  if ($("#quickadd")) $("#quickadd").onsubmit = (e) => {
    e.preventDefault();
    const v = $("#quickin").value.trim();
    if (!v) return;
    if (tab.type === "packing") addDoc(collection(db, "trips", S.tripId, "packing"), { title: v, done: false, uid: S.user.uid, createdAt: Date.now() }).catch(fail);
    else addDoc(collection(db, "trips", S.tripId, "items"), { type: "todo", title: v, assignee: "Anyone", due: "", notes: "", done: false, createdAt: Date.now(), createdBy: S.email }).catch(fail);
    $("#quickin").value = "";
  };
  renderList();
}

function defaultsFor(type) {
  if (type === "plan") return { date: S.trip.startDate || "", status: "Confirmed" };
  if (type === "booking") return { kind: "Flight" };
  if (type === "restaurant") return { status: "Option" };
  if (type === "todo") return { assignee: "Anyone" };
  return {};
}

const link = (href, text, ext) => `<a class="mini" href="${esc(href)}"${ext ? ' target="_blank" rel="noopener noreferrer"' : ""}>${text}</a>`;
const addrLink = (a) => `<div class="meta"><a class="addr" href="${esc(mapsUrl(a))}" target="_blank" rel="noopener noreferrer">${esc(a)}</a></div>`;
const copyBtn = (v, text) => `<button class="mini" data-copy="${esc(v)}">${text}</button>`;

/* ---------- small shared helpers: names, money, times ---------- */
const isHHMM = (v) => /^([01]\d|2[0-3]):[0-5]\d$/.test(v || "");
const showTime = (v) => (isHHMM(v) ? fmtTime(v) : v || "");
const money = (n) => new Intl.NumberFormat(undefined, { style: "currency", currency: "USD" }).format(n);
const hasCost = (i) => typeof i.cost === "number" && isFinite(i.cost) && i.cost > 0;
const parseCost = (x) => { if (x === "" || x == null) return ""; const n = Number(x); return isFinite(n) && n >= 0 && n <= 1e7 ? Math.round(n * 100) / 100 : NaN; };
const costLine = (i) => (hasCost(i) ? `<div class="meta">Cost: <b>${esc(money(i.cost))}</b></div>` : "");
const nameOf = (email) => {
  if (!email || email === "Anyone") return "Anyone";
  if (email === S.email) return "You";
  const p = String(email).split("@")[0].replace(/[._-]+/g, " ");
  return p.charAt(0).toUpperCase() + p.slice(1);
};
const myName = () => {
  const first = ((S.user && S.user.displayName) || "").split(" ")[0];
  if (first) return first;
  const p = String(S.email || "").split("@")[0].replace(/[._-]+/g, " ");
  return p ? p.charAt(0).toUpperCase() + p.slice(1) : "Someone";
};
const openTodos = () => S.items.filter((i) => i.type === "todo" && !i.done).length;

/* Files attached to bookings, stays and restaurants. */
function fileBar(i, edit) {
  const files = Array.isArray(i.files) ? i.files : [];
  if (!files.length && !edit) return "";
  return files.map((f) => `<button class="mini" type="button" data-file="${esc(i.id)}|${esc(f.id)}">${esc(f.name)}</button>`).join("") +
    (edit && files.length < 6 ? `<button class="mini" type="button" data-attach="${esc(i.id)}">+ Attach file</button>` : "");
}
/* Voting and comments on restaurants and ideas. */
function voteBar(i, edit) {
  const votes = i.votes && typeof i.votes === "object" ? i.votes : {};
  const n = Object.keys(votes).length;
  const mine = S.user && votes[S.user.uid];
  const cn = S.comments.filter((c) => c.itemId === i.id).length;
  return (edit ? `<button class="mini" type="button" data-vote="${esc(i.id)}" aria-pressed="${!!mine}">${mine ? "Voted" : "Vote"}${n ? ` (${n})` : ""}</button>` : n ? `<span class="chip">${n} vote${n > 1 ? "s" : ""}</span>` : "") +
    `<button class="mini" type="button" data-comments="${esc(i.id)}">Comments${cn ? ` (${cn})` : ""}</button>`;
}
const voterLine = (i) => {
  const names = Object.values(i.votes && typeof i.votes === "object" ? i.votes : {}).map((v) => String(v).slice(0, 30)).sort();
  return names.length ? `<div class="meta">Votes: ${esc(names.join(", "))}</div>` : "";
};

function renderList() {
  if (!S.trip) return;
  if (S.tab === "today" || S.tab === "budget") {
    const cc = $("#content");
    if (cc && !(cc.contains(document.activeElement) && document.activeElement.matches("input,textarea,select"))) (S.tab === "today" ? renderToday : renderBudget)(cc);
    return;
  }
  const el = $("#list");
  if (!el || S.tab === "overview") return;
  const tab = TABS.find((x) => x.id === S.tab);
  const edit = canEdit();
  const items = tab.type === "packing" ? S.packing : S.items.filter((i) => i.type === tab.type);
  const cardOpen = (i) => `<div class="card ${edit ? "tap" : ""}" data-id="${i.id}"${edit ? ' role="button" tabindex="0"' : ""}>`;
  const act = (...parts) => { const h = parts.filter(Boolean).join(""); return h ? `<div class="actions">${h}</div>` : ""; };
  let html = "";

  if (tab.type === "plan") html = renderPlan(items, cardOpen, edit);
  else if (!items.length && tab.type !== "packing") html = `<div class="empty">Nothing here yet.${edit ? " Tap the button below to add something." : ""}</div>`;
  else if (tab.type === "booking") {
    html = items.sort((a, b) => (a.createdAt || 0) - (b.createdAt || 0)).map((i) => (i.kind === "Flight" && Array.isArray(i.legs) && i.legs.length) ? flightCard(i, cardOpen, edit) : `${cardOpen(i)}
      <div class="row"><span class="title">${esc(i.title)}</span><span class="chip">${esc(i.kind || "Booking")}</span></div>
      ${bookingWhen(i) ? `<div class="meta">${esc(bookingWhen(i))}</div>` : ""}
      ${i.address ? addrLink(i.address) : ""}
      ${i.confirmation ? `<div class="meta">Confirmation: <b>${esc(i.confirmation)}</b></div>` : ""}
      ${costLine(i)}
      ${i.notes ? `<div class="notes">${esc(i.notes)}</div>` : ""}
      ${act(i.confirmation ? copyBtn(i.confirmation, "Copy number") : "", i.phone ? link(telHref(i.phone), "Call " + esc(i.phone)) : "", fileBar(i, edit))}</div>`).join("");
  } else if (tab.type === "lodging") {
    html = items.sort((a, b) => (a.checkIn || "9999").localeCompare(b.checkIn || "9999")).map((i) => `${cardOpen(i)}
      <div class="row"><span class="title">${esc(i.title)}</span></div>
      ${i.address ? addrLink(i.address) : ""}
      <div class="meta">${i.checkIn ? `In: ${esc(fmtDate(i.checkIn))} ${esc(showTime(i.checkInTime))}` : ""}${i.checkIn && i.checkOut ? " &middot; " : ""}${i.checkOut ? `Out: ${esc(fmtDate(i.checkOut))} ${esc(showTime(i.checkOutTime))}` : ""}</div>
      ${i.confirmation ? `<div class="meta">Confirmation: <b>${esc(i.confirmation)}</b></div>` : ""}
      ${costLine(i)}
      ${i.notes ? `<div class="notes">${esc(i.notes)}</div>` : ""}
      ${act(i.confirmation ? copyBtn(i.confirmation, "Copy number") : "", i.phone ? link(telHref(i.phone), "Call") : "", fileBar(i, edit))}</div>`).join("");
  } else if (tab.type === "restaurant") {
    const rank = { "Booked": 0, "Option": 1, "Been there": 2 };
    const nv = (i) => Object.keys(i.votes || {}).length;
    html = items.sort((a, b) => (rank[a.status] ?? 1) - (rank[b.status] ?? 1) || nv(b) - nv(a) || (a.createdAt || 0) - (b.createdAt || 0)).map((i) => `${cardOpen(i)}
      <div class="row"><span class="title">${esc(i.title)}</span><span class="chip ${i.status === "Been there" ? "muted" : ""}">${esc(i.status || "Option")}</span></div>
      <div class="meta">${esc([i.cuisine, i.area].filter(Boolean).join(" · "))}</div>
      ${i.address ? addrLink(i.address) : ""}
      ${costLine(i)}
      ${i.notes ? `<div class="notes">${esc(i.notes)}</div>` : ""}
      ${voterLine(i)}
      ${act(safeUrl(i.link) ? link(safeUrl(i.link), "Website", 1) : "", i.phone ? link(telHref(i.phone), "Call") : "", i.address || i.area || i.title ? link(mapsUrl(i.address || i.title + " " + (i.area || "")), "Map", 1) : "", voteBar(i, edit), fileBar(i, edit))}</div>`).join("");
  } else if (tab.type === "idea") {
    const nv = (i) => Object.keys(i.votes || {}).length;
    html = items.sort((a, b) => nv(b) - nv(a) || (a.createdAt || 0) - (b.createdAt || 0)).map((i) => `${cardOpen(i)}
      <div class="row"><span class="title">${esc(i.title)}</span></div>
      ${i.address ? addrLink(i.address) : ""}
      ${i.notes ? `<div class="notes">${esc(i.notes)}</div>` : ""}
      ${voterLine(i)}
      ${act(safeUrl(i.link) ? link(safeUrl(i.link), "Open link", 1) : "", edit ? `<button class="mini" data-move="${i.id}">Move to a day</button>` : "", voteBar(i, edit))}</div>`).join("");
  } else if (tab.type === "todo") {
    const today = todayStr();
    const byDue = (a, b) => (a.due || "9999").localeCompare(b.due || "9999") || (a.createdAt || 0) - (b.createdAt || 0);
    const open = items.filter((i) => !i.done).sort(byDue);
    const done = items.filter((i) => i.done).sort((a, b) => (a.createdAt || 0) - (b.createdAt || 0));
    const row = (i) => `<div class="check ${i.done ? "done" : ""}">
      <input type="checkbox" data-check="${i.id}" ${i.done ? "checked" : ""} ${edit ? "" : "disabled"} aria-label="Done: ${esc(i.title)}">
      <span class="label"${edit ? ` data-edit-todo="${i.id}" role="button" tabindex="0"` : ""}>${esc(i.title)}
        <span class="meta" style="display:block;font-size:0.86rem;color:var(--muted)">${esc([nameOf(i.assignee || "Anyone")].join(""))}${i.due ? ` &middot; <span ${!i.done && i.due < today ? 'style="color:var(--danger);font-weight:600"' : ""}>${!i.done && i.due < today ? "Overdue, " : "Plan by "}${esc(fmtDate(i.due))}</span>` : ""}</span>
        ${i.notes ? `<span class="meta" style="display:block;font-size:0.86rem;color:var(--muted);white-space:pre-wrap">${esc(i.notes)}</span>` : ""}</span></div>`;
    html = `<div class="section-title">${open.length} to do</div>${open.map(row).join("") || `<div class="empty">Nothing left to plan.</div>`}` +
      (done.length ? `<div class="section-title">Done (${done.length})</div>${done.map(row).join("")}` : "");
  } else if (tab.type === "packing") {
    const sorted = items.sort((a, b) => (a.done === b.done ? (a.createdAt || 0) - (b.createdAt || 0) : a.done ? 1 : -1));
    const done = items.filter((i) => i.done).length;
    html = (items.length ? `<div class="section-title">${done} of ${items.length} packed</div>` : "") +
      (sorted.length ? sorted.map((i) => `<div class="check ${i.done ? "done" : ""}">
        <input type="checkbox" data-pcheck="${i.id}" ${i.done ? "checked" : ""} aria-label="Packed: ${esc(i.title)}">
        <span class="label">${esc(i.title)}</span>
        <button class="iconbtn" data-premove="${i.id}" aria-label="Remove ${esc(i.title)}">&times;</button></div>`).join("") : `<div class="empty">Nothing on your list yet.</div>`);
  } else if (tab.type === "note") {
    html = items.sort((a, b) => (a.createdAt || 0) - (b.createdAt || 0)).map((i) => `${cardOpen(i)}
      <div class="title">${esc(i.title)}</div>${i.body ? `<div class="notes">${esc(i.body)}</div>` : ""}</div>`).join("") ||
      `<div class="empty">No notes yet.${edit ? " Tap the button below to add one." : ""}</div>`;
  }
  el.innerHTML = html;
}

/* Bookings and stays that have a date show up on the timeline by themselves. */
const BOOKING_LABELS = { "Rental car": ["Pick up car: ", "Return car: "], "Parking": ["Parking: ", "Parking ends: "], "Train or bus": ["", "Arrives: "], "Other": ["", "End: "] };

/* ---------- calendar export ---------- */
const ymd = (d) => d.replace(/-/g, "");
const hms = (t) => t.replace(":", "") + "00";
const joinLines = (...a) => a.filter(Boolean).join("\n");
const mkEv = (uid, title, date, time, o = {}) => ({
  uid, title, date, time: time || "", endDate: o.endDate || "", endTime: o.endTime || "",
  location: o.location || "", details: joinLines(o.details, "Trip: " + (S.trip ? S.trip.title : ""))
});
const planEvent = (i) => mkEv(i.id, (i.status === "Maybe" ? "Maybe: " : "") + i.title, i.date, i.time, { details: i.notes, location: i.address, endDate: i.endTime ? i.date : "", endTime: i.endTime });

// Times are "floating" (no time zone), so they land at the same clock time in the calendar's own zone.
function evRange(ev) {
  if (!ev.time) return { allDay: true, start: ymd(ev.date), end: ymd(addDays(ev.date, 1)) };
  let ed = ev.endDate, et = ev.endTime;
  if (!(ed && et && `${ed}T${et}` > `${ev.date}T${ev.time}`)) { // no usable end: default to one hour
    const d = parseDate(ev.date);
    const [h, m] = ev.time.split(":").map(Number);
    d.setHours(h, m + 60);
    ed = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
    et = `${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`;
  }
  return { allDay: false, start: `${ymd(ev.date)}T${hms(ev.time)}`, end: `${ymd(ed)}T${hms(et)}` };
}
function gcalUrl(ev) {
  const r = evRange(ev);
  const q = new URLSearchParams({ action: "TEMPLATE", text: ev.title, dates: r.start + "/" + r.end });
  if (ev.details) q.set("details", ev.details);
  if (ev.location) q.set("location", ev.location);
  return "https://calendar.google.com/calendar/render?" + q.toString();
}
const gcalBtn = (ev) => ev ? `<a class="mini" href="${esc(gcalUrl(ev))}" target="_blank" rel="noopener noreferrer">Add to Google Calendar</a>` : "";

const icsEsc = (s) => String(s || "").replace(/\\/g, "\\\\").replace(/;/g, "\\;").replace(/,/g, "\\,").replace(/\r?\n/g, "\\n");
const icsFold = (line) => { const out = []; while (line.length > 73) { out.push(line.slice(0, 73)); line = " " + line.slice(73); } out.push(line); return out.join("\r\n"); };
function buildIcs(events) {
  const stamp = new Date().toISOString().replace(/[-:]/g, "").replace(/\.\d{3}/, "");
  const L = ["BEGIN:VCALENDAR", "VERSION:2.0", "PRODID:-//Travel Hub//EN", "CALSCALE:GREGORIAN", "METHOD:PUBLISH", "X-WR-CALNAME:" + icsEsc(S.trip.title)];
  events.forEach((ev) => {
    const r = evRange(ev);
    L.push("BEGIN:VEVENT", "UID:" + ev.uid + "@travelhub", "DTSTAMP:" + stamp,
      r.allDay ? "DTSTART;VALUE=DATE:" + r.start : "DTSTART:" + r.start,
      r.allDay ? "DTEND;VALUE=DATE:" + r.end : "DTEND:" + r.end,
      "SUMMARY:" + icsEsc(ev.title));
    if (ev.location) L.push("LOCATION:" + icsEsc(ev.location));
    if (ev.details) L.push("DESCRIPTION:" + icsEsc(ev.details));
    L.push("END:VEVENT");
  });
  L.push("END:VCALENDAR");
  return L.map(icsFold).join("\r\n") + "\r\n";
}
function allEvents() {
  const evs = S.items.filter((i) => i.type === "plan" && i.date).map(planEvent);
  timelineEntries().out.forEach((e) => { if (e.ev) evs.push(e.ev); });
  return evs.sort((a, b) => (a.date + (a.time || "00:00")).localeCompare(b.date + (b.time || "00:00")));
}
function downloadIcs() {
  const evs = allEvents();
  if (!evs.length) { toast("No dated events to export yet"); return; }
  const blob = new Blob([buildIcs(evs)], { type: "text/calendar;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = ((S.trip.title || "trip").replace(/[^\w\- ]+/g, "").trim().replace(/\s+/g, "-") || "trip") + ".ics";
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 3000);
  toast(`Exported ${evs.length} event${evs.length > 1 ? "s" : ""}`);
}

function timelineEntries() {
  const out = [];
  let undated = 0;
  S.items.forEach((i) => {
    if (i.type === "booking" && i.kind === "Flight" && Array.isArray(i.legs) && i.legs.length) {
      let any = false;
      i.legs.forEach((l, idx) => {
        const nextDay = l.arrDate && l.arrDate !== l.depDate;
        if (l.depDate) {
          any = true;
          const route = [l.dep, l.arr].filter(Boolean).join(" to ");
          const title = ["Flight", l.flight].filter(Boolean).join(" ") + (route ? ": " + route : "");
          const arrives = [l.arrTime ? fmtTime(l.arrTime) : "", nextDay ? fmtDate(l.arrDate) : ""].filter(Boolean).join(" ");
          const ev = mkEv(`${i.id}-leg${idx}`, title, l.depDate, l.depTime, {
            endDate: l.arrDate, endTime: l.arrTime, location: /^[A-Z]{3}$/.test(l.dep || "") ? l.dep + " airport" : l.dep,
            details: joinLines(`Departs ${l.dep || "?"}${l.depTime ? " " + fmtTime(l.depTime) : ""}`,
              `Arrives ${l.arr || "?"}${arrives ? " " + arrives : ""} (times are local to each airport)`,
              i.confirmation && "Confirmation: " + i.confirmation, i.notes)
          });
          out.push({ src: i, date: l.depDate, time: l.depTime || "", sort: l.depTime || "23:50", chip: "Flight", title, sub: arrives ? "Arrives " + arrives : "", ev });
        }
        // A flight that lands on a different day gets its own entry on the arrival day.
        // It has no calendar button, because the flight's calendar event already runs through the landing.
        if (nextDay) {
          any = true;
          out.push({ src: i, date: l.arrDate, time: l.arrTime || "", sort: l.arrTime || "23:50", chip: "Flight",
            title: "Arrive" + (l.arr ? " in " + l.arr : "") + (l.flight ? ": Flight " + l.flight : ""), sub: l.dep ? "From " + l.dep : "", ev: null });
        }
      });
      if (!any) undated++;
    } else if (i.type === "booking") {
      if (!i.date) { undated++; return; }
      const lab = BOOKING_LABELS[i.kind] || BOOKING_LABELS.Other;
      const d = joinLines(i.confirmation && "Confirmation: " + i.confirmation, i.phone && "Phone: " + i.phone, i.notes);
      out.push({ src: i, date: i.date, time: i.time || "", sort: i.time || "23:50", chip: i.kind || "Booking", title: lab[0] + i.title, sub: "", addr: i.address,
        ev: mkEv(`${i.id}-start`, lab[0] + i.title, i.date, i.time, { location: i.address, details: d }) });
      if (i.endDate) out.push({ src: i, date: i.endDate, time: i.endTime || "", sort: i.endTime || "23:50", chip: i.kind || "Booking", title: lab[1] + i.title, sub: "",
        ev: mkEv(`${i.id}-end`, lab[1] + i.title, i.endDate, i.endTime, { location: i.address, details: d }) });
    } else if (i.type === "lodging") {
      if (!i.checkIn && !i.checkOut) { undated++; return; }
      const d = (when) => joinLines(when, i.confirmation && "Confirmation: " + i.confirmation, i.phone && "Phone: " + i.phone, i.notes);
      const tIn = isHHMM(i.checkInTime) ? i.checkInTime : "", tOut = isHHMM(i.checkOutTime) ? i.checkOutTime : "";
      if (i.checkIn) out.push({ src: i, date: i.checkIn, time: tIn, timeText: i.checkInTime || "", sort: tIn || "23:58", chip: "Stay", title: "Check in: " + i.title, sub: "", addr: i.address,
        ev: mkEv(`${i.id}-in`, "Check in: " + i.title, i.checkIn, tIn, { location: i.address, details: d(i.checkInTime && "Check in " + showTime(i.checkInTime)) }) });
      if (i.checkOut) out.push({ src: i, date: i.checkOut, time: tOut, timeText: i.checkOutTime || "", sort: tOut || "00:00", chip: "Stay", title: "Check out: " + i.title, sub: "",
        ev: mkEv(`${i.id}-out`, "Check out: " + i.title, i.checkOut, tOut, { location: i.address, details: d(i.checkOutTime && "Check out " + showTime(i.checkOutTime)) }) });
    }
  });
  return { out, undated };
}

function derivedCard(e, edit) {
  const when = e.time ? fmtTime(e.time) : (e.timeText || "Anytime");
  return `<div class="card derived ${edit ? "tap" : ""}" data-id="${e.src.id}"${edit ? ' role="button" tabindex="0"' : ""}>
    <div class="row"><span><span class="time">${esc(when)}</span> <span class="title">${esc(e.title)}</span></span><span class="chip">${esc(e.chip)}</span></div>
    ${e.sub ? `<div class="meta">${esc(e.sub)}</div>` : ""}${e.addr ? addrLink(e.addr) : ""}
    ${e.ev ? `<div class="actions">${gcalBtn(e.ev)}</div>` : ""}</div>`;
}

function planByDate(items, cardOpen, edit) {
  const t = S.trip;
  const byDate = new Map();
  if (t.startDate) {
    const end = t.endDate && t.endDate >= t.startDate ? t.endDate : t.startDate;
    let d = t.startDate, guard = 0;
    while (d <= end && guard++ < 90) { byDate.set(d, []); d = addDays(d, 1); }
  }
  const put = (d, entry) => { if (!byDate.has(d)) byDate.set(d, []); byDate.get(d).push(entry); };
  items.forEach((i) => put(i.date || "", {
    sort: i.time || "23:50", created: i.createdAt || 0,
    html: `${cardOpen(i)}<div class="row"><span><span class="time">${esc(i.time ? fmtTime(i.time) + (i.endTime ? " to " + fmtTime(i.endTime) : "") : "Anytime")}</span> <span class="title">${esc(i.title)}</span></span>
      ${i.status === "Maybe" ? '<span class="chip maybe">Maybe</span>' : ""}</div>
      ${i.address ? addrLink(i.address) : ""}
      ${costLine(i)}
      ${i.notes ? `<div class="notes">${esc(i.notes)}</div>` : ""}
      ${i.date ? `<div class="actions">${gcalBtn(planEvent(i))}</div>` : ""}</div>`
  }));
  const { out, undated } = timelineEntries();
  out.forEach((e) => put(e.date, { sort: e.sort, created: e.src.createdAt || 0, html: derivedCard(e, edit) }));
  return { byDate, undated };
}
const sortEntries = (list) => list.sort((a, b) => a.sort.localeCompare(b.sort) || a.created - b.created);

function renderPlan(items, cardOpen, edit) {
  const t = S.trip;
  const { byDate, undated } = planByDate(items, cardOpen, edit);
  const note = undated ? `<p class="muted small" style="margin:10px 2px">${undated} booking${undated > 1 ? "s or stays have" : " or stay has"} no date yet, so ${undated > 1 ? "they aren't" : "it isn't"} on this timeline.</p>` : "";
  if (!byDate.size) return `${note}<div class="empty">Set the trip dates on the Overview tab to get a day-by-day plan.</div>`;
  const dates = [...byDate.keys()].sort();
  return note + dates.map((d) => {
    const list = sortEntries(byDate.get(d));
    const n = t.startDate && d >= t.startDate ? Math.round((parseDate(d) - parseDate(t.startDate)) / 86400000) + 1 : null;
    return `<div class="day-head"><h3>${d ? esc(fmtDate(d)) : "No day set"}</h3><span class="muted small">${n ? "Day " + n : ""}</span></div>
      ${list.map((x) => x.html).join("") || `<div class="meta" style="margin:4px 2px">Nothing planned yet</div>`}
      ${edit && d ? `<div class="actions"><button class="mini" data-addday="${d}">+ Add to this day</button></div>` : ""}`;
  }).join("");
}

/* ---------- today view ---------- */
function renderToday(c) {
  const t = S.trip, edit = canEdit(), today = todayStr();
  const cardOpen = (i) => `<div class="card ${edit ? "tap" : ""}" data-id="${i.id}"${edit ? ' role="button" tabindex="0"' : ""}>`;
  if (!t.startDate) { c.innerHTML = `<div class="empty">Set the trip dates on the Overview tab and this tab will show what's happening each day.</div>`; return; }
  const end = t.endDate && t.endDate >= t.startDate ? t.endDate : t.startDate;
  const { byDate } = planByDate(S.items.filter((i) => i.type === "plan"), cardOpen, edit);
  const day = (d) => { const l = sortEntries(byDate.get(d) || []); return l.length ? l.map((x) => x.html).join("") : `<div class="meta" style="margin:4px 2px">Nothing planned</div>`; };
  const diff = (a, b) => Math.round((parseDate(b) - parseDate(a)) / 86400000);
  const todos = S.items.filter((i) => i.type === "todo" && !i.done && i.due && i.due <= today && (!i.assignee || i.assignee === "Anyone" || i.assignee === S.email));
  let html = "";
  if (today < t.startDate) {
    const n = diff(today, t.startDate);
    html = `<section class="panel"><h2>${n === 1 ? "Tomorrow" : n + " days to go"}</h2><div class="meta">${esc(t.title)} starts ${esc(fmtDate(t.startDate))}.</div>
      ${openTodos() ? `<div class="actions"><button class="mini" data-gotab="todo">${openTodos()} to-do${openTodos() > 1 ? "s" : ""} still open</button></div>` : ""}</section>
      <div class="day-head"><h3>First day: ${esc(fmtDate(t.startDate))}</h3></div>${day(t.startDate)}`;
  } else if (today > end) {
    html = `<section class="panel"><h2>This trip is over</h2><div class="meta">It ran ${esc(fmtRange(t.startDate, t.endDate))}. You can still look back at everything on the other tabs.</div></section>`;
  } else {
    const n = diff(t.startDate, today) + 1, total = diff(t.startDate, end) + 1;
    const tomorrow = addDays(today, 1);
    html = `<section class="panel"><h2>Day ${n} of ${total}</h2><div class="meta">${esc(fmtDate(today, { weekday: "long", month: "long", day: "numeric" }))}</div></section>
      ${todos.length ? `<div class="section-title">To-dos due</div>${todos.map((i) => `<div class="check"><input type="checkbox" data-check="${i.id}" ${edit ? "" : "disabled"} aria-label="Done: ${esc(i.title)}"><span class="label">${esc(i.title)}</span></div>`).join("")}` : ""}
      <div class="day-head"><h3>Today</h3></div>${day(today)}
      ${tomorrow <= end ? `<div class="day-head"><h3>Tomorrow, ${esc(fmtDate(tomorrow))}</h3></div>${day(tomorrow)}` : ""}`;
  }
  c.innerHTML = html;
  c.querySelectorAll("[data-gotab]").forEach((b) => b.onclick = () => { S.tab = b.dataset.gotab; renderTrip(); window.scrollTo(0, 0); });
}

/* ---------- budget ---------- */
function budgetRows() {
  const groups = { booking: "Bookings", lodging: "Stays", plan: "Plan", restaurant: "Food" };
  const counted = (i) => hasCost(i) && (i.type === "booking" || i.type === "lodging" || (i.type === "plan" && i.status !== "Maybe") || (i.type === "restaurant" && i.status !== "Option"));
  return S.items.filter((i) => groups[i.type] && counted(i)).map((i) => ({ i, group: groups[i.type] }));
}
function renderBudget(c) {
  const t = S.trip, edit = canEdit();
  const rows = budgetRows();
  const total = rows.reduce((a, r) => a + r.i.cost, 0);
  const budget = typeof t.budget === "number" && t.budget > 0 ? t.budget : 0;
  const left = budget - total;
  const by = {};
  rows.forEach((r) => { by[r.group] = (by[r.group] || 0) + r.i.cost; });
  const pct = budget ? Math.min(100, Math.round((total / budget) * 100)) : 0;
  const uncosted = S.items.filter((i) => (i.type === "booking" || i.type === "lodging") && !hasCost(i)).length;
  c.innerHTML = `<section class="panel"><h2>Trip total</h2>
      <div style="font-size:1.8rem;font-weight:700;margin:4px 0" id="b-total">${esc(money(total))}</div>
      ${budget ? `<div class="meta" id="b-left" style="color:${left < 0 ? "var(--danger)" : "var(--muted)"}">${left < 0 ? esc(money(-left)) + " over a " : esc(money(left)) + " left of a "}${esc(money(budget))} budget</div>
        <div style="height:10px;border-radius:999px;background:var(--line);margin-top:8px;overflow:hidden"><div style="height:100%;width:${pct}%;background:${left < 0 ? "var(--danger)" : "var(--brand)"}"></div></div>` : `<div class="meta">No budget set.</div>`}
      ${edit ? `<form id="budgetform" class="inline" style="margin-top:12px"><input id="f-budget" type="number" min="0" step="1" inputmode="decimal" placeholder="Trip budget (optional)" value="${budget || ""}" aria-label="Trip budget"><button class="primary" type="submit">Save</button></form>` : ""}
    </section>
    ${Object.keys(by).length ? `<section class="panel"><h2>By category</h2>${Object.entries(by).map(([g, v]) => `<div class="member"><span class="who">${esc(g)}</span><b>${esc(money(v))}</b></div>`).join("")}</section>` : ""}
    <div class="section-title">Costs</div>
    ${rows.sort((a, b) => b.i.cost - a.i.cost).map((r) => `<div class="card ${edit ? "tap" : ""}" data-id="${r.i.id}"${edit ? ' role="button" tabindex="0"' : ""}><div class="row"><span class="title">${esc(r.i.title)}</span><b>${esc(money(r.i.cost))}</b></div><div class="meta">${esc(r.group)}</div></div>`).join("") || `<div class="empty">Add a cost to a booking, stay, plan item or restaurant and it will show up here.</div>`}
    <p class="muted small" style="margin:12px 2px">Counts bookings, stays, confirmed plan items, and restaurants marked Booked or Been there. Maybe items and restaurant options are left out.${uncosted ? ` ${uncosted} booking${uncosted > 1 ? "s or stays have" : " or stay has"} no cost yet.` : ""}</p>`;
  const f = $("#budgetform");
  if (f) f.onsubmit = (e) => {
    e.preventDefault();
    const raw = $("#f-budget").value.trim();
    const n = raw === "" ? 0 : Number(raw);
    if (!isFinite(n) || n < 0 || n > 1e8) { toast("Budget should be a number"); return; }
    updateDoc(doc(db, "trips", S.tripId), { budget: Math.round(n * 100) / 100 }).catch(fail);
    toast("Saved");
    document.activeElement.blur();
  };
}

/* ---------- overview, sharing ---------- */
function renderOverview(c) {
  const t = S.trip, edit = canEdit(), owner = isOwner();
  const people = [...(t.editors || []).map((e) => ({ e, r: "editor" })), ...(t.viewers || []).map((e) => ({ e, r: "viewer" }))]
    .sort((a, b) => a.e.localeCompare(b.e));
  c.innerHTML = `
    <section class="panel" id="overview"><h2>Trip details</h2>
    ${edit ? `<form id="details">
      <label for="f-title">Trip name</label><input id="f-title" value="${esc(t.title)}" required maxlength="200">
      <label for="f-start">Start date</label><input id="f-start" type="date" value="${esc(t.startDate)}">
      <label for="f-end">End date</label><input id="f-end" type="date" value="${esc(t.endDate)}">
      <label for="f-trav">Travelers</label><textarea id="f-trav" placeholder="Names, phone numbers, home addresses if you want them here">${esc(t.travelers)}</textarea>
      <div class="btns" style="margin-top:14px"><button class="primary" type="submit">Save details</button></div></form>`
      : `<div class="meta">${esc(fmtRange(t.startDate, t.endDate))}</div>${t.travelers ? `<div class="notes">${esc(t.travelers)}</div>` : ""}`}
    </section>
    ${edit ? `<section class="panel"><h2>Import bookings</h2>
      <p class="muted small" style="margin:2px 0 10px">Paste a block that Claude made from your confirmation emails and add all your flights, stays and bookings at once.</p>
      <button class="secondary js-import" type="button">Import bookings</button></section>` : ""}
    ${owner ? `<section class="panel"><h2>Who has access</h2>
      <p class="muted small" style="margin:2px 0 8px">Only people you add here can open this trip. They sign in with the Google account for the email you enter. Editors can change the trip. Viewers can only read it. Only you can invite people.</p>
      <div class="member"><span class="who">${esc(t.ownerEmail)} (you)</span><span class="chip">Owner</span></div>
      ${people.map((p) => `<div class="member"><span class="who">${esc(p.e)}</span>
        <select data-role="${esc(p.e)}" aria-label="Role for ${esc(p.e)}"><option value="editor" ${p.r === "editor" ? "selected" : ""}>Can edit</option><option value="viewer" ${p.r === "viewer" ? "selected" : ""}>View only</option></select>
        <button class="iconbtn" data-kick="${esc(p.e)}" aria-label="Remove ${esc(p.e)}">&times;</button></div>`).join("")}
      <form id="invite" style="margin-top:12px">
        <label for="inv-email">Invite by Google email</label>
        <div class="inline"><input id="inv-email" type="email" inputmode="email" autocapitalize="none" autocomplete="off" placeholder="name@gmail.com" required>
        <select id="inv-role" style="width:auto" aria-label="Role"><option value="viewer">View only</option><option value="editor">Can edit</option></select></div>
        <div class="btns" style="margin-top:10px;display:flex;gap:8px;flex-wrap:wrap"><button class="primary" type="submit">Add person</button>
        <button class="secondary" type="button" id="copyinvite">Copy invite message</button></div>
      </form></section>
      <section class="panel"><h2>Delete trip</h2><p class="muted small">This removes the trip and everything in it for everyone.</p>
        <button class="danger" id="deltrip">Delete this trip</button></section>`
    : `<section class="panel"><h2>Sharing</h2><div class="meta">Shared by ${esc(t.ownerEmail)}. You have ${myRole() === "editor" ? "edit" : "view-only"} access.</div></section>`}
    <section class="panel"><h2>Archive</h2>
      <p class="muted small" style="margin:2px 0 10px">${tripPref(t.id).archived ? "This trip is archived for you. It's hidden from your list of trips, and you can restore it anytime." : "Hide this trip from your list without deleting it. This only affects you. Everyone else still sees it."}</p>
      <button class="secondary" id="archivebtn" type="button">${tripPref(t.id).archived ? "Restore to my trips" : "Archive this trip for me"}</button></section>`;
  $("#archivebtn").onclick = () => {
    const was = !!tripPref(t.id).archived;
    savePref(t.id, { archived: !was });
    toast(was ? "Restored" : "Archived. Find it under Archived trips on your home screen.");
    if (!was) location.hash = "#/"; else renderTrip();
  };

  c.querySelectorAll(".js-import").forEach((b) => b.onclick = importSheet);
  const form = $("#details");
  if (form) form.onsubmit = (e) => {
    e.preventDefault();
    const title = $("#f-title").value.trim(), s = $("#f-start").value, en = $("#f-end").value;
    if (!title) return;
    if (s && en && en < s) { toast("End date is before the start date"); return; }
    updateDoc(doc(db, "trips", S.tripId), { title, startDate: s, endDate: en, travelers: $("#f-trav").value.trim() })
      .catch(fail);
    toast("Saved");
    document.activeElement.blur();
  };
  if (owner) {
    $("#invite").onsubmit = (e) => {
      e.preventDefault();
      const email = $("#inv-email").value.trim().toLowerCase(), role = $("#inv-role").value;
      if (!isEmail(email)) { toast("That doesn't look like an email address"); return; }
      if (email === t.ownerEmail) { toast("That's your own account"); return; }
      setRole(email, role);
      $("#inv-email").value = "";
      toast("Added " + email);
      document.activeElement.blur();
    };
    $("#copyinvite").onclick = () => copyText(
      `I shared a trip with you in Travel Hub: ${t.title}. Open ${location.href.split("#")[0]}#/trip/${t.id} and sign in with the Google account for your email address.`);
    c.querySelectorAll("[data-role]").forEach((s) => s.onchange = () => setRole(s.dataset.role, s.value));
    c.querySelectorAll("[data-kick]").forEach((b) => b.onclick = () => {
      if (!confirm("Remove " + b.dataset.kick + " from this trip?")) return;
      updateDoc(doc(db, "trips", S.tripId), { editors: arrayRemove(b.dataset.kick), viewers: arrayRemove(b.dataset.kick) }).catch(fail);
    });
    $("#deltrip").onclick = deleteTrip;
  }
}

function setRole(email, role) {
  const patch = role === "editor"
    ? { editors: arrayUnion(email), viewers: arrayRemove(email) }
    : { viewers: arrayUnion(email), editors: arrayRemove(email) };
  updateDoc(doc(db, "trips", S.tripId), patch).catch(fail);
}

async function deleteTrip() {
  if (!confirm(`Delete "${S.trip.title}" and everything in it? This can't be undone.`)) return;
  if (!navigator.onLine) { toast("Connect to the internet to delete a trip"); return; }
  const id = S.tripId;
  try {
    const refs = [];
    for (const name of ["items", "files", "comments"]) (await getDocs(collection(db, "trips", id, name))).docs.forEach((d) => refs.push(d.ref));
    (await getDocs(query(collection(db, "trips", id, "packing"), where("uid", "==", S.user.uid)))).docs.forEach((d) => refs.push(d.ref));
    for (let i = 0; i < refs.length; i += 400) {
      const b = writeBatch(db);
      refs.slice(i, i + 400).forEach((r) => b.delete(r));
      await b.commit();
    }
    await deleteDoc(doc(db, "trips", id));
    location.hash = "#/";
    toast("Trip deleted");
  } catch (e) { fail(e); }
}

/* ---------- forms ---------- */
function openForm({ heading, fields, values, onSave, onDelete, extra }) {
  const sheet = $("#sheet");
  sheet.innerHTML = `<div class="scrim"><form class="sheet" role="dialog" aria-modal="true" aria-label="${esc(heading)}">
    <h2>${esc(heading)}</h2>
    ${fields.map((f, n) => {
      const v = values[f.k] ?? "";
      const id = "fld" + n;
      const ph = f.ph ? ` placeholder="${esc(f.ph)}"` : "";
      const req = f.req ? " required" : "";
      if (f.t === "select") return `<label for="${id}">${esc(f.label)}</label><select id="${id}" data-k="${f.k}">${f.opts.map((o) => `<option ${o === v ? "selected" : ""}>${esc(o)}</option>`).join("")}</select>`;
      if (f.t === "textarea") return `<label for="${id}">${esc(f.label)}</label><textarea id="${id}" data-k="${f.k}"${ph}>${esc(v)}</textarea>`;
      return `<label for="${id}">${esc(f.label)}</label><input id="${id}" data-k="${f.k}" type="${f.t}" value="${esc(v)}"${ph}${req} ${f.t === "url" ? 'inputmode="url" autocapitalize="none"' : ""}${f.t === "number" ? ' step="0.01" min="0" inputmode="decimal"' : ""}>`;
    }).join("")}
    ${extra || ""}
    <div class="btns"><button class="primary" type="submit">Save</button>
    <button class="secondary" type="button" data-cancel>Cancel</button>
    ${onDelete ? '<button class="danger" type="button" data-del>Delete</button>' : ""}</div></form></div>`;
  const close = () => { sheet.innerHTML = ""; };
  const form = $("form", sheet);
  $(".scrim", sheet).onclick = (e) => { if (e.target.classList.contains("scrim")) close(); };
  $("[data-cancel]", sheet).onclick = close;
  if (onDelete) $("[data-del]", sheet).onclick = () => { if (confirm("Delete this?")) { onDelete(); close(); } };
  form.onsubmit = (e) => {
    e.preventDefault();
    const v = {};
    form.querySelectorAll("[data-k]").forEach((el) => { v[el.dataset.k] = el.value.trim(); });
    if (onSave(v) !== false) close();
  };
  const first = form.querySelector("input,textarea,select");
  if (first && !values[fields[0].k]) setTimeout(() => { if (!form.contains(document.activeElement)) first.focus(); }, 50);
}

function itemSheet(type, item, defaults, opts = {}) {
  if (type === "booking") { bookingSheet(item, defaults); return; }
  const sc = SCHEMAS[type];
  const col = () => collection(db, "trips", S.tripId, "items");
  let fields = sc.fields;
  const values = { ...defaults, ...(item || {}) };
  if (type === "todo") {
    const people = [S.trip.ownerEmail, ...(S.trip.editors || [])];
    fields = fields.map((f) => (f.k === "assignee" ? { ...f, opts: ["Anyone", ...people] } : f));
    if (!values.assignee) values.assignee = "Anyone";
  }
  if (type === "lodging") {
    // Times used to be free text ("after 4 PM"). Keep that wording in the notes and use the clock pickers from now on.
    [["checkInTime", "check in"], ["checkOutTime", "check out"]].forEach(([k, label]) => {
      if (values[k] && !isHHMM(values[k])) { values.notes = [`Earlier ${label} time: ${values[k]}`, values.notes].filter(Boolean).join("\n"); values[k] = ""; }
    });
  }
  openForm({
    heading: (opts.heading || (item ? "Edit " : "Add ") + sc.name),
    fields,
    values,
    onSave: (v) => {
      if (type === "plan" && v.time && v.endTime && v.endTime <= v.time) { toast("The end time is before the start time"); return false; }
      if (type === "plan" && v.endTime && !v.time) { toast("Add a start time too, or clear the end time"); return false; }
      if (type === "lodging" && v.checkIn && v.checkOut && v.checkOut < v.checkIn) { toast("Check out is before check in"); return false; }
      if (type === "idea" || type === "restaurant") { if (v.link && !safeUrl(v.link)) { toast("That link doesn't look right"); return false; } if (v.link) v.link = safeUrl(v.link); }
      if ("cost" in v) { v.cost = parseCost(v.cost); if (Number.isNaN(v.cost)) { toast("Cost should be a number"); return false; } }
      if (item) updateDoc(doc(col(), item.id), { ...v, updatedBy: S.email }).catch(fail);
      else addDoc(col(), { type, ...v, ...(type === "todo" ? { done: false } : {}), createdAt: Date.now(), createdBy: S.email }).catch(fail);
      if (opts.afterSave) opts.afterSave();
      return true;
    },
    onDelete: item && !opts.noDelete ? () => removeItem(item) : null
  });
}

// Deleting an item also removes the files and comments that belonged to it.
function removeItem(item) {
  deleteDoc(doc(db, "trips", S.tripId, "items", item.id)).catch(fail);
  (item.files || []).forEach((f) => deleteDoc(doc(db, "trips", S.tripId, "files", f.id)).catch(() => {}));
  S.comments.filter((c) => c.itemId === item.id).forEach((c) => deleteDoc(doc(db, "trips", S.tripId, "comments", c.id)).catch(() => {}));
}

/* ---------- attachments (photos and small PDFs stored with the trip) ---------- */
const readDataUrl = (file) => new Promise((res, rej) => { const r = new FileReader(); r.onload = () => res(String(r.result)); r.onerror = rej; r.readAsDataURL(file); });
async function shrinkImage(file) {
  const url = URL.createObjectURL(file);
  try {
    const img = await new Promise((res, rej) => { const im = new Image(); im.onload = () => res(im); im.onerror = rej; im.src = url; });
    let scale = Math.min(1, 1600 / Math.max(img.naturalWidth, img.naturalHeight)), q = 0.78, out = "";
    for (let n = 0; n < 8; n++) {
      const cv = document.createElement("canvas");
      cv.width = Math.max(1, Math.round(img.naturalWidth * scale)); cv.height = Math.max(1, Math.round(img.naturalHeight * scale));
      cv.getContext("2d").drawImage(img, 0, 0, cv.width, cv.height);
      out = cv.toDataURL("image/jpeg", q);
      if (out.length <= 600000) return out;
      scale *= 0.8; q = Math.max(0.5, q - 0.06);
    }
    return out;
  } finally { URL.revokeObjectURL(url); }
}
function pickFile(itemId) {
  const inp = document.createElement("input");
  inp.type = "file"; inp.accept = "image/*,application/pdf";
  inp.onchange = () => { const f = inp.files && inp.files[0]; if (f) attachFile(itemId, f); };
  inp.click();
}
async function attachFile(itemId, file) {
  const item = S.items.find((i) => i.id === itemId);
  if (!item || !canEdit()) return;
  if ((item.files || []).length >= 6) { toast("Up to 6 files on one item"); return; }
  try {
    let data, mime, name = file.name || "file";
    if (file.type === "application/pdf") {
      if (file.size > 650 * 1024) { toast("That PDF is over 650 KB. Try a screenshot or a smaller file."); return; }
      data = await readDataUrl(file); mime = "application/pdf";
    } else if ((file.type || "").startsWith("image/")) {
      data = await shrinkImage(file); mime = "image/jpeg"; name = name.replace(/\.[^.]+$/, "") + ".jpg";
    } else { toast("Attach a photo, a screenshot or a PDF"); return; }
    if (data.length > 950000) { toast("That file is too big to attach"); return; }
    const fref = doc(collection(db, "trips", S.tripId, "files"));
    const meta = { id: fref.id, name: name.slice(0, 60), mime, size: data.length };
    setDoc(fref, { itemId, name: meta.name, mime, size: meta.size, data, createdAt: Date.now(), createdBy: S.email }).catch(fail);
    updateDoc(doc(db, "trips", S.tripId, "items", itemId), { files: arrayUnion(meta) }).catch(fail);
    toast("Attached");
  } catch (e) { console.error(e); toast("Couldn't read that file"); }
}
async function viewFile(itemId, fileId) {
  const item = S.items.find((i) => i.id === itemId);
  const meta = item && (item.files || []).find((f) => f.id === fileId);
  if (!meta) return;
  const sheet = $("#sheet");
  const close = () => { sheet.innerHTML = ""; };
  const shell = (inner) => { sheet.innerHTML = `<div class="scrim"><div class="sheet" role="dialog" aria-modal="true" aria-label="${esc(meta.name)}"><h2>${esc(meta.name)}</h2>${inner}</div></div>`; $(".scrim", sheet).onclick = (e) => { if (e.target.classList.contains("scrim")) close(); }; };
  shell(`<p class="muted">Opening...</p>`);
  try {
    const snap = await getDoc(doc(db, "trips", S.tripId, "files", fileId));
    const d = snap.exists() ? snap.data() : null;
    if (!d) throw new Error("missing");
    const isImg = /^data:image\/(jpeg|png|gif|webp);base64,/.test(d.data), isPdf = /^data:application\/pdf;base64,/.test(d.data);
    if (!isImg && !isPdf) throw new Error("unsupported");
    let body = "";
    if (isImg) body = `<img src="${d.data}" alt="${esc(meta.name)}" style="width:100%;border-radius:10px;margin-top:10px">`;
    else {
      const blob = await (await fetch(d.data)).blob();
      body = `<p class="muted small">Opens in your phone's PDF viewer.</p><a class="primary" style="display:block;text-align:center;text-decoration:none;padding:13px" href="${URL.createObjectURL(blob)}" target="_blank" rel="noopener" download="${esc(meta.name)}">Open PDF</a>`;
    }
    shell(`${body}<div class="btns"><button class="secondary" type="button" data-close>Close</button>${canEdit() ? '<button class="danger" type="button" data-rmfile>Remove</button>' : ""}</div>`);
    $("[data-close]", sheet).onclick = close;
    const rm = $("[data-rmfile]", sheet);
    if (rm) rm.onclick = () => {
      if (!confirm("Remove this file?")) return;
      deleteDoc(doc(db, "trips", S.tripId, "files", fileId)).catch(fail);
      updateDoc(doc(db, "trips", S.tripId, "items", itemId), { files: arrayRemove(meta) }).catch(fail);
      close();
    };
  } catch {
    shell(`<p>Couldn't open this file. If you're offline, open it once while you have a connection and it will stay on this device.</p><div class="btns"><button class="secondary" type="button" data-close>Close</button></div>`);
    $("[data-close]", sheet).onclick = close;
  }
}

/* ---------- votes and comments ---------- */
function toggleVote(id) {
  const it = S.items.find((i) => i.id === id);
  if (!it || !canEdit()) return;
  const mine = it.votes && it.votes[S.user.uid];
  updateDoc(doc(db, "trips", S.tripId, "items", id), { ["votes." + S.user.uid]: mine ? deleteField() : myName() }).catch(fail);
}
let commentItemId = null;
const commentsFor = (id) => S.comments.filter((c) => c.itemId === id).sort((a, b) => (a.createdAt || 0) - (b.createdAt || 0));
function drawComments() {
  const box = $("#cm-list");
  if (!box) return;
  const list = commentsFor(commentItemId);
  box.innerHTML = list.length ? list.map((c) => `<div class="card" style="margin:6px 0"><div class="row"><b>${esc(c.name || "Someone")}</b>
      <span class="muted small">${esc(new Date(c.createdAt || Date.now()).toLocaleString(undefined, { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" }))}</span></div>
      <div class="notes">${esc(c.text)}</div>
      ${canEdit() && (c.uid === S.user.uid || isOwner()) ? `<div class="actions"><button class="mini" data-delcomment="${esc(c.id)}">Delete</button></div>` : ""}</div>`).join("")
    : `<p class="muted">No comments yet.</p>`;
  box.querySelectorAll("[data-delcomment]").forEach((b) => b.onclick = () => deleteDoc(doc(db, "trips", S.tripId, "comments", b.dataset.delcomment)).catch(fail));
}
function refreshCommentSheet() { if (commentItemId) drawComments(); }
function commentSheet(itemId) {
  const it = S.items.find((i) => i.id === itemId);
  if (!it) return;
  commentItemId = itemId;
  const sheet = $("#sheet");
  const close = () => { commentItemId = null; sheet.innerHTML = ""; };
  sheet.innerHTML = `<div class="scrim"><div class="sheet" role="dialog" aria-modal="true" aria-label="Comments on ${esc(it.title)}">
    <h2>${esc(it.title)}</h2><div id="cm-list"></div>
    ${canEdit() ? `<form id="cm-form" class="inline" style="margin-top:10px"><input id="cm-in" placeholder="Add a comment" autocomplete="off" maxlength="1000"><button class="primary" type="submit">Send</button></form>` : ""}
    <div class="btns"><button class="secondary" type="button" data-close>Close</button></div></div></div>`;
  $(".scrim", sheet).onclick = (e) => { if (e.target.classList.contains("scrim")) close(); };
  $("[data-close]", sheet).onclick = close;
  drawComments();
  const f = $("#cm-form", sheet);
  if (f) f.onsubmit = (e) => {
    e.preventDefault();
    const text = $("#cm-in", sheet).value.trim();
    if (!text) return;
    addDoc(collection(db, "trips", S.tripId, "comments"), { itemId, text: text.slice(0, 1000), uid: S.user.uid, name: myName(), createdAt: Date.now() }).catch(fail);
    $("#cm-in", sheet).value = "";
  };
}


/* ---------- bookings: flights with legs and layovers ---------- */
const KINDS = ["Flight", "Parking", "Rental car", "Train or bus", "Other"];
const DATE_LABELS = {
  "Rental car": ["Pick up date", "Pick up time", "Return date", "Return time"],
  "Parking": ["Start date", "Start time", "End date", "End time"],
  "Train or bus": ["Departure date", "Departure time", "Arrival date", "Arrival time"],
  "Other": ["Date", "Time", "End date (optional)", "End time (optional)"]
};
const bookingWhen = (i) => {
  if (!i.date) return i.when || "";
  const a = [fmtDate(i.date), fmtTime(i.time)].filter(Boolean).join(" ");
  if (!i.endDate) return a;
  return a + " to " + [fmtDate(i.endDate), fmtTime(i.endTime)].filter(Boolean).join(" ");
};
const BLANK_LEG = { dep: "", depDate: "", depTime: "", arr: "", arrDate: "", arrTime: "", flight: "" };
const MAX_LEGS = 4;

function layoverText(a, b) {
  if (!(a.arrDate && a.arrTime && b.depDate && b.depTime)) return "";
  // Both times are local to the connecting airport, so the difference is the real layover.
  const m = Math.round((new Date(`${b.depDate}T${b.depTime}`) - new Date(`${a.arrDate}T${a.arrTime}`)) / 60000);
  if (!(m > 0)) return "";
  const h = Math.floor(m / 60), mm = m % 60;
  return `Layover${a.arr ? " in " + a.arr : ""}: ${h ? h + "h " : ""}${mm ? mm + "m" : ""}`.trim();
}
function flightTitle(legs) {
  const route = [legs[0].dep, ...legs.map((l) => l.arr)].filter(Boolean).join(" to ");
  if (route) return route;
  const nums = legs.map((l) => l.flight).filter(Boolean).join(", ");
  return nums || "Flight";
}
function flightCard(i, cardOpen, edit) {
  const legs = i.legs;
  const end = (airport, date, time, sameDayAs) => [airport, date && date !== sameDayAs ? fmtDate(date) : "", fmtTime(time)].filter(Boolean).join(" ");
  const parts = legs.map((l, n) => {
    const lay = n > 0 ? layoverText(legs[n - 1], l) : "";
    return `${lay ? `<div class="meta layover">${esc(lay)}</div>` : ""}
      <div class="leg-line">${l.flight ? `<div class="title">${esc(l.flight)}</div>` : ""}
      <div class="meta">${esc(end(l.dep, l.depDate, l.depTime, "") || "Departure not set")} to ${esc(end(l.arr, l.arrDate, l.arrTime, l.depDate) || "arrival not set")}</div></div>`;
  }).join("");
  return `${cardOpen(i)}
    <div class="row"><span class="title">${esc(i.title)}</span><span class="chip">Flight${legs.length > 1 ? ` &middot; ${legs.length - 1} layover${legs.length > 2 ? "s" : ""}` : ""}</span></div>
    ${parts}
    ${i.confirmation ? `<div class="meta">Confirmation: <b>${esc(i.confirmation)}</b></div>` : ""}
    ${costLine(i)}
    ${i.notes ? `<div class="notes">${esc(i.notes)}</div>` : ""}
    <div class="actions">${i.confirmation ? copyBtn(i.confirmation, "Copy number") : ""}${fileBar(i, edit)}</div></div>`;
}

function bookingSheet(item, defaults) {
  const base = { ...defaults, ...(item || {}) };
  const hasLegs = Array.isArray(base.legs) && base.legs.length > 0;
  const st = {
    kind: base.kind || "Flight",
    legs: hasLegs ? base.legs.map((l) => ({ ...BLANK_LEG, ...l })) : [{ ...BLANK_LEG }],
    layover: hasLegs && base.legs.length > 1,
    c: { title: base.title || "", date: base.date || "", time: base.time || "", endDate: base.endDate || "", endTime: base.endTime || "", confirmation: base.confirmation || "", phone: base.phone || "", address: base.address || "", notes: base.notes || "", cost: hasCost(base) ? String(base.cost) : "" }
  };
  if (hasLegs) st.c.title = ""; // a flight's title is generated from its legs, so don't carry it into other booking types
  // A flight saved before structured flights existed: keep its old text in the notes so nothing is lost.
  if (item && item.kind === "Flight" && !hasLegs) {
    st.c.notes = ["Earlier entry: " + [item.title, item.when].filter(Boolean).join(", "), st.c.notes].filter(Boolean).join("\n");
    st.c.title = "";
  } else if (item && item.when && !item.date) {
    // Older booking with free-text date: keep that text in the notes, and use the new date fields going forward.
    st.c.notes = ["Earlier date and time: " + item.when, st.c.notes].filter(Boolean).join("\n");
  }
  const sheet = $("#sheet");
  const col = () => collection(db, "trips", S.tripId, "items");
  const close = () => { sheet.innerHTML = ""; };

  const legHtml = (l, i, n) => {
    const f = (k, label, type, attrs = "") => `<label for="leg${i}-${k}">${label}</label><input id="leg${i}-${k}" data-leg="${i}" data-k="${k}" type="${type}" value="${esc(l[k])}" ${attrs}>`;
    const code = 'autocapitalize="characters" autocomplete="off"';
    return `<div class="leg-box ${n > 1 ? "" : "single"}">
      ${n > 1 ? `<h3 class="leg-title"><span>Flight ${i + 1}</span>${i > 0 ? `<button type="button" class="mini" data-rmleg="${i}">Remove</button>` : ""}</h3>` : ""}
      ${f("dep", "Departure airport", "text", `placeholder="PHL" ${code}`)}
      <div class="pair"><div>${f("depDate", "Departure date", "date")}</div><div>${f("depTime", "Departure time", "time")}</div></div>
      ${f("arr", "Arrival airport", "text", `placeholder="PHX" ${code}`)}
      <div class="pair"><div>${f("arrDate", "Arrival date", "date")}</div><div>${f("arrTime", "Arrival time", "time")}</div></div>
      ${f("flight", "Flight number", "text", `placeholder="AA 1391" ${code}`)}
    </div>`;
  };
  const cf = (k, label, type = "text", attrs = "") => `<label for="bk-${k}">${label}</label><input id="bk-${k}" data-c="${k}" type="${type}" value="${esc(st.c[k])}" ${attrs}>`;
  const ct = (k, label) => `<label for="bk-${k}">${label}</label><textarea id="bk-${k}" data-c="${k}">${esc(st.c[k])}</textarea>`;
  const shownLegs = () => (st.layover ? st.legs : st.legs.slice(0, 1));

  function readDom() {
    const form = $("form", sheet);
    if (!form) return;
    form.querySelectorAll("[data-leg]").forEach((el) => { if (st.legs[+el.dataset.leg]) st.legs[+el.dataset.leg][el.dataset.k] = el.value.trim(); });
    form.querySelectorAll("[data-c]").forEach((el) => { st.c[el.dataset.c] = el.value.trim(); });
    st.kind = $("#bk-kind", form).value;
    const lay = $("#bk-lay", form);
    if (lay) st.layover = lay.value === "yes";
  }
  const nextLeg = () => { const p = st.legs[st.legs.length - 1] || {}; return { ...BLANK_LEG, dep: p.arr || "", depDate: p.arrDate || "", arrDate: p.arrDate || "" }; };

  function render() {
    const flight = st.kind === "Flight";
    const legs = shownLegs();
    sheet.innerHTML = `<div class="scrim"><form class="sheet" role="dialog" aria-modal="true" aria-label="${item ? "Edit" : "Add"} booking">
      <h2>${item ? "Edit" : "Add"} booking</h2>
      <label for="bk-kind">Type</label>
      <select id="bk-kind">${KINDS.map((k) => `<option ${k === st.kind ? "selected" : ""}>${esc(k)}</option>`).join("")}</select>
      ${flight ? `
        <label for="bk-lay">Layover?</label>
        <select id="bk-lay"><option value="no">No</option><option value="yes" ${st.layover ? "selected" : ""}>Yes</option></select>
        ${legs.map((l, i) => legHtml(l, i, legs.length)).join("")}
        <p class="muted small" style="margin:10px 0 0">Each flight shows up on the Plan tab on its departure date.</p>
        ${st.layover && st.legs.length < MAX_LEGS ? `<button type="button" class="secondary" data-addleg style="margin-top:12px;width:100%">+ Add another connection</button>` : ""}
        ${cf("confirmation", "Confirmation number")}
        ${cf("cost", "Cost (optional)", "number", 'step="0.01" min="0" inputmode="decimal"')}
        ${ct("notes", "Notes")}`
      : `
        ${cf("title", "Title", "text", 'required placeholder="Airport parking, Thrifty pickup..."')}
        <div class="pair"><div>${cf("date", DATE_LABELS[st.kind][0], "date")}</div><div>${cf("time", DATE_LABELS[st.kind][1], "time")}</div></div>
        <div class="pair"><div>${cf("endDate", DATE_LABELS[st.kind][2], "date")}</div><div>${cf("endTime", DATE_LABELS[st.kind][3], "time")}</div></div>
        <p class="muted small" style="margin:6px 0 0">With a date, this shows up on the Plan tab.</p>
        ${cf("confirmation", "Confirmation number")}
        ${cf("phone", "Phone", "tel")}
        ${cf("address", "Address")}
        ${cf("cost", "Cost (optional)", "number", 'step="0.01" min="0" inputmode="decimal"')}
        ${ct("notes", "Notes")}`}
      <div class="btns"><button class="primary" type="submit">Save</button>
      <button class="secondary" type="button" data-cancel>Cancel</button>
      ${item ? '<button class="danger" type="button" data-del>Delete</button>' : ""}</div></form></div>`;
    const form = $("form", sheet);
    $(".scrim", sheet).onclick = (e) => { if (e.target.classList.contains("scrim")) close(); };
    $("[data-cancel]", sheet).onclick = close;
    if (item) $("[data-del]", sheet).onclick = () => { if (confirm("Delete this booking?")) { removeItem(item); close(); } };
    $("#bk-kind", form).onchange = () => { readDom(); render(); $("#bk-kind", sheet).focus(); };
    const lay = $("#bk-lay", form);
    if (lay) lay.onchange = () => { readDom(); if (st.layover && st.legs.length < 2) st.legs.push(nextLeg()); render(); };
    const add = $("[data-addleg]", form);
    if (add) add.onclick = () => { readDom(); st.legs.push(nextLeg()); render(); };
    form.querySelectorAll("[data-rmleg]").forEach((b) => b.onclick = () => {
      readDom(); st.legs.splice(+b.dataset.rmleg, 1);
      if (st.legs.length < 2) st.layover = false;
      render();
    });
    // Handy: once a departure date is chosen, suggest the same day for arrival.
    form.querySelectorAll('[data-k="depDate"]').forEach((el) => el.onchange = () => {
      const arr = $(`#leg${el.dataset.leg}-arrDate`, form);
      if (arr && !arr.value) arr.value = el.value;
    });
    form.onsubmit = (e) => {
      e.preventDefault();
      readDom();
      const cost = parseCost(st.c.cost);
      if (Number.isNaN(cost)) { toast("Cost should be a number"); return; }
      let data;
      if (st.kind === "Flight") {
        const legs = shownLegs().map((l) => ({
          ...l,
          dep: /^[a-z]{3}$/i.test(l.dep) ? l.dep.toUpperCase() : l.dep,
          arr: /^[a-z]{3}$/i.test(l.arr) ? l.arr.toUpperCase() : l.arr,
          flight: l.flight.toUpperCase()
        }));
        data = { kind: "Flight", legs, title: flightTitle(legs), confirmation: st.c.confirmation, notes: st.c.notes, cost, when: "", date: "", time: "", endDate: "", endTime: "", phone: "", address: "" };
      } else {
        if (!st.c.title) { toast("Add a title"); return; }
        if (st.c.date && st.c.endDate && st.c.endDate < st.c.date) { toast("The end date is before the start date"); return; }
        data = { kind: st.kind, legs: [], title: st.c.title, when: "", date: st.c.date, time: st.c.time, endDate: st.c.endDate, endTime: st.c.endTime, confirmation: st.c.confirmation, phone: st.c.phone, address: st.c.address, notes: st.c.notes, cost };
      }
      if (item) updateDoc(doc(col(), item.id), { ...data, updatedBy: S.email }).catch(fail);
      else addDoc(col(), { type: "booking", ...data, createdAt: Date.now(), createdBy: S.email }).catch(fail);
      close();
    };
  }
  render();
}


/* ---------- import from confirmation emails ---------- */
const IMPORT_PROMPT = `Turn the confirmation emails or booking details I give you into a Travel Hub import. Reply with ONE JSON code block and nothing else after it. Use this shape and leave out anything that does not apply:

{
  "travelHubImport": 1,
  "bookings": [
    { "kind": "Flight", "legs": [ { "flight": "AA 1391", "dep": "PHL", "depDate": "2027-02-10", "depTime": "22:30", "arr": "PSP", "arrDate": "2027-02-11", "arrTime": "06:15" } ], "confirmation": "ABC123", "cost": 412.50, "notes": "" },
    { "kind": "Rental car", "title": "Thrifty", "date": "2027-02-11", "time": "08:00", "endDate": "2027-02-14", "endTime": "09:00", "confirmation": "", "phone": "", "address": "", "cost": 0, "notes": "" }
  ],
  "stays": [ { "title": "", "address": "", "checkIn": "2027-02-11", "checkInTime": "16:00", "checkOut": "2027-02-14", "checkOutTime": "10:00", "confirmation": "", "phone": "", "cost": 0, "notes": "" } ],
  "plan": [ { "date": "2027-02-12", "time": "09:30", "endTime": "11:00", "title": "", "address": "", "status": "Confirmed", "notes": "" } ],
  "restaurants": [ { "title": "", "cuisine": "", "area": "", "address": "", "status": "Option", "link": "", "phone": "", "notes": "" } ],
  "ideas": [ { "title": "", "link": "", "notes": "" } ],
  "packing": [ "Hiking boots" ],
  "notes": [ { "title": "", "body": "" } ]
}

Rules:
- Dates are YYYY-MM-DD and times are 24-hour HH:MM, including check in and check out times. If a time is only a rough window like "after 4 PM", put it in notes instead.
- "cost" is the total price as a plain number in US dollars. Leave it out or use 0 if the emails don't say.
- "packing" items go onto the private packing list of whoever imports them.
- Flight times are local to each airport. Use one entry in "legs" per flight, so a layover means two legs.
- "kind" must be one of: Flight, Parking, Rental car, Train or bus, Other.
- "status" for plan is Confirmed or Maybe. For restaurants it is Option, Booked or Been there.
- Use the real confirmation numbers from the emails. Never guess. Leave a field empty if the emails do not say.
- Do not include card numbers, passport numbers or loyalty account numbers.`;

const clip = (v, n = 500) => String(v ?? "").trim().slice(0, n);
const validDate = (v) => {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(v || "")) return "";
  const d = parseDate(v);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}` === v ? v : "";
};
const validTime = (v) => (/^([01]\d|2[0-3]):[0-5]\d$/.test(v || "") ? v : "");
const validCost = (v) => { const n = Number(v); return isFinite(n) && n > 0 && n <= 1e7 ? Math.round(n * 100) / 100 : ""; };
const airport = (v) => { v = clip(v, 60); return /^[a-z]{3}$/i.test(v) ? v.toUpperCase() : v; };

function parseImport(text) {
  let t = String(text || "").trim();
  const fence = t.match(/```(?:json)?\s*([\s\S]*?)```/i);
  if (fence) t = fence[1];
  const a = t.indexOf("{"), b = t.lastIndexOf("}");
  if (a >= 0 && b < a) return { error: "That block looks cut off. Copy all of Claude's reply, including the last closing brace." };
  if (a < 0) return { error: "I couldn't find an import block in that text. Paste everything Claude gave you." };
  try {
    const data = JSON.parse(t.slice(a, b + 1));
    const known = ["bookings", "stays", "plan", "restaurants", "ideas", "packing", "notes"];
    if (!data || typeof data !== "object" || !known.some((k) => Array.isArray(data[k]))) return { error: "That doesn't look like a Travel Hub import." };
    return { data };
  } catch { return { error: "That text isn't a complete import block. Ask Claude to send it again and paste all of it." }; }
}

// Same confirmation number alone isn't enough (a round trip shares one), so title and date count too.
const dupeKey = (type, conf, title, date) => [type, (conf || "").toLowerCase(), (title || "").toLowerCase(), date || ""].join("|");

function normalizeImport(data) {
  const rows = [], warnings = [];
  const add = (type, tag, label, detail, fields, dupeKey) => rows.push({ type, tag, label, detail, fields: { type, ...fields }, dupeKey });
  const list = (k) => (Array.isArray(data[k]) ? data[k] : []);

  list("bookings").forEach((b, n) => {
    if (!b || typeof b !== "object") return;
    const kind = KINDS.includes(b.kind) ? b.kind : "Other";
    const conf = clip(b.confirmation, 80), notes = clip(b.notes, 2000);
    if (kind === "Flight") {
      const legs = (Array.isArray(b.legs) ? b.legs : []).slice(0, MAX_LEGS).map((l) => ({
        dep: airport(l && l.dep), depDate: validDate(l && l.depDate), depTime: validTime(l && l.depTime),
        arr: airport(l && l.arr), arrDate: validDate(l && l.arrDate), arrTime: validTime(l && l.arrTime),
        flight: clip(l && l.flight, 30).toUpperCase()
      })).filter((l) => l.dep || l.arr || l.flight);
      if (!legs.length) { warnings.push(`Flight ${n + 1} had no flight details, so it was skipped.`); return; }
      const title = flightTitle(legs);
      add("booking", "Flight", title, [legs[0].depDate ? fmtDate(legs[0].depDate) : "No date, so it won't show on the Plan tab", legs[0].depTime && fmtTime(legs[0].depTime), legs.length > 1 ? `${legs.length - 1} layover${legs.length > 2 ? "s" : ""}` : ""].filter(Boolean).join(" · "),
        { kind, legs, title, confirmation: conf, notes, cost: validCost(b.cost), when: "", date: "", time: "", endDate: "", endTime: "", phone: "", address: "" }, dupeKey("booking", conf, title, legs[0].depDate));
    } else {
      const title = clip(b.title, 200);
      if (!title) { warnings.push(`A ${kind.toLowerCase()} booking had no title, so it was skipped.`); return; }
      const date = validDate(b.date);
      add("booking", kind, title, [date ? fmtDate(date) : "No date, so it won't show on the Plan tab", validTime(b.time) && fmtTime(validTime(b.time))].filter(Boolean).join(" · "),
        { kind, legs: [], title, when: "", date, time: validTime(b.time), endDate: validDate(b.endDate), endTime: validTime(b.endTime), confirmation: conf, phone: clip(b.phone, 40), address: clip(b.address, 300), notes, cost: validCost(b.cost) },
        dupeKey("booking", conf, title, date));
    }
  });
  list("stays").forEach((x) => {
    const title = clip(x && x.title, 200);
    if (!title) { warnings.push("A stay had no name, so it was skipped."); return; }
    const conf = clip(x.confirmation, 80), ci = validDate(x.checkIn), co = validDate(x.checkOut);
    let stayNotes = clip(x.notes, 2000);
    const tIn = validTime(x.checkInTime), tOut = validTime(x.checkOutTime);
    if (x.checkInTime && !tIn) stayNotes = [`Check in: ${clip(x.checkInTime, 60)}`, stayNotes].filter(Boolean).join("\n");
    if (x.checkOutTime && !tOut) stayNotes = [`Check out: ${clip(x.checkOutTime, 60)}`, stayNotes].filter(Boolean).join("\n");
    add("lodging", "Stay", title, [ci && "In " + fmtDate(ci), co && "Out " + fmtDate(co)].filter(Boolean).join(" · ") || "No dates, so it won't show on the Plan tab",
      { title, address: clip(x.address, 300), checkIn: ci, checkInTime: tIn, checkOut: co, checkOutTime: tOut, confirmation: conf, phone: clip(x.phone, 40), cost: validCost(x.cost), notes: stayNotes },
      dupeKey("lodging", conf, title, ci));
  });
  list("plan").forEach((x) => {
    const title = clip(x && x.title, 200), date = validDate(x && x.date);
    if (!title || !date) { warnings.push(`A plan item${title ? ` ("${title}")` : ""} needs a title and a valid date, so it was skipped.`); return; }
    const time = validTime(x.time), endTime = time && validTime(x.endTime) > time ? validTime(x.endTime) : "";
    add("plan", "Plan", title, fmtDate(date) + (time ? " · " + fmtTime(time) + (endTime ? " to " + fmtTime(endTime) : "") : ""),
      { title, date, time, endTime, address: clip(x.address, 300), status: x.status === "Maybe" ? "Maybe" : "Confirmed", notes: clip(x.notes, 2000) }, "plan|" + title.toLowerCase() + "|" + date);
  });
  list("restaurants").forEach((x) => {
    const title = clip(x && x.title, 200);
    if (!title) { warnings.push("A restaurant had no name, so it was skipped."); return; }
    add("restaurant", "Food", title, [clip(x.cuisine, 60), clip(x.area, 80)].filter(Boolean).join(" · "),
      { title, cuisine: clip(x.cuisine, 60), area: clip(x.area, 80), address: clip(x.address, 300), status: ["Option", "Booked", "Been there"].includes(x.status) ? x.status : "Option", link: safeUrl(x.link), phone: clip(x.phone, 40), notes: clip(x.notes, 2000) },
      "restaurant|" + title.toLowerCase());
  });
  list("ideas").forEach((x) => {
    const title = clip(x && x.title, 200);
    if (!title) return;
    add("idea", "Maybe", title, "", { title, link: safeUrl(x.link), notes: clip(x.notes, 2000) }, "idea|" + title.toLowerCase());
  });
  list("packing").forEach((x) => {
    const title = clip(typeof x === "string" ? x : x && x.title, 200);
    if (title) add("packing", "Packing", title, "", { title, done: false }, "packing|" + title.toLowerCase());
  });
  list("notes").forEach((x) => {
    const title = clip(x && x.title, 200);
    if (title) add("note", "Note", title, "", { title, body: clip(x.body, 4000) }, "note|" + title.toLowerCase());
  });

  if (rows.length > 100) { warnings.push("Only the first 100 items were kept."); rows.length = 100; }
  // Flag things that look like they are already in this trip.
  const have = new Set();
  S.items.forEach((i) => {
    if (i.type === "booking") have.add(dupeKey("booking", i.confirmation, i.title, Array.isArray(i.legs) && i.legs.length ? i.legs[0].depDate : i.date));
    if (i.type === "lodging") have.add(dupeKey("lodging", i.confirmation, i.title, i.checkIn));
    if (i.type === "plan") have.add("plan|" + (i.title || "").toLowerCase() + "|" + (i.date || ""));
    if (["restaurant", "idea", "note"].includes(i.type)) have.add(i.type + "|" + (i.title || "").toLowerCase());
  });
  S.packing.forEach((i) => have.add("packing|" + (i.title || "").toLowerCase()));
  rows.forEach((r) => { r.dupe = !!r.dupeKey && have.has(r.dupeKey); });
  return { rows, warnings };
}

function importSheet() {
  const sheet = $("#sheet");
  const close = () => { sheet.innerHTML = ""; };
  const shell = (inner) => { sheet.innerHTML = `<div class="scrim"><div class="sheet" role="dialog" aria-modal="true" aria-label="Import bookings">${inner}</div></div>`; $(".scrim", sheet).onclick = (e) => { if (e.target.classList.contains("scrim")) close(); }; };

  function stepPaste(prefill = "", msg = "") {
    shell(`<h2>Import bookings</h2>
      <p class="muted small" style="margin:2px 0 8px">Paste the import block Claude made from your confirmation emails. You'll see exactly what will be added before anything is saved.</p>
      <label for="imp-text">Import block</label>
      <textarea id="imp-text" style="min-height:160px" placeholder='{ "travelHubImport": 1, ... }'>${esc(prefill)}</textarea>
      ${msg ? `<p class="small" style="color:var(--danger);margin:8px 0 0" role="alert">${esc(msg)}</p>` : ""}
      <div class="btns"><button class="primary" type="button" id="imp-check">Check import</button>
        <button class="secondary" type="button" id="imp-copy">Copy instructions for Claude</button>
        <button class="secondary" type="button" data-cancel>Cancel</button></div>
      <p class="muted small" style="margin:12px 0 0">To make a block: open Claude, paste in the instructions you copied here plus your confirmation emails, and paste Claude's reply back into the box above.</p>`);
    $("#imp-copy", sheet).onclick = () => copyText(IMPORT_PROMPT);
    $("[data-cancel]", sheet).onclick = close;
    $("#imp-check", sheet).onclick = () => {
      const text = $("#imp-text", sheet).value;
      const r = parseImport(text);
      if (r.error) { stepPaste(text, r.error); return; }
      const n = normalizeImport(r.data);
      if (!n.rows.length) { stepPaste(text, "Nothing in there could be imported." + (n.warnings.length ? " " + n.warnings[0] : "")); return; }
      stepPreview(text, n);
    };
  }

  function stepPreview(text, n) {
    shell(`<h2>Ready to add</h2>
      <p class="muted small" style="margin:2px 0 6px">Untick anything you don't want. Items that look like they're already in this trip are unticked.</p>
      ${n.warnings.length ? `<div class="panel small" style="margin:8px 0"><b>Skipped</b><br>${n.warnings.map(esc).join("<br>")}</div>` : ""}
      <div>${n.rows.map((r, i) => `<label class="check" style="align-items:flex-start;padding:8px 0;border-top:1px solid var(--line)">
        <input type="checkbox" data-imp="${i}" ${r.dupe ? "" : "checked"}>
        <span class="label"><b>${esc(r.label)}</b> <span class="chip ${r.dupe ? "maybe" : ""}">${r.dupe ? "May already be here" : esc(r.tag)}</span>
        ${r.detail ? `<br><span class="muted small">${esc(r.detail)}</span>` : ""}</span></label>`).join("")}</div>
      <div class="btns"><button class="primary" type="button" id="imp-go"></button>
        <button class="secondary" type="button" id="imp-back">Back</button></div>`);
    const boxes = () => [...sheet.querySelectorAll("[data-imp]")];
    const go = $("#imp-go", sheet);
    const refresh = () => { const c = boxes().filter((b) => b.checked).length; go.textContent = c ? `Add ${c} item${c > 1 ? "s" : ""}` : "Nothing selected"; go.disabled = !c; };
    boxes().forEach((b) => b.onchange = refresh);
    refresh();
    $("#imp-back", sheet).onclick = () => stepPaste(text);
    go.onclick = () => {
      const chosen = boxes().filter((b) => b.checked).map((b) => n.rows[+b.dataset.imp]);
      if (!chosen.length) return;
      const batch = writeBatch(db), now = Date.now();
      chosen.forEach((r, i) => {
        if (r.type === "packing") batch.set(doc(collection(db, "trips", S.tripId, "packing")), { title: r.fields.title, done: false, uid: S.user.uid, createdAt: now + i });
        else batch.set(doc(collection(db, "trips", S.tripId, "items")), { ...r.fields, createdAt: now + i, createdBy: S.email });
      });
      batch.commit().catch(fail);
      close();
      toast(`Added ${chosen.length} item${chosen.length > 1 ? "s" : ""}`);
    };
  }
  stepPaste();
}

/* ---------- list interactions ---------- */
document.addEventListener("click", (e) => {
  const cp = e.target.closest("[data-copy]");
  if (cp) { e.stopPropagation(); copyText(cp.dataset.copy); return; }
  if (!$("#content") || !$("#content").contains(e.target) || !S.trip) return;
  if (e.target.closest("a")) return;
  const col = () => collection(db, "trips", S.tripId, "items");
  const mv = e.target.closest("[data-move]");
  if (mv) {
    e.stopPropagation();
    const it = S.items.find((i) => i.id === mv.dataset.move);
    if (!it) return;
    const notes = [it.notes, it.link].filter(Boolean).join("\n");
    itemSheet("plan", null, { date: S.trip.startDate || "", status: "Maybe", title: it.title, address: it.address || "", notes },
      { heading: "Move to a day", afterSave: () => deleteDoc(doc(col(), it.id)).catch(fail) });
    return;
  }
  const pr = e.target.closest("[data-premove]");
  if (pr && canEdit()) { deleteDoc(doc(db, "trips", S.tripId, "packing", pr.dataset.premove)).catch(fail); return; }
  const at = e.target.closest("[data-attach]");
  if (at) { pickFile(at.dataset.attach); return; }
  const fl = e.target.closest("[data-file]");
  if (fl) { const [iid, fid] = fl.dataset.file.split("|"); viewFile(iid, fid); return; }
  const vt = e.target.closest("[data-vote]");
  if (vt) { toggleVote(vt.dataset.vote); return; }
  const cm = e.target.closest("[data-comments]");
  if (cm) { commentSheet(cm.dataset.comments); return; }
  const td = e.target.closest("[data-edit-todo]");
  if (td && canEdit()) { const it = S.items.find((i) => i.id === td.dataset.editTodo); if (it) itemSheet("todo", it, {}); return; }
  const ad = e.target.closest("[data-addday]");
  if (ad && canEdit()) { itemSheet("plan", null, { date: ad.dataset.addday, status: "Confirmed" }); return; }
  const card = e.target.closest(".card[data-id]");
  if (card && canEdit()) {
    const it = S.items.find((i) => i.id === card.dataset.id);
    if (it) itemSheet(it.type, it, {});
  }
});
document.addEventListener("keydown", (e) => {
  if ((e.key === "Enter" || e.key === " ") && e.target.matches(".card[data-id][role=button], [data-edit-todo][role=button]")) { e.preventDefault(); e.target.click(); }
});
document.addEventListener("change", (e) => {
  const ch = e.target.closest("[data-check]");
  if (ch && canEdit()) updateDoc(doc(db, "trips", S.tripId, "items", ch.dataset.check), { done: ch.checked }).catch(fail);
  const pc = e.target.closest("[data-pcheck]");
  if (pc && canEdit()) updateDoc(doc(db, "trips", S.tripId, "packing", pc.dataset.pcheck), { done: pc.checked }).catch(fail);
});
