import { firebaseConfig } from "./firebase-config.js";
import { initializeApp } from "https://www.gstatic.com/firebasejs/10.14.1/firebase-app.js";
import {
  getAuth, GoogleAuthProvider, signInWithPopup, signInWithRedirect, getRedirectResult,
  onAuthStateChanged, signOut
} from "https://www.gstatic.com/firebasejs/10.14.1/firebase-auth.js";
import {
  initializeFirestore, persistentLocalCache, persistentMultipleTabManager,
  collection, doc, setDoc, addDoc, updateDoc, deleteDoc, onSnapshot, query, where,
  getDocs, writeBatch, arrayUnion, arrayRemove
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
  theme: "nature", themeUnsub: null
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
function chooseTheme(id) {
  applyTheme(id);
  lsSet("th-last", S.theme);
  if (S.user) {
    lsSet("th-" + S.user.uid, S.theme);
    setDoc(doc(db, "users", S.user.uid), { theme: S.theme }).catch(() => {});
  }
}
function startThemeSync() {
  if (S.themeUnsub) S.themeUnsub();
  const cached = lsGet("th-" + S.user.uid);
  if (cached) applyTheme(cached);
  S.themeUnsub = onSnapshot(doc(db, "users", S.user.uid), (snap) => {
    const th = snap.exists() ? snap.data().theme : null;
    if (th && THEMES.some((x) => x.id === th) && th !== S.theme) {
      applyTheme(th); lsSet("th-" + S.user.uid, th); lsSet("th-last", th);
      syncThemeSheet();
    }
  }, () => {});
}
function stopThemeSync() { if (S.themeUnsub) { S.themeUnsub(); S.themeUnsub = null; } }
function syncThemeSheet() {
  document.querySelectorAll(".theme-opt").forEach((b) => b.setAttribute("aria-pressed", String(b.dataset.theme === S.theme)));
}
function themeSheet() {
  const sheet = $("#sheet");
  sheet.innerHTML = `<div class="scrim"><div class="sheet" role="dialog" aria-modal="true" aria-label="Choose a theme">
    <h2>Theme</h2><p class="muted small" style="margin:2px 0 0">This only changes how Travel Hub looks for you. It follows your Google account to your other devices.</p>
    <div class="themes">${THEMES.map((t) => `<button class="theme-opt" data-theme="${t.id}" aria-pressed="${t.id === S.theme}">
      <span><span class="name">${esc(t.name)}</span><br><span class="sub">${t.dark ? "Dark" : "Light"}</span></span>
      <span class="dots">${t.swatches.map((c) => `<i style="background:${c}"></i>`).join("")}</span></button>`).join("")}</div>
    <div class="btns"><button class="primary" type="button" data-done>Done</button></div></div></div>`;
  const close = () => { sheet.innerHTML = ""; };
  $(".scrim", sheet).onclick = (e) => { if (e.target.classList.contains("scrim")) close(); };
  $("[data-done]", sheet).onclick = close;
  sheet.querySelectorAll(".theme-opt").forEach((b) => b.onclick = () => { chooseTheme(b.dataset.theme); syncThemeSheet(); });
}
applyTheme(lsGet("th-last"));

const TABS = [
  { id: "overview", label: "Overview" },
  { id: "plan", label: "Plan", type: "plan" },
  { id: "bookings", label: "Bookings", type: "booking" },
  { id: "lodging", label: "Stays", type: "lodging" },
  { id: "food", label: "Food", type: "restaurant" },
  { id: "ideas", label: "Maybe", type: "idea" },
  { id: "packing", label: "Packing", type: "packing" },
  { id: "notes", label: "Notes", type: "note" }
];

const SCHEMAS = {
  booking: { name: "booking", fields: [
    { k: "kind", label: "Type", t: "select", opts: ["Flight", "Parking", "Rental car", "Train or bus", "Other"] },
    { k: "title", label: "Title", t: "text", req: 1, ph: "United 2251, EWR to PHX" },
    { k: "when", label: "Date and time", t: "text", ph: "Mon 1/24, departs 7:09 AM" },
    { k: "confirmation", label: "Confirmation number", t: "text" },
    { k: "phone", label: "Phone", t: "tel" },
    { k: "address", label: "Address", t: "text" },
    { k: "notes", label: "Notes", t: "textarea" }
  ] },
  lodging: { name: "stay", fields: [
    { k: "title", label: "Name", t: "text", req: 1, ph: "Sedona Airbnb" },
    { k: "address", label: "Address", t: "text" },
    { k: "checkIn", label: "Check in date", t: "date" },
    { k: "checkInTime", label: "Check in time", t: "text", ph: "after 4 PM" },
    { k: "checkOut", label: "Check out date", t: "date" },
    { k: "checkOutTime", label: "Check out time", t: "text", ph: "by 10 AM" },
    { k: "confirmation", label: "Confirmation number", t: "text" },
    { k: "phone", label: "Host or front desk phone", t: "tel" },
    { k: "notes", label: "Notes", t: "textarea" }
  ] },
  plan: { name: "plan item", fields: [
    { k: "date", label: "Day", t: "date", req: 1 },
    { k: "time", label: "Time (optional)", t: "time" },
    { k: "title", label: "What", t: "text", req: 1, ph: "Hike, drive, dinner..." },
    { k: "status", label: "Status", t: "select", opts: ["Confirmed", "Maybe"] },
    { k: "notes", label: "Notes", t: "textarea" }
  ] },
  idea: { name: "idea", fields: [
    { k: "title", label: "Idea", t: "text", req: 1 },
    { k: "link", label: "Link", t: "url" },
    { k: "notes", label: "Notes", t: "textarea" }
  ] },
  restaurant: { name: "restaurant", fields: [
    { k: "title", label: "Name", t: "text", req: 1 },
    { k: "cuisine", label: "Kind of food", t: "text" },
    { k: "area", label: "Where", t: "text", ph: "Town or neighborhood" },
    { k: "status", label: "Status", t: "select", opts: ["Option", "Booked", "Been there"] },
    { k: "link", label: "Link", t: "url" },
    { k: "phone", label: "Phone", t: "tel" },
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
    }
    renderTrip();
  }, () => {
    S.trip = null;
    S.tripError = "You can't open this trip. Ask the owner to invite " + (S.email || "your Google account") + ".";
    renderTrip();
  }));
  S.tripUnsubs.push(onSnapshot(collection(db, "trips", id, "items"), (snap) => {
    S.items = snap.docs.map((d) => ({ id: d.id, ...d.data() }));
    renderList();
  }, () => {}));
}

