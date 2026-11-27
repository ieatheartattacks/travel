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
  c.innerHTML = `${tab.type === "plan" ? `<div class="actions" style="margin:12px 0 2px"><button class="mini" id="exportics">Download whole trip (.ics)</button></div>
    <p class="muted small" style="margin:4px 2px 0">Tap Add to Google Calendar on any entry for just that one, or download the whole trip as one calendar file to import.</p>` : ""}
    ${(tab.type === "booking" || tab.type === "lodging") && canEdit() ? `<div class="actions" style="margin:12px 0 2px"><button class="mini js-import" type="button">Import from confirmations</button></div>` : ""}
    ${tab.type === "packing" && canEdit() ? `<form id="quickadd" class="inline" style="margin:10px 0"><input id="quickin" placeholder="Add an item and press enter" autocomplete="off"><button class="primary" type="submit">Add</button></form>` : ""}
    <div id="list"></div>
    ${canEdit() && tab.type !== "packing" ? `<button class="primary fab" id="add">+ Add ${sc.name}</button>` : ""}`;
  if ($("#add")) $("#add").onclick = () => itemSheet(tab.type, null, defaultsFor(tab.type));
  if ($("#exportics")) $("#exportics").onclick = downloadIcs;
  c.querySelectorAll(".js-import").forEach((b) => b.onclick = importSheet);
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
const addrLink = (a) => `<div class="meta"><a class="addr" href="${esc(mapsUrl(a))}" target="_blank" rel="noopener noreferrer">${esc(a)}</a></div>`;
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
    html = items.sort((a, b) => (a.createdAt || 0) - (b.createdAt || 0)).map((i) => (i.kind === "Flight" && Array.isArray(i.legs) && i.legs.length) ? flightCard(i, cardOpen) : `${cardOpen(i)}
      <div class="row"><span class="title">${esc(i.title)}</span><span class="chip">${esc(i.kind || "Booking")}</span></div>
      ${bookingWhen(i) ? `<div class="meta">${esc(bookingWhen(i))}</div>` : ""}
      ${i.address ? addrLink(i.address) : ""}
      ${i.confirmation ? `<div class="meta">Confirmation: <b>${esc(i.confirmation)}</b></div>` : ""}
      ${i.notes ? `<div class="notes">${esc(i.notes)}</div>` : ""}
      <div class="actions">${i.confirmation ? copyBtn(i.confirmation, "Copy number") : ""}${i.phone ? link(telHref(i.phone), "Call " + esc(i.phone)) : ""}</div></div>`).join("");
  } else if (tab.type === "lodging") {
    html = items.sort((a, b) => (a.checkIn || "9999").localeCompare(b.checkIn || "9999")).map((i) => `${cardOpen(i)}
      <div class="row"><span class="title">${esc(i.title)}</span></div>
      ${i.address ? addrLink(i.address) : ""}
      <div class="meta">${i.checkIn ? `In: ${esc(fmtDate(i.checkIn))} ${esc(i.checkInTime || "")}` : ""}${i.checkIn && i.checkOut ? " &middot; " : ""}${i.checkOut ? `Out: ${esc(fmtDate(i.checkOut))} ${esc(i.checkOutTime || "")}` : ""}</div>
      ${i.confirmation ? `<div class="meta">Confirmation: <b>${esc(i.confirmation)}</b></div>` : ""}
      ${i.notes ? `<div class="notes">${esc(i.notes)}</div>` : ""}
      <div class="actions">${i.confirmation ? copyBtn(i.confirmation, "Copy number") : ""}${i.phone ? link(telHref(i.phone), "Call") : ""}</div></div>`).join("");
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
const planEvent = (i) => mkEv(i.id, (i.status === "Maybe" ? "Maybe: " : "") + i.title, i.date, i.time, { details: i.notes });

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
      if (i.checkIn) out.push({ src: i, date: i.checkIn, time: "", timeText: i.checkInTime || "", sort: "23:58", chip: "Stay", title: "Check in: " + i.title, sub: "", addr: i.address,
        ev: mkEv(`${i.id}-in`, "Check in: " + i.title, i.checkIn, "", { location: i.address, details: d(i.checkInTime && "Check in " + i.checkInTime) }) });
      if (i.checkOut) out.push({ src: i, date: i.checkOut, time: "", timeText: i.checkOutTime || "", sort: "00:00", chip: "Stay", title: "Check out: " + i.title, sub: "",
        ev: mkEv(`${i.id}-out`, "Check out: " + i.title, i.checkOut, "", { location: i.address, details: d(i.checkOutTime && "Check out " + i.checkOutTime) }) });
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

function renderPlan(items, cardOpen, edit) {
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
    html: `${cardOpen(i)}<div class="row"><span><span class="time">${esc(fmtTime(i.time) || "Anytime")}</span> <span class="title">${esc(i.title)}</span></span>
      ${i.status === "Maybe" ? '<span class="chip maybe">Maybe</span>' : ""}</div>
      ${i.notes ? `<div class="notes">${esc(i.notes)}</div>` : ""}
      ${i.date ? `<div class="actions">${gcalBtn(planEvent(i))}</div>` : ""}</div>`
  }));
  const { out, undated } = timelineEntries();
  out.forEach((e) => put(e.date, { sort: e.sort, created: e.src.createdAt || 0, html: derivedCard(e, edit) }));
  const note = undated ? `<p class="muted small" style="margin:10px 2px">${undated} booking${undated > 1 ? "s or stays have" : " or stay has"} no date yet, so ${undated > 1 ? "they aren't" : "it isn't"} on this timeline.</p>` : "";
  if (!byDate.size) return `${note}<div class="empty">Set the trip dates on the Overview tab to get a day-by-day plan.</div>`;
  const dates = [...byDate.keys()].sort();
  return note + dates.map((d) => {
    const list = byDate.get(d).sort((a, b) => a.sort.localeCompare(b.sort) || a.created - b.created);
    const n = t.startDate && d >= t.startDate ? Math.round((parseDate(d) - parseDate(t.startDate)) / 86400000) + 1 : null;
    return `<div class="day-head"><h3>${d ? esc(fmtDate(d)) : "No day set"}</h3><span class="muted small">${n ? "Day " + n : ""}</span></div>
      ${list.map((x) => x.html).join("") || `<div class="meta" style="margin:4px 2px">Nothing planned yet</div>`}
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
    : `<section class="panel"><h2>Sharing</h2><div class="meta">Shared by ${esc(t.ownerEmail)}. You have ${myRole() === "editor" ? "edit" : "view-only"} access.</div></section>`}`;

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
  if (first && !values[fields[0].k]) setTimeout(() => { if (!form.contains(document.activeElement)) first.focus(); }, 50);
}

function itemSheet(type, item, defaults, opts = {}) {
  if (type === "booking") { bookingSheet(item, defaults); return; }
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
function flightCard(i, cardOpen) {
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
    ${i.notes ? `<div class="notes">${esc(i.notes)}</div>` : ""}
    <div class="actions">${i.confirmation ? copyBtn(i.confirmation, "Copy number") : ""}</div></div>`;
}

function bookingSheet(item, defaults) {
  const base = { ...defaults, ...(item || {}) };
  const hasLegs = Array.isArray(base.legs) && base.legs.length > 0;
  const st = {
    kind: base.kind || "Flight",
    legs: hasLegs ? base.legs.map((l) => ({ ...BLANK_LEG, ...l })) : [{ ...BLANK_LEG }],
    layover: hasLegs && base.legs.length > 1,
    c: { title: base.title || "", date: base.date || "", time: base.time || "", endDate: base.endDate || "", endTime: base.endTime || "", confirmation: base.confirmation || "", phone: base.phone || "", address: base.address || "", notes: base.notes || "" }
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
        ${ct("notes", "Notes")}`
      : `
        ${cf("title", "Title", "text", 'required placeholder="Airport parking, Thrifty pickup..."')}
        <div class="pair"><div>${cf("date", DATE_LABELS[st.kind][0], "date")}</div><div>${cf("time", DATE_LABELS[st.kind][1], "time")}</div></div>
        <div class="pair"><div>${cf("endDate", DATE_LABELS[st.kind][2], "date")}</div><div>${cf("endTime", DATE_LABELS[st.kind][3], "time")}</div></div>
        <p class="muted small" style="margin:6px 0 0">With a date, this shows up on the Plan tab.</p>
        ${cf("confirmation", "Confirmation number")}
        ${cf("phone", "Phone", "tel")}
        ${cf("address", "Address")}
        ${ct("notes", "Notes")}`}
      <div class="btns"><button class="primary" type="submit">Save</button>
      <button class="secondary" type="button" data-cancel>Cancel</button>
      ${item ? '<button class="danger" type="button" data-del>Delete</button>' : ""}</div></form></div>`;
    const form = $("form", sheet);
    $(".scrim", sheet).onclick = (e) => { if (e.target.classList.contains("scrim")) close(); };
    $("[data-cancel]", sheet).onclick = close;
    if (item) $("[data-del]", sheet).onclick = () => { if (confirm("Delete this booking?")) { deleteDoc(doc(col(), item.id)).catch(fail); close(); } };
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
      let data;
      if (st.kind === "Flight") {
        const legs = shownLegs().map((l) => ({
          ...l,
          dep: /^[a-z]{3}$/i.test(l.dep) ? l.dep.toUpperCase() : l.dep,
          arr: /^[a-z]{3}$/i.test(l.arr) ? l.arr.toUpperCase() : l.arr,
          flight: l.flight.toUpperCase()
        }));
        data = { kind: "Flight", legs, title: flightTitle(legs), confirmation: st.c.confirmation, notes: st.c.notes, when: "", date: "", time: "", endDate: "", endTime: "", phone: "", address: "" };
      } else {
        if (!st.c.title) { toast("Add a title"); return; }
        if (st.c.date && st.c.endDate && st.c.endDate < st.c.date) { toast("The end date is before the start date"); return; }
        data = { kind: st.kind, legs: [], title: st.c.title, when: "", date: st.c.date, time: st.c.time, endDate: st.c.endDate, endTime: st.c.endTime, confirmation: st.c.confirmation, phone: st.c.phone, address: st.c.address, notes: st.c.notes };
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
    { "kind": "Flight", "legs": [ { "flight": "AA 1391", "dep": "PHL", "depDate": "2027-02-10", "depTime": "22:30", "arr": "PSP", "arrDate": "2027-02-11", "arrTime": "06:15" } ], "confirmation": "ABC123", "notes": "" },
    { "kind": "Rental car", "title": "Thrifty", "date": "2027-02-11", "time": "08:00", "endDate": "2027-02-14", "endTime": "09:00", "confirmation": "", "phone": "", "address": "", "notes": "" }
  ],
  "stays": [ { "title": "", "address": "", "checkIn": "2027-02-11", "checkInTime": "after 4 PM", "checkOut": "2027-02-14", "checkOutTime": "by 10 AM", "confirmation": "", "phone": "", "notes": "" } ],
  "plan": [ { "date": "2027-02-12", "time": "09:30", "title": "", "status": "Confirmed", "notes": "" } ],
  "restaurants": [ { "title": "", "cuisine": "", "area": "", "status": "Option", "link": "", "phone": "", "notes": "" } ],
  "ideas": [ { "title": "", "link": "", "notes": "" } ],
  "packing": [ "Hiking boots" ],
  "notes": [ { "title": "", "body": "" } ]
}

Rules:
- Dates are YYYY-MM-DD and times are 24-hour HH:MM.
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
        { kind, legs, title, confirmation: conf, notes, when: "", date: "", time: "", endDate: "", endTime: "", phone: "", address: "" }, dupeKey("booking", conf, title, legs[0].depDate));
    } else {
      const title = clip(b.title, 200);
      if (!title) { warnings.push(`A ${kind.toLowerCase()} booking had no title, so it was skipped.`); return; }
      const date = validDate(b.date);
      add("booking", kind, title, [date ? fmtDate(date) : "No date, so it won't show on the Plan tab", validTime(b.time) && fmtTime(validTime(b.time))].filter(Boolean).join(" · "),
        { kind, legs: [], title, when: "", date, time: validTime(b.time), endDate: validDate(b.endDate), endTime: validTime(b.endTime), confirmation: conf, phone: clip(b.phone, 40), address: clip(b.address, 300), notes },
        dupeKey("booking", conf, title, date));
    }
  });
  list("stays").forEach((x) => {
    const title = clip(x && x.title, 200);
    if (!title) { warnings.push("A stay had no name, so it was skipped."); return; }
    const conf = clip(x.confirmation, 80), ci = validDate(x.checkIn), co = validDate(x.checkOut);
    add("lodging", "Stay", title, [ci && "In " + fmtDate(ci), co && "Out " + fmtDate(co)].filter(Boolean).join(" · ") || "No dates, so it won't show on the Plan tab",
      { title, address: clip(x.address, 300), checkIn: ci, checkInTime: clip(x.checkInTime, 60), checkOut: co, checkOutTime: clip(x.checkOutTime, 60), confirmation: conf, phone: clip(x.phone, 40), notes: clip(x.notes, 2000) },
      dupeKey("lodging", conf, title, ci));
  });
  list("plan").forEach((x) => {
    const title = clip(x && x.title, 200), date = validDate(x && x.date);
    if (!title || !date) { warnings.push(`A plan item${title ? ` ("${title}")` : ""} needs a title and a valid date, so it was skipped.`); return; }
    const time = validTime(x.time);
    add("plan", "Plan", title, fmtDate(date) + (time ? " · " + fmtTime(time) : ""),
      { title, date, time, status: x.status === "Maybe" ? "Maybe" : "Confirmed", notes: clip(x.notes, 2000) }, "plan|" + title.toLowerCase() + "|" + date);
  });
  list("restaurants").forEach((x) => {
    const title = clip(x && x.title, 200);
    if (!title) { warnings.push("A restaurant had no name, so it was skipped."); return; }
    add("restaurant", "Food", title, [clip(x.cuisine, 60), clip(x.area, 80)].filter(Boolean).join(" · "),
      { title, cuisine: clip(x.cuisine, 60), area: clip(x.area, 80), status: ["Option", "Booked", "Been there"].includes(x.status) ? x.status : "Option", link: safeUrl(x.link), phone: clip(x.phone, 40), notes: clip(x.notes, 2000) },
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
    if (["restaurant", "idea", "packing", "note"].includes(i.type)) have.add(i.type + "|" + (i.title || "").toLowerCase());
  });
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
      chosen.forEach((r, i) => batch.set(doc(collection(db, "trips", S.tripId, "items")), { ...r.fields, createdAt: now + i, createdBy: S.email }));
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