/* ---------- router ---------- */
function route() {
  if (!S.user) { stopTripListeners(); S.tripId = null; renderLogin(); return; }
  const m = location.hash.match(/^#\/trip\/([A-Za-z0-9]+)/);
  if (m) openTrip(m[1]);
  else { stopTripListeners(); S.tripId = null; S.trip = null; renderHome(); }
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

function tripCard(t) {
  const role = roleOf(t);
  const label = role === "owner" ? "Owner" : role === "editor" ? "Can edit" : "View only";
  return `<a class="card tap" href="#/trip/${t.id}" style="text-decoration:none;color:inherit">
    <div class="row"><span class="title">${esc(t.title || "Untitled trip")}</span><span class="chip ${role === "viewer" ? "muted" : ""}">${label}</span></div>
    <div class="meta">${esc(fmtRange(t.startDate, t.endDate))}</div>
    ${role !== "owner" ? `<div class="meta">Shared by ${esc(t.ownerEmail)}</div>` : ""}
  </a>`;
}

function renderHome() {
  if (!S.user) return;
  const today = todayStr();
  const all = [...S.trips.values()];
  const upcoming = all.filter((t) => !(t.endDate || t.startDate) || (t.endDate || t.startDate) >= today)
    .sort((a, b) => (a.startDate || "9999").localeCompare(b.startDate || "9999"));
  const past = all.filter((t) => (t.endDate || t.startDate) && (t.endDate || t.startDate) < today)
    .sort((a, b) => (b.startDate || "").localeCompare(a.startDate || ""));
  root.innerHTML = `
    <div class="top"><h1>Travel Hub</h1><button class="iconbtn" id="themebtn">Theme</button><button class="iconbtn" id="signout" title="Sign out">Sign out</button></div>
    <main>
      <p class="muted small" style="margin:10px 2px">Signed in as ${esc(S.email)}</p>
      ${all.length === 0 ? `<div class="empty">No trips yet. Tap <b>New trip</b> to start one, or ask a friend to invite ${esc(S.email)}.</div>` : ""}
      ${upcoming.length ? `<div class="section-title">Upcoming and undated</div>${upcoming.map(tripCard).join("")}` : ""}
      ${past.length ? `<div class="section-title">Past</div>${past.map(tripCard).join("")}` : ""}
    </main>
    <button class="primary fab" id="newtrip">+ New trip</button>`;
  $("#signout").onclick = () => signOut(auth);
  $("#themebtn").onclick = themeSheet;
  $("#newtrip").onclick = newTripSheet;
}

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
  // Don't clobber the overview form while someone is typing in it.
  if (S.tab === "overview" && $("#content") && $("#content").contains(document.activeElement) && document.activeElement.matches("input,textarea,select")) return;

  const role = myRole();
  const roleLabel = role === "owner" ? "Owner" : role === "editor" ? "Can edit" : "View only";
  root.innerHTML = `
    <div class="top"><button class="iconbtn" id="back" aria-label="Back to trips">&lsaquo; Trips</button>
      <h1>${esc(t.title || "Untitled trip")}</h1><span class="chip ${role === "viewer" ? "muted" : ""}">${roleLabel}</span><button class="iconbtn" id="themebtn">Theme</button></div>
    <nav class="tabs" role="tablist">${TABS.map((x) => `<button class="tab" role="tab" data-tab="${x.id}" aria-selected="${x.id === S.tab}">${x.label}</button>`).join("")}</nav>
    <main id="content"></main>`;
  $("#back").onclick = () => { location.hash = "#/"; };
  $("#themebtn").onclick = themeSheet;
  root.querySelectorAll(".tab").forEach((b) => b.onclick = () => { S.tab = b.dataset.tab; renderTrip(); window.scrollTo(0, 0); });
  renderTabShell();
}

function renderTabShell() {
  const c = $("#content");
  if (S.tab === "overview") { renderOverview(c); return; }
  const tab = TABS.find((x) => x.id === S.tab);
  const sc = SCHEMAS[tab.type];
  c.innerHTML = `${tab.type === "packing" && canEdit() ? `<form id="quickadd" class="inline" style="margin:10px 0"><input id="quickin" placeholder="Add an item and press enter" autocomplete="off"><button class="primary" type="submit">Add</button></form>` : ""}
    <div id="list"></div>
    ${canEdit() && tab.type !== "packing" ? `<button class="primary fab" id="add">+ Add ${sc.name}</button>` : ""}`;
  if ($("#add")) $("#add").onclick = () => itemSheet(tab.type, null, defaultsFor(tab.type));
  if ($("#quickadd")) $("#quickadd").onsubmit = (e) => {
    e.preventDefault();
    const v = $("#quickin").value.trim();
    if (!v) return;
    addDoc(collection(db, "trips", S.tripId, "items"), { type: "packing", title: v, done: false, createdAt: Date.now(), createdBy: S.email }).catch(fail);
    $("#quickin").value = "";
  };
  renderList();
}

function defaultsFor(type) {
  if (type === "plan") return { date: S.trip.startDate || "", status: "Confirmed" };
  if (type === "booking") return { kind: "Flight" };
  if (type === "restaurant") return { status: "Option" };
  return {};
}

const link = (href, text, ext) => `<a class="mini" href="${esc(href)}"${ext ? ' target="_blank" rel="noopener noreferrer"' : ""}>${text}</a>`;
const copyBtn = (v, text) => `<button class="mini" data-copy="${esc(v)}">${text}</button>`;

function renderList() {
  const el = $("#list");
  if (!el || S.tab === "overview" || !S.trip) return;
  const tab = TABS.find((x) => x.id === S.tab);
  const items = S.items.filter((i) => i.type === tab.type);
  const edit = canEdit();
  const cardOpen = (i) => `<div class="card ${edit ? "tap" : ""}" data-id="${i.id}"${edit ? ' role="button" tabindex="0"' : ""}>`;
  let html = "";

  if (tab.type === "plan") html = renderPlan(items, cardOpen, edit);
  else if (!items.length) html = `<div class="empty">Nothing here yet.${edit ? " Tap the button below to add something." : ""}</div>`;
  else if (tab.type === "booking") {
    html = items.sort((a, b) => (a.createdAt || 0) - (b.createdAt || 0)).map((i) => `${cardOpen(i)}
      <div class="row"><span class="title">${esc(i.title)}</span><span class="chip">${esc(i.kind || "Booking")}</span></div>
      ${i.when ? `<div class="meta">${esc(i.when)}</div>` : ""}
      ${i.address ? `<div class="meta">${esc(i.address)}</div>` : ""}
      ${i.confirmation ? `<div class="meta">Confirmation: <b>${esc(i.confirmation)}</b></div>` : ""}
      ${i.notes ? `<div class="notes">${esc(i.notes)}</div>` : ""}
      <div class="actions">${i.confirmation ? copyBtn(i.confirmation, "Copy number") : ""}${i.phone ? link(telHref(i.phone), "Call " + esc(i.phone)) : ""}${i.address ? link(mapsUrl(i.address), "Map", 1) : ""}</div></div>`).join("");
  } else if (tab.type === "lodging") {
    html = items.sort((a, b) => (a.checkIn || "9999").localeCompare(b.checkIn || "9999")).map((i) => `${cardOpen(i)}
      <div class="row"><span class="title">${esc(i.title)}</span></div>
      ${i.address ? `<div class="meta">${esc(i.address)}</div>` : ""}
      <div class="meta">${i.checkIn ? `In: ${esc(fmtDate(i.checkIn))} ${esc(i.checkInTime || "")}` : ""}${i.checkIn && i.checkOut ? " &middot; " : ""}${i.checkOut ? `Out: ${esc(fmtDate(i.checkOut))} ${esc(i.checkOutTime || "")}` : ""}</div>
      ${i.confirmation ? `<div class="meta">Confirmation: <b>${esc(i.confirmation)}</b></div>` : ""}
      ${i.notes ? `<div class="notes">${esc(i.notes)}</div>` : ""}
      <div class="actions">${i.confirmation ? copyBtn(i.confirmation, "Copy number") : ""}${i.phone ? link(telHref(i.phone), "Call") : ""}${i.address ? link(mapsUrl(i.address), "Map", 1) : ""}</div></div>`).join("");
  } else if (tab.type === "restaurant") {
    const rank = { "Booked": 0, "Option": 1, "Been there": 2 };
    html = items.sort((a, b) => (rank[a.status] ?? 1) - (rank[b.status] ?? 1) || (a.createdAt || 0) - (b.createdAt || 0)).map((i) => `${cardOpen(i)}
      <div class="row"><span class="title">${esc(i.title)}</span><span class="chip ${i.status === "Been there" ? "muted" : ""}">${esc(i.status || "Option")}</span></div>
      <div class="meta">${esc([i.cuisine, i.area].filter(Boolean).join(" · "))}</div>
      ${i.notes ? `<div class="notes">${esc(i.notes)}</div>` : ""}
      <div class="actions">${safeUrl(i.link) ? link(safeUrl(i.link), "Website", 1) : ""}${i.phone ? link(telHref(i.phone), "Call") : ""}${i.area || i.title ? link(mapsUrl(i.title + " " + (i.area || "")), "Map", 1) : ""}</div></div>`).join("");
  } else if (tab.type === "idea") {
    html = items.sort((a, b) => (a.createdAt || 0) - (b.createdAt || 0)).map((i) => `${cardOpen(i)}
      <div class="row"><span class="title">${esc(i.title)}</span></div>
      ${i.notes ? `<div class="notes">${esc(i.notes)}</div>` : ""}
      <div class="actions">${safeUrl(i.link) ? link(safeUrl(i.link), "Open link", 1) : ""}${edit ? `<button class="mini" data-move="${i.id}">Move to a day</button>` : ""}</div></div>`).join("");
  } else if (tab.type === "packing") {
    const sorted = items.sort((a, b) => (a.done === b.done ? (a.createdAt || 0) - (b.createdAt || 0) : a.done ? 1 : -1));
    const done = items.filter((i) => i.done).length;
    html = (items.length ? `<div class="section-title">${done} of ${items.length} packed</div>` : "") +
      (sorted.length ? sorted.map((i) => `<div class="check ${i.done ? "done" : ""}">
        <input type="checkbox" data-check="${i.id}" ${i.done ? "checked" : ""} ${edit ? "" : "disabled"} aria-label="Packed: ${esc(i.title)}">
        <span class="label">${esc(i.title)}</span>
        ${edit ? `<button class="iconbtn" data-remove="${i.id}" aria-label="Remove ${esc(i.title)}">&times;</button>` : ""}</div>`).join("") : `<div class="empty">Nothing on the list yet.</div>`);
  } else if (tab.type === "note") {
    html = items.sort((a, b) => (a.createdAt || 0) - (b.createdAt || 0)).map((i) => `${cardOpen(i)}
      <div class="title">${esc(i.title)}</div>${i.body ? `<div class="notes">${esc(i.body)}</div>` : ""}</div>`).join("") ||
      `<div class="empty">No notes yet.${edit ? " Tap the button below to add one." : ""}</div>`;
  }
  el.innerHTML = html;
}

function renderPlan(items, cardOpen, edit) {
  const t = S.trip;
  const byDate = new Map();
  if (t.startDate) {
    const end = t.endDate && t.endDate >= t.startDate ? t.endDate : t.startDate;
    let d = t.startDate, guard = 0;
    while (d <= end && guard++ < 90) { byDate.set(d, []); d = addDays(d, 1); }
  }
  items.forEach((i) => { const k = i.date || ""; if (!byDate.has(k)) byDate.set(k, []); byDate.get(k).push(i); });
  if (!byDate.size) return `<div class="empty">Set the trip dates on the Overview tab to get a day-by-day plan.</div>`;
  const dates = [...byDate.keys()].sort();
  return dates.map((d) => {
    const list = byDate.get(d).sort((a, b) => (a.time || "99:99").localeCompare(b.time || "99:99") || (a.createdAt || 0) - (b.createdAt || 0));
    const n = t.startDate && d >= t.startDate ? Math.round((parseDate(d) - parseDate(t.startDate)) / 86400000) + 1 : null;
    return `<div class="day-head"><h3>${d ? esc(fmtDate(d)) : "No day set"}</h3><span class="muted small">${n ? "Day " + n : ""}</span></div>
      ${list.map((i) => `${cardOpen(i)}<div class="row"><span><span class="time">${esc(fmtTime(i.time) || "Anytime")}</span> <span class="title">${esc(i.title)}</span></span>
        ${i.status === "Maybe" ? '<span class="chip maybe">Maybe</span>' : ""}</div>
        ${i.notes ? `<div class="notes">${esc(i.notes)}</div>` : ""}</div>`).join("") || `<div class="meta" style="margin:4px 2px">Nothing planned yet</div>`}
      ${edit && d ? `<div class="actions"><button class="mini" data-addday="${d}">+ Add to this day</button></div>` : ""}`;
  }).join("");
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
    : `<section class="panel"><h2>Sharing</h2><div class="meta">Shared by ${esc(t.ownerEmail)}. You have ${myRole() === "editor" ? "edit" : "view-only"} access.</div></section>`}`;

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
    const snap = await getDocs(collection(db, "trips", id, "items"));
    for (let i = 0; i < snap.docs.length; i += 400) {
      const b = writeBatch(db);
      snap.docs.slice(i, i + 400).forEach((d) => b.delete(d.ref));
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
      return `<label for="${id}">${esc(f.label)}</label><input id="${id}" data-k="${f.k}" type="${f.t}" value="${esc(v)}"${ph}${req} ${f.t === "url" ? 'inputmode="url" autocapitalize="none"' : ""}>`;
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
  if (first && !values[fields[0].k]) setTimeout(() => first.focus(), 50);
}

function itemSheet(type, item, defaults, opts = {}) {
  const sc = SCHEMAS[type];
  const col = () => collection(db, "trips", S.tripId, "items");
  openForm({
    heading: (opts.heading || (item ? "Edit " : "Add ") + sc.name),
    fields: sc.fields,
    values: { ...defaults, ...(item || {}) },
    onSave: (v) => {
      if (type === "lodging" && v.checkIn && v.checkOut && v.checkOut < v.checkIn) { toast("Check out is before check in"); return false; }
      if (type === "idea" || type === "restaurant") { if (v.link && !safeUrl(v.link)) { toast("That link doesn't look right"); return false; } if (v.link) v.link = safeUrl(v.link); }
      if (item) updateDoc(doc(col(), item.id), { ...v, updatedBy: S.email }).catch(fail);
      else addDoc(col(), { type, ...v, createdAt: Date.now(), createdBy: S.email }).catch(fail);
      if (opts.afterSave) opts.afterSave();
      return true;
    },
    onDelete: item && !opts.noDelete ? () => deleteDoc(doc(col(), item.id)).catch(fail) : null
  });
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
    itemSheet("plan", null, { date: S.trip.startDate || "", status: "Maybe", title: it.title, notes },
      { heading: "Move to a day", afterSave: () => deleteDoc(doc(col(), it.id)).catch(fail) });
    return;
  }
  const rm = e.target.closest("[data-remove]");
  if (rm && canEdit()) { deleteDoc(doc(col(), rm.dataset.remove)).catch(fail); return; }
  const ad = e.target.closest("[data-addday]");
  if (ad && canEdit()) { itemSheet("plan", null, { date: ad.dataset.addday, status: "Confirmed" }); return; }
  const card = e.target.closest(".card[data-id]");
  if (card && canEdit()) {
    const it = S.items.find((i) => i.id === card.dataset.id);
    if (it) itemSheet(it.type, it, {});
  }
});
document.addEventListener("keydown", (e) => {
  if ((e.key === "Enter" || e.key === " ") && e.target.matches(".card[data-id][role=button]")) { e.preventDefault(); e.target.click(); }
});
document.addEventListener("change", (e) => {
  const ch = e.target.closest("[data-check]");
  if (ch && canEdit()) updateDoc(doc(db, "trips", S.tripId, "items", ch.dataset.check), { done: ch.checked }).catch(fail);
});
