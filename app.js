// Bays De Noc Ice Report — app logic. Plain script, no build step.
(function () {
  "use strict";
  const VERSION = "3.4", VERSION_DATE = "Dec 22, 2026";
  const CFG = window.ICE_CONFIG;
  const LIVE = !!(CFG.SUPABASE_URL && CFG.SUPABASE_ANON_KEY);
  const TZ = "America/Detroit";
  const H = 3600e3;
  const FRESH_H = 48, OLD_H = 24 * 7, NEAR_M = 1609; // one mile
  const ONSITE_M = 805, CLASH_M = 1000, CLASH_H = 12, PER_HOUR = 5, THIN_IN = 2; // half a mile; 1 km and 12 hr for "nearby"; posts per phone per hour
  const $ = (id) => document.getElementById(id);

  const CONDS = [
    ["cracks", "Cracks"], ["ridge", "Pressure ridge"], ["heave", "Heaving / shove"],
    ["snow", "Snow on top"], ["water_on", "Water on top"], ["soft", "Soft / honeycombed"],
    ["open_near", "Open water nearby"], ["current", "Current / river mouth"]
  ];
  const ICE = { clear: "Clear ice", white: "White / snow ice", mixed: "Mixed ice", slush: "Slush" };
  const TRAVEL = { foot: "On foot", atv: "ATV / UTV", sled: "Snowmobile", vehicle: "Car / truck", none: "Didn't go out" };
  const DANGER = { open_water: "Open water", went_through: "Someone went through" };

  // ---------- helpers ----------
  const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const store = {
    get(k, d) { try { const v = localStorage.getItem(k); return v ? JSON.parse(v) : d; } catch { return d; } },
    set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch {} }
  };
  function dist(a, b) { // meters
    const R = 6371e3, r = Math.PI / 180, dLa = (b.lat - a.lat) * r, dLo = (b.lng - a.lng) * r;
    const x = Math.sin(dLa / 2) ** 2 + Math.cos(a.lat * r) * Math.cos(b.lat * r) * Math.sin(dLo / 2) ** 2;
    return 2 * R * Math.asin(Math.sqrt(x));
  }
  const miles = (m) => (m / 1609).toFixed(m < 1609 ? 2 : 1);
  function ago(t) {
    const m = Math.round((Date.now() - new Date(t)) / 60000);
    if (m < 1) return "just now";
    if (m < 60) return m + " min ago";
    const h = Math.round(m / 60);
    if (h < 48) return h + " hr ago";
    return Math.round(h / 24) + " days ago";
  }
  const stamp = (t) => new Date(t).toLocaleString("en-US", { timeZone: TZ, weekday: "short", month: "short", day: "numeric", hour: "numeric", minute: "2-digit" });
  const ageH = (r) => (Date.now() - new Date(r.created_at)) / H;
  // Season starts July 1. Never show anything from before the latest July 1, even if the yearly cleanup hasn't run.
  function seasonStart() { const n = new Date(), y = n.getMonth() >= 6 ? n.getFullYear() : n.getFullYear() - 1; return new Date(y, 6, 1); }
  const sinceTime = (h) => Math.max(Date.now() - h * H, seasonStart().getTime());
  function level(r) {
    if (r.danger && r.danger !== "none") return "danger";
    if (r.thickness_in == null) return "unk";
    if (r.thickness_in < 4) return "thin";
    if (r.thickness_in < 8) return "mid";
    if (r.thickness_in < 12) return "thick";
    return "xthick";
  }
  const COLOR = { danger: "var(--red)", thin: "var(--red)", mid: "var(--amber)", thick: "var(--blue)", xthick: "#5b2fb0", unk: "#6b7d8c" };
  const thkTxt = (r) => r.thickness_in == null ? "?" : (+r.thickness_in) + '"';
  function toast(msg) {
    const t = $("toast"); t.textContent = msg; t.classList.remove("hidden");
    clearTimeout(toast.t); toast.t = setTimeout(() => t.classList.add("hidden"), Math.max(3200, msg.length * 60));
  }

  // ---------- backend: Supabase REST, or local preview ----------
  const api = LIVE ? {
    h(extra) {
      // Legacy anon keys are JWTs and go in Authorization too; new sb_publishable_ keys go in apikey only.
      const k = CFG.SUPABASE_ANON_KEY, base = { apikey: k };
      if (k.startsWith("eyJ")) base.Authorization = "Bearer " + k;
      return Object.assign(base, extra);
    },
    async list(bay, sinceH) {
      const since = new Date(sinceTime(sinceH)).toISOString();
      const q = `bay=eq.${bay}&created_at=gte.${encodeURIComponent(since)}&order=created_at.desc&limit=500`;
      if (this.view !== false) {
        const r = await fetch(`${CFG.SUPABASE_URL}/rest/v1/reports_public?select=*&${q}`, { headers: this.h() });
        if (r.ok) { this.view = true; return r.json(); }
        this.view = false; // reputation update not installed yet: fall back to the plain table
      }
      const r = await fetch(`${CFG.SUPABASE_URL}/rest/v1/reports?select=${COLS}&${q}`, { headers: this.h() });
      if (!r.ok) throw new Error("Could not load reports (" + r.status + ")");
      return r.json();
    },
    async get(id) {
      const r = await fetch(`${CFG.SUPABASE_URL}/rest/v1/reports?select=id,bay,created_at&id=eq.${encodeURIComponent(id)}`, { headers: this.h() });
      return r.ok ? (await r.json())[0] : null;
    },
    async upload(blob) {
      const path = `${new Date().toISOString().slice(0, 10)}/${crypto.randomUUID()}.jpg`;
      const r = await fetch(`${CFG.SUPABASE_URL}/storage/v1/object/photos/${path}`, {
        method: "POST", headers: this.h({ "Content-Type": "image/jpeg" }), body: blob
      });
      if (!r.ok) throw new Error("Photo upload failed (" + r.status + ")");
      return path;
    },
    async add(rep) {
      const post = (body) => fetch(`${CFG.SUPABASE_URL}/rest/v1/reports?select=${COLS}`, {
        method: "POST", headers: this.h({ "Content-Type": "application/json", Prefer: "return=representation" }), body: JSON.stringify(body)
      });
      let r = await post(Object.assign({ reporter_id: DEVICE }, rep));
      if (!r.ok && r.status === 400) { const b = Object.assign({}, rep); delete b.onsite; r = await post(b); } // database update not run yet
      if (!r.ok) { let m = ""; try { m = (await r.json()).message || ""; } catch {} throw new Error(/hour|minute|Limit/.test(m) ? m : "Could not save report (" + r.status + ")"); }
      return (await r.json())[0];
    },
    async vote(id, kind) {
      const call = (body) => fetch(`${CFG.SUPABASE_URL}/rest/v1/rpc/vote_report`, {
        method: "POST", headers: this.h({ "Content-Type": "application/json" }), body: JSON.stringify(body)
      });
      let r = await call({ rid: id, kind, voter: DEVICE });
      if (!r.ok && (r.status === 404 || r.status === 400)) r = await call({ rid: id, kind });
      if (!r.ok) throw new Error("Vote failed");
      try { return await r.json(); } catch { return "ok"; }
    },
    photoUrl(p) { return `${CFG.SUPABASE_URL}/storage/v1/object/public/photos/${p}`; }
  } : {
    // Preview mode: this phone only, seeded with clearly-labelled samples.
    all() {
      let a = store.get("bdn_demo", null);
      if (!a) { a = seed(); store.set("bdn_demo", a); }
      return a;
    },
    async list(bay, sinceH) {
      return this.all().filter((r) => r.bay === bay && new Date(r.created_at) >= sinceTime(sinceH) && r.flags < 3)
        .sort((x, y) => new Date(y.created_at) - new Date(x.created_at));
    },
    async get(id) { return this.all().find((r) => r.id === id) || null; },
    async upload(blob) {
      return await new Promise((res) => { const fr = new FileReader(); fr.onload = () => res(fr.result); fr.readAsDataURL(blob); });
    },
    async add(rep) {
      const a = this.all();
      const r = Object.assign({ id: crypto.randomUUID ? crypto.randomUUID() : String(Math.random()), created_at: new Date().toISOString(), confirms: 0, flags: 0 }, rep);
      a.push(r);
      try { store.set("bdn_demo", a); } catch {}
      return r;
    },
    async vote(id, kind) {
      const a = this.all(); const r = a.find((x) => x.id === id);
      if (r) { r[kind === "flag" ? "flags" : "confirms"]++; store.set("bdn_demo", a); }
    },
    photoUrl(p) { return p; }
  };

  function seed() {
    const t = (h) => new Date(Date.now() - h * H).toISOString();
    const s = (o) => Object.assign({ id: "sample-" + Math.random().toString(36).slice(2), confirms: 0, flags: 0, photo_path: null, sample: true }, o);
    return [
      s({ bay: "little", created_at: t(1.5), lat: 45.836, lng: -87.003, access_point: "Gladstone Marina", thickness_in: 6.5, ice_type: "clear", conditions: ["snow"], travel: "foot", danger: "none", notes: "Sample report. Good clear ice off the harbor, drilled every 100 ft.", onsite: true, confirms: 3, rep_reports: 6, rep_confirms: 11, rep_flags: 1 }),
      s({ bay: "little", created_at: t(3), lat: 45.905, lng: -86.975, access_point: "Rapid River Mouth", thickness_in: null, ice_type: "slush", conditions: ["open_near", "current"], travel: "none", danger: "open_water", notes: "Sample report. Open water at the river mouth, stay well south.", onsite: false }),
      s({ bay: "little", created_at: t(9), lat: 45.78, lng: -87.025, access_point: "Kipling", thickness_in: 3.5, ice_type: "white", conditions: ["cracks", "water_on"], travel: "foot", danger: "none", notes: "Sample report. Thin and wet near shore.", onsite: true, flags: 2, rep_reports: 1, rep_confirms: 0, rep_flags: 1 }),
      s({ bay: "little", created_at: t(30), lat: 45.752, lng: -87.03, access_point: "Escanaba (Ludington Park)", thickness_in: 9, ice_type: "mixed", conditions: ["ridge"], travel: "atv", danger: "none", notes: "Sample report. Pressure ridge about a quarter mile out." }),
      s({ bay: "big", created_at: t(2), lat: 45.79, lng: -86.575, access_point: "Garden Bay", thickness_in: 7, ice_type: "clear", conditions: [], travel: "sled", danger: "none", notes: "Sample report. Solid in Garden Bay.", confirms: 2 }),
      s({ bay: "big", created_at: t(6), lat: 45.835, lng: -86.68, access_point: "Nahma", thickness_in: 2.5, ice_type: "clear", conditions: ["cracks", "current"], travel: "foot", danger: "went_through", notes: "Sample report. Leg went through near the Sturgeon River mouth. Stay off." }),
      s({ bay: "big", created_at: t(20), lat: 45.71, lng: -86.645, access_point: "Fayette State Park", thickness_in: 5, ice_type: "white", conditions: ["snow", "heave"], travel: "foot", danger: "none", notes: "Sample report." })
    ];
  }

  // ---------- state ----------
  let bay = location.hash === "#big" ? "big" : "little";
  let showOld = false;
  let reports = [];
  let map, layer, apLayer, meMarker, pickLatLng = null, photoBlob = null, lastFix = null, site = null;
  const voted = store.get("bdn_votes", {});
  const mine = store.get("bdn_mine", {});
  // Anonymous ID for this phone: never shown to anyone, used only to build a reporter track record and stop double-voting.
  const uuid = () => (crypto.randomUUID ? crypto.randomUUID() : "10000000-1000-4000-8000-100000000000".replace(/[018]/g, (c) => (c ^ (crypto.getRandomValues(new Uint8Array(1))[0] & (15 >> (c / 4)))).toString(16)));
  let DEVICE = store.get("bdn_device", null);
  if (!DEVICE) { DEVICE = uuid(); store.set("bdn_device", DEVICE); }
  const COLS = "id,created_at,bay,lat,lng,access_point,thickness_in,ice_type,conditions,travel,danger,notes,photo_path,confirms,flags";

  // ---------- gate ----------
  function gate() {
    let ok = false;
    try { ok = sessionStorage.getItem("bdn_ok") === "1"; } catch {}
    const a = $("agree1"), btn = $("enter");
    const upd = () => (btn.disabled = !a.checked);
    a.addEventListener("change", upd);
    btn.addEventListener("click", () => {
      if (!a.checked) return;
      try { sessionStorage.setItem("bdn_ok", "1"); } catch {}
      $("gate").classList.add("hidden");
      map && map.invalidateSize();
    });
    if (ok) $("gate").classList.add("hidden");
  }

  // ---------- map ----------
  function initMap() {
    map = L.map("map", { zoomControl: true, attributionControl: true, maxBoundsViscosity: 1, zoomSnap: 0.25 });
    // Free, no-key tile sources. If the main map style fails to load, fall back to OpenStreetMap.
    const topo = L.tileLayer("https://server.arcgisonline.com/ArcGIS/rest/services/World_Topo_Map/MapServer/tile/{z}/{y}/{x}", { maxZoom: 18, attribution: "Map © Esri" });
    const street = L.tileLayer("https://tile.openstreetmap.org/{z}/{x}/{y}.png", { maxZoom: 18, attribution: "© OpenStreetMap" });
    const sat = L.tileLayer("https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}", { maxZoom: 18, attribution: "Imagery © Esri" });
    let fails = 0;
    topo.on("tileerror", () => { if (++fails === 4 && map.hasLayer(topo)) { map.removeLayer(topo); street.addTo(map); } });
    topo.addTo(map);
    L.control.layers({ "Map": topo, "Street": street, "Satellite": sat }, null, { position: "topright" }).addTo(map);
    layer = L.layerGroup().addTo(map);
    apLayer = L.layerGroup().addTo(map);
    setView();
  }
  function setView() {
    const b = CFG.BAYS[bay];
    const bb = L.latLngBounds(b.bounds);
    map.setMaxBounds(null); map.setMinZoom(0);
    map.invalidateSize();
    map.fitBounds(bb, { padding: [6, 6], animate: false });
    map.setMinZoom(map.getZoom());
    map.setMaxBounds(bb.pad(0.08));
    apLayer.clearLayers();
    L.marker(b.label, { icon: L.divIcon({ className: "baylbl", html: esc(b.name), iconSize: [200, 24], iconAnchor: [100, 12] }), interactive: false, keyboard: false, zIndexOffset: -2000 }).addTo(apLayer);
    b.access.forEach((p) => {
      L.marker([p.lat, p.lng], { icon: L.divIcon({ className: "", html: '<div class="apw' + (p.lng > bb.getEast() - (bb.getEast() - bb.getWest()) * 0.25 ? ' l' : '') + '"><div class="ap"><svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="#fff" stroke-width="2.6" stroke-linecap="round"><circle cx="12" cy="5" r="2"/><path d="M12 7v14M5 13a7 7 0 0 0 14 0M8 10h8"/></svg></div><span>' + esc(p.name.replace(/ [(/].*/, "")) + '</span></div>', iconSize: [24, 24], iconAnchor: [12, 12] }), keyboard: false, zIndexOffset: -1000, title: p.name })
        .on("click", () => map.setView([p.lat, p.lng], Math.max(map.getZoom(), 13)))
        .addTo(apLayer);
    });
  }
  function popupHtml(r) {
    const d = r.danger && r.danger !== "none" ? `<div style="color:var(--red);font-weight:700">${esc(DANGER[r.danger] || "Danger")}</div>` : "";
    return `${d}<b>${esc(thkTxt(r))} ${esc(ICE[r.ice_type] || "")}</b><br>${esc(stamp(r.created_at))} (${esc(ago(r.created_at))})` +
      (r.notes ? `<br>${esc(r.notes.slice(0, 140))}` : "") +
      `<br><a href="#" data-goto="${esc(r.id)}">See full report</a>`;
  }
  function drawPins() {
    layer.clearLayers();
    reports.filter((r) => showOld || ageH(r) <= FRESH_H).reverse().forEach((r) => {
      const lv = level(r), a = ageH(r);
      const op = faded(r) ? 0.3 : a < 12 ? 1 : a < 24 ? 0.85 : a < 48 ? 0.55 : 0.35;
      const m = L.marker([r.lat, r.lng], {
        icon: L.divIcon({ className: "", html: `<div class="pin ${lv}"><span>${esc(lv === "danger" ? "!" : thkTxt(r))}</span></div>`, iconSize: [40, 40], iconAnchor: [4, 40], popupAnchor: [16, -38] }),
        opacity: op, zIndexOffset: lv === "danger" ? 1000 : 0
      }).bindPopup(popupHtml(r));
      m.addTo(layer);
    });
  }

  // ---------- render lists ----------
  function card(r) {
    const lv = level(r), a = ageH(r);
    const tags = (r.conditions || []).map((c) => {
      const l = (CONDS.find((x) => x[0] === c) || [, c])[1];
      return `<span class="tag${/open_near|current|cracks|soft|water_on/.test(c) ? " bad" : ""}">${esc(l)}</span>`;
    });
    if (r.danger && r.danger !== "none") tags.unshift(`<span class="tag bad">${esc(DANGER[r.danger])}</span>`);
    const v = voted[r.id] || mine[r.id];
    if (r.flags >= 1 && r.flags >= (r.confirms || 0)) tags.push(`<span class="tag bad">Disputed: ${+r.flags} flag${r.flags > 1 ? "s" : ""}</span>`);
    const cl = clash(r);
    if (cl) tags.push(`<span class="tag warn">Disputed: ${cl} nearby report${cl > 1 ? "s" : ""} disagree</span>`);
    if (needsPhotoR(r) && !r.photo_path) tags.push(`<span class="tag warn">No photo, unverified</span>`);
    if (r.onsite === true) tags.unshift(`<span class="tag good">📍 Posted on the ice</span>`);
    else if (r.onsite === false) tags.unshift(`<span class="tag">Posted remotely</span>`);
    const fd = faded(r);
    return `<article class="card rep ${lv === "danger" ? "danger" : ""} ${a > 24 ? "old" : ""} ${fd ? "faded" : ""}" id="r-${esc(r.id)}">
      ${fd ? `<div class="fadenote">Flagged by ${+r.flags} people and not confirmed yet, so it's faded. Confirm it if you saw the same thing.</div>` : ""}
      <div class="thk" style="background:${COLOR[lv]}">${esc(thkTxt(r))}<small>${r.thickness_in == null ? "not measured" : "thick"}</small></div>
      <h3>${esc(ICE[r.ice_type] || "Ice")}${r.access_point ? " near " + esc(r.access_point) : ""}</h3>
      <div class="when">${esc(stamp(r.created_at))} · ${esc(ago(r.created_at))} · ${esc(TRAVEL[r.travel] || "")}</div>
      ${repBadge(r)}
      <div class="tags">${tags.join("")}</div>
      ${r.notes ? `<p>${esc(r.notes)}</p>` : ""}
      ${r.photo_path ? `<img loading="lazy" src="${esc(api.photoUrl(r.photo_path))}" alt="Photo from this report" data-zoom>` : ""}
      <div class="acts">
        <button data-vote="confirm" data-id="${esc(r.id)}" ${v ? "disabled" : ""}>✓ Confirm (${+r.confirms || 0})</button>
        <button data-vote="flag" data-id="${esc(r.id)}" ${v ? "disabled" : ""}>Flag as wrong</button>
        <button data-show="${esc(r.id)}">Show on map</button>
        <button data-share="${esc(r.id)}">Share</button>
      </div>
    </article>`;
  }
  // A danger claim or very thin ice needs a photo to count fully.
  function needsPhotoR(r) { return (r.danger && r.danger !== "none") || (r.thickness_in != null && +r.thickness_in <= THIN_IN); }
  // Faded: 2+ flags and nobody has confirmed it yet. (3+ flags that outnumber confirms are hidden by the server.)
  function faded(r) { return !mine[r.id] && (+r.flags || 0) >= 2 && !(+r.confirms); }
  // Conflict check: how many recent reports within 1 km clearly disagree with this one. 0 means no conflict.
  function clash(r) {
    const t0 = new Date(r.created_at);
    const nb = reports.filter((x) => x.id !== r.id && !faded(x) && dist(x, r) <= CLASH_M && Math.abs(new Date(x.created_at) - t0) <= CLASH_H * H);
    const isDz = r.danger === "open_water";
    if (isDz) {
      if (nb.some((x) => x.danger && x.danger !== "none")) return 0;
      const thick = nb.filter((x) => x.thickness_in != null && +x.thickness_in >= 5);
      return thick.length >= 2 ? thick.length : 0;
    }
    if (r.thickness_in == null) return 0;
    const t = +r.thickness_in;
    const m = nb.filter((x) => x.thickness_in != null && !(x.danger && x.danger !== "none"));
    const off = m.filter((x) => Math.abs(+x.thickness_in - t) >= 3 && Math.max(+x.thickness_in, t) >= 2 * Math.min(+x.thickness_in, t));
    return off.length >= 2 && off.length > m.length - off.length ? off.length : 0;
  }
  // Reporter track record, built from how other people voted on this reporter's reports.
  function repBadge(r) {
    if (mine[r.id]) return `<div class="repb you">Your report</div>`;
    if (r.rep_reports == null || r.rep_reports < 1) return "";
    const n = +r.rep_reports, c = +r.rep_confirms || 0, f = +r.rep_flags || 0;
    const rec = `${n} report${n === 1 ? "" : "s"} · ${c} confirm${c === 1 ? "" : "s"} · ${f} flag${f === 1 ? "" : "s"}`;
    let cls = "new", label = "New reporter";
    if (f >= 3 && f > c) { cls = "bad"; label = "Often flagged"; }
    else if (n >= 3 && c >= 5 && f * 4 <= c) { cls = "good"; label = "★ Trusted reporter"; }
    else if (n >= 3) { cls = "reg"; label = "Regular reporter"; }
    return `<div class="repb ${cls}"><b>${label}</b> · ${esc(rec)}</div>`;
  }
  function shareText(r) {
    const d = r.danger && r.danger !== "none" ? DANGER[r.danger].toUpperCase() + ": " : "";
    const where = r.access_point ? " near " + r.access_point : "";
    const thk = r.thickness_in == null ? "" : ` ${+r.thickness_in}" ${(ICE[r.ice_type] || "ice").toLowerCase()}.`;
    return `${d}${CFG.BAYS[r.bay].name}${where}, ${stamp(r.created_at)}.${thk} User-submitted report, no ice is safe ice.`;
  }
  async function shareReport(id) {
    const r = reports.find((x) => x.id === id); if (!r) return;
    const url = location.origin + location.pathname + "?r=" + encodeURIComponent(id) + "#" + r.bay;
    const text = shareText(r);
    if (navigator.share) { try { await navigator.share({ title: "Bays De Noc Ice Report", text, url }); return; } catch (e) { if (e && e.name === "AbortError") return; } }
    try { await navigator.clipboard.writeText(text + " " + url); toast("Report and link copied. Paste it in your group."); }
    catch { toast(url); }
  }
  function render() {
    const vis = reports.filter((r) => showOld || ageH(r) <= FRESH_H);
    $("reports").innerHTML = vis.length ? vis.map(card).join("") :
      `<div class="empty">No reports for ${esc(CFG.BAYS[bay].name)} in the last ${showOld ? "7 days" : "48 hours"}. If you're out there, tap <b>+ Report ice</b>. No report does not mean the ice is safe.</div>`;

    // danger banner
    const dz = reports.filter((r) => r.danger && r.danger !== "none" && ageH(r) <= FRESH_H && !faded(r));
    $("danger").classList.toggle("hidden", !dz.length);
    $("dangerList").innerHTML = dz.map((r) => `<li><b>${esc(DANGER[r.danger])}</b>${r.access_point ? " near " + esc(r.access_point) : ""}, ${esc(ago(r.created_at))}. <button data-show="${esc(r.id)}">Show on map</button></li>`).join("");

    // access points
    const fresh = reports.filter((r) => ageH(r) <= FRESH_H && !faded(r));
    $("aps").innerHTML = CFG.BAYS[bay].access.map((p) => {
      const near = fresh.filter((r) => r.access_point === p.name || dist(p, r) <= NEAR_M);
      const dzr = near.find((r) => level(r) === "danger");
      const r = dzr || near[0];
      const lv = r ? level(r) : null;
      const badge = r ? `<div class="badge" style="background:${COLOR[lv]}">${esc(lv === "danger" ? "!" : thkTxt(r))}<small>${esc(ago(r.created_at).replace(" ago", ""))}</small></div>`
        : `<div class="badge" style="background:#9aabb9">–<small>none</small></div>`;
      const s = r ? (lv === "danger" ? esc(DANGER[r.danger]) + " reported" : esc(ICE[r.ice_type] || "") + ", " + near.length + " report" + (near.length > 1 ? "s" : "")) : "No recent reports";
      return `<button class="card apc" data-ap="${esc(p.id)}">${badge}<div><b>${esc(p.name)}</b><span class="s">${s}</span></div></button>`;
    }).join("");

    // quick stats
    const midnight = new Date(); midnight.setHours(0, 0, 0, 0);
    const day = reports.filter((r) => new Date(r.created_at) >= midnight);
    const h48 = reports.filter((r) => ageH(r) <= 48), d7 = reports.filter((r) => ageH(r) <= OLD_H);
    const meas = fresh.filter((r) => r.thickness_in != null).map((r) => +r.thickness_in);
    const stat = (n, l, cls) => `<div class="st ${cls || ""}"><b>${esc(n)}</b><span>${esc(l)}</span></div>`;
    $("stats").innerHTML =
      stat(day.length, "today") +
      stat(h48.length, "last 48 hr") +
      stat(d7.length, "last 7 days") +
      stat(meas.length ? Math.min(...meas) + '"' : "–", "thinnest, 48 hr", meas.length && Math.min(...meas) < 4 ? "bad" : "") +
      stat(fresh[0] ? ago(fresh[0].created_at) : "–", "latest report") +
      stat(dz.length, dz.length === 1 ? "danger report" : "danger reports", dz.length ? "bad" : "ok");

    drawPins();
    renderSpots();
    $("liveTxt").textContent = (LIVE ? "Live" : "Preview") + " · " + new Date().toLocaleTimeString("en-US", { timeZone: TZ, hour: "numeric", minute: "2-digit" });
  }

  // ---------- my spots ----------
  function renderSpots() {
    const spots = store.get("bdn_spots", []).filter((s) => s.bay === bay);
    const dz = reports.filter((r) => level(r) === "danger" && ageH(r) <= FRESH_H && !faded(r));
    $("spots").innerHTML = spots.length ? spots.map((s) => {
      const hit = dz.find((r) => dist(s, r) <= NEAR_M);
      return `<div class="card spot ${hit ? "alert" : ""}"><div><b>${esc(s.name)}</b><br><span class="note" style="margin:0">${hit ? `<b style="color:var(--red)">${esc(DANGER[hit.danger])} reported ${esc(miles(dist(s, hit)))} mi away, ${esc(ago(hit.created_at))}</b>` : "No danger reported nearby in 48 hr"}</span></div>
        <div class="row"><button data-spot="${esc(s.id)}">Map</button><button data-delspot="${esc(s.id)}" aria-label="Remove ${esc(s.name)}">Remove</button></div></div>`;
    }).join("") : `<div class="empty">No saved spots yet. Move the map to your favorite spot and tap the button above.</div>`;
  }
  function saveSpot() {
    const c = map.getCenter();
    const all = store.get("bdn_spots", []);
    const n = all.filter((s) => s.bay === bay).length + 1;
    all.push({ id: Date.now().toString(36), bay, lat: +c.lat.toFixed(5), lng: +c.lng.toFixed(5), name: "Spot " + n });
    store.set("bdn_spots", all);
    renderSpots();
    toast("Spot saved on this phone");
  }

  // ---------- load ----------
  async function load() {
    try {
      reports = await api.list(bay, OLD_H); // always load 7 days for the counts; the list and map show 48 hr unless "7 days" is on
      render();
    } catch (e) {
      $("liveTxt").textContent = "Offline";
      toast(e.message || "Could not load reports");
      render();
    }
  }

  // ---------- weather ----------
  const wxCache = {};
  async function weather() {
    const b = CFG.BAYS[bay];
    b.center = L.latLngBounds(b.bounds).getCenter(); b.center = [b.center.lat, b.center.lng];
    const el = $("wx");
    try {
      if (!wxCache[bay] || Date.now() - wxCache[bay].t > 20 * 60e3) {
        const u = `https://api.open-meteo.com/v1/forecast?latitude=${b.center[0]}&longitude=${b.center[1]}&current=temperature_2m,apparent_temperature,wind_speed_10m,wind_gusts_10m,wind_direction_10m&daily=sunrise,sunset,temperature_2m_max,temperature_2m_min&temperature_unit=fahrenheit&wind_speed_unit=mph&timezone=America%2FDetroit&forecast_days=1`;
        const r = await fetch(u);
        if (!r.ok) throw 0;
        wxCache[bay] = { t: Date.now(), d: await r.json() };
      }
      const d = wxCache[bay].d, c = d.current, dy = d.daily;
      const dir = ["N", "NE", "E", "SE", "S", "SW", "W", "NW"][Math.round(c.wind_direction_10m / 45) % 8];
      const tm = (s) => new Date(s).toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit" });
      el.innerHTML = `<span>Now <b>${Math.round(c.temperature_2m)}°F</b> (feels ${Math.round(c.apparent_temperature)}°)</span>` +
        `<span>Wind <b>${esc(dir)} ${Math.round(c.wind_speed_10m)} mph</b>, gusts ${Math.round(c.wind_gusts_10m)}</span>` +
        `<span>High ${Math.round(dy.temperature_2m_max[0])}° / Low ${Math.round(dy.temperature_2m_min[0])}°</span>` +
        `<span>Sunrise <b>${tm(dy.sunrise[0])}</b> · Sunset <b>${tm(dy.sunset[0])}</b></span>`;
    } catch { el.textContent = "Weather unavailable right now."; }
  }

  // ---------- tabs ----------
  function setBay(b, push) {
    bay = b;
    document.querySelectorAll(".tabs button").forEach((t) => t.setAttribute("aria-selected", t.dataset.bay === b));
    if (push !== false && location.hash !== "#" + b) history.replaceState(null, "", "#" + b);
    setView(); reports = []; render(); load(); weather();
  }

  // ---------- report flow ----------
  function startPick() {
    $("cross").classList.remove("hidden"); $("pickBar").classList.remove("hidden");
    $("addBtn").classList.add("hidden"); $("gpsBtn").classList.add("hidden");
    $("mapwrap").scrollIntoView({ block: "start" });
  }
  function endPick() {
    $("cross").classList.add("hidden"); $("pickBar").classList.add("hidden");
    $("addBtn").classList.remove("hidden"); $("gpsBtn").classList.remove("hidden");
  }
  function locate(cb) {
    if (!navigator.geolocation) return toast("GPS isn't available on this device or browser.");
    if (!window.isSecureContext) return toast("Location only works from the https:// link.");
    toast("Finding you…");
    navigator.geolocation.getCurrentPosition((p) => {
      const ll = L.latLng(p.coords.latitude, p.coords.longitude);
      lastFix = { lat: ll.lat, lng: ll.lng, acc: p.coords.accuracy, t: Date.now() };
      const inBay = (b) => L.latLngBounds(CFG.BAYS[b].bounds).pad(0.08).contains(ll);
      // Standing in the other bay? Switch tabs first, since each map is locked to its own bay.
      if (!inBay(bay)) { const other = bay === "little" ? "big" : "little"; if (inBay(other)) setBay(other); }
      if (meMarker) meMarker.remove();
      meMarker = L.marker(ll, { icon: L.divIcon({ className: "", html: '<div class="me"></div>', iconSize: [18, 18] }), zIndexOffset: 2000 }).addTo(map);
      if (inBay(bay)) {
        map.setView(ll, Math.max(map.getZoom(), 14));
        toast("You are here (blue dot)");
        cb && cb([ll.lat, ll.lng]);
      } else {
        const c = L.latLngBounds(CFG.BAYS[bay].bounds).getCenter();
        toast("You're about " + Math.round(dist({ lat: ll.lat, lng: ll.lng }, c) / 1609) + " miles from " + CFG.BAYS[bay].name + ". Your blue dot shows once you're near the bay.");
      }
    }, (err) => {
      if (err && err.code === 1) toast("Location is blocked. Allow it in your browser: tap the lock icon by the address, then Permissions > Location.");
      else if (err && err.code === 3) toast("GPS took too long. Step outside or try again.");
      else toast("Couldn't get your location. Move the map by hand.");
    }, { enableHighAccuracy: true, timeout: 15000, maximumAge: 30000 });
  }
  function openForm() {
    const c = map.getCenter();
    pickLatLng = { lat: +c.lat.toFixed(5), lng: +c.lng.toFixed(5) };
    endPick();
    const aps = CFG.BAYS[bay].access.map((p) => ({ p, d: dist(p, pickLatLng) })).sort((a, b) => a.d - b.d);
    $("apSel").innerHTML = `<option value="">None / out in the bay</option>` + aps.map(({ p, d }) => `<option value="${esc(p.name)}">${esc(p.name)} (${miles(d)} mi)</option>`).join("");
    if (aps[0] && aps[0].d < 4000) $("apSel").value = aps[0].p.name;
    $("locTxt").textContent = `${CFG.BAYS[bay].name}: ${pickLatLng.lat.toFixed(4)}, ${pickLatLng.lng.toFixed(4)}`;
    $("formTitle").textContent = "Report ice: " + CFG.BAYS[bay].name;
    $("formErr").textContent = "";
    checkSite(); updPhoto();
    $("sheet").classList.remove("hidden");
    document.body.style.overflow = "hidden";
  }
  // On-site check: compare the phone's GPS with the pin. Reports within half a mile are marked "Posted on the ice".
  function siteFrom(fx) {
    const d = dist(fx, pickLatLng);
    site = { onsite: d <= ONSITE_M && fx.acc <= 500, d };
    $("siteTxt").className = "site " + (site.onsite ? "on" : "off");
    $("siteTxt").textContent = site.onsite ? "📍 You're at the pin. This report will show as Posted on the ice."
      : "You're " + (d < 1609 ? Math.round(d * 3.281) + " ft" : miles(d) + " mi") + " from the pin. This report will show as Posted remotely.";
  }
  function checkSite() {
    site = null;
    const el = $("siteTxt"); el.className = "site"; 
    if (lastFix && Date.now() - lastFix.t < 3 * 60e3) return siteFrom(lastFix);
    if (!navigator.geolocation || !window.isSecureContext) { el.textContent = "No GPS. This report will show as Posted remotely."; return; }
    el.textContent = "Checking your GPS to mark this report as on the ice…";
    navigator.geolocation.getCurrentPosition((p) => {
      lastFix = { lat: p.coords.latitude, lng: p.coords.longitude, acc: p.coords.accuracy, t: Date.now() };
      if (pickLatLng) siteFrom(lastFix);
    }, () => { el.className = "site off"; el.textContent = "Location is off, so this report will show as Posted remotely. Allow location to mark it as on the ice."; },
    { enableHighAccuracy: true, timeout: 15000, maximumAge: 60000 });
  }
  // Photo rules: danger or 2" or less needs a photo taken with the camera right now.
  function photoNeeded() {
    const f = $("form"), t = parseFloat($("thk").value);
    return f.danger.value !== "none" || (!$("noMeasure").checked && t <= THIN_IN);
  }
  function updPhoto() {
    const need = photoNeeded();
    $("photoLbl").textContent = need ? "Photo (required for danger or 2\" or less)" : "Photo (optional)";
    $("photoNeed").classList.toggle("hidden", !need);
    $("galBtn").classList.toggle("hidden", need);
    $("noPhotoRow").classList.toggle("hidden", !need);
    return need;
  }
  function openCamera() { $("photo").setAttribute("capture", "environment"); $("photo").click(); }
  function postsLastHour() { return store.get("bdn_posts", []).filter((t) => Date.now() - t < H); }
  function closeForm() { $("sheet").classList.add("hidden"); document.body.style.overflow = ""; }
  function resetForm() {
    $("form").reset(); $("thk").value = "4"; $("thk").disabled = false;
    photoBlob = null; $("photoPrev").classList.add("hidden"); $("photoPrev").removeAttribute("src"); $("camBtn").textContent = "📷 Take photo";
  }
  async function shrink(file) {
    const img = await new Promise((res, rej) => { const i = new Image(); i.onload = () => res(i); i.onerror = rej; i.src = URL.createObjectURL(file); });
    const s = Math.min(1, 1280 / Math.max(img.width, img.height));
    const cv = document.createElement("canvas"); cv.width = Math.round(img.width * s); cv.height = Math.round(img.height * s);
    cv.getContext("2d").drawImage(img, 0, 0, cv.width, cv.height);
    URL.revokeObjectURL(img.src);
    return await new Promise((res) => cv.toBlob(res, "image/jpeg", 0.8));
  }
  async function submit(e) {
    e.preventDefault();
    const f = $("form"), err = $("formErr"), btn = $("submitBtn");
    const no = $("noMeasure").checked;
    const t = parseFloat($("thk").value);
    if (!no && !(t >= 0 && t <= 60)) { err.textContent = "Enter a thickness between 0 and 60 inches, or tick \"I didn't measure it\"."; return; }
    const recent = postsLastHour();
    if (recent.length >= PER_HOUR) { err.textContent = "Limit reached: " + PER_HOUR + " reports per hour from one phone. Try again in about " + Math.max(1, Math.ceil((Math.min(...recent) + H - Date.now()) / 60e3)) + " min."; return; }
    if (updPhoto() && !photoBlob && !$("noPhoto").checked) { err.textContent = "Danger and 2\" or thinner reports need a photo. Opening your camera…"; openCamera(); return; }
    const rep = {
      bay, lat: pickLatLng.lat, lng: pickLatLng.lng,
      access_point: $("apSel").value || null,
      thickness_in: no ? null : Math.round(t * 2) / 2,
      ice_type: f.ice.value, travel: f.travel.value, danger: f.danger.value,
      conditions: [...document.querySelectorAll("#condChips input:checked")].map((i) => i.value),
      notes: $("notes").value.trim().slice(0, 500) || null, photo_path: null,
      onsite: site ? site.onsite : false
    };
    btn.disabled = true; btn.textContent = "Sending…"; err.textContent = "";
    try {
      if (photoBlob) rep.photo_path = await api.upload(photoBlob);
      const saved = await api.add(rep);
      if (saved && saved.id) { mine[saved.id] = 1; store.set("bdn_mine", mine); }
      store.set("bdn_posts", postsLastHour().concat(Date.now()));
      closeForm(); resetForm();
      toast("Thanks! Report posted " + stamp(saved.created_at));
      await load();
      map.setView([saved.lat, saved.lng], Math.max(map.getZoom(), 13));
    } catch (x) {
      err.textContent = (x && x.message) || "Something went wrong. Try again.";
    } finally { btn.disabled = false; btn.textContent = "Submit report"; }
  }

  function showReport(id) {
    const r = reports.find((x) => x.id === id);
    if (!r) return;
    $("mapwrap").scrollIntoView({ behavior: "smooth", block: "start" });
    map.setView([r.lat, r.lng], Math.max(map.getZoom(), 13));
    layer.eachLayer((m) => { const ll = m.getLatLng(); if (ll.lat === r.lat && ll.lng === r.lng) m.openPopup(); });
  }

  // ---------- wire up ----------
  function init() {
    gate();
    document.querySelectorAll(".ver").forEach((e) => (e.textContent = "v" + VERSION + " · " + VERSION_DATE));
    if (!LIVE) $("demoNote").classList.remove("hidden");
    $("condChips").innerHTML = CONDS.map(([v, l]) => `<label><input type="checkbox" value="${v}"><span>${l}</span></label>`).join("");
    $("gd").innerHTML = [
      ["Under 4\"", 12, "var(--red)", "Stay off"],
      ["4\"", 20, "var(--amber)", "On foot, ice fishing"],
      ["5\" to 7\"", 35, "var(--amber)", "Snowmobile or small ATV"],
      ["7\" to 8\"", 40, "var(--amber)", "Side-by-side ATV"],
      ["9\" to 10\"", 50, "var(--blue)", "Small car or SUV"],
      ["11\" to 12\"", 60, "var(--blue)", "Medium SUV or small truck"],
      ["13\"", 66, "#5b2fb0", "Medium truck"],
      ["16\" to 17\"", 85, "#5b2fb0", "Heavy-duty truck"],
      ["20\" or more", 100, "#5b2fb0", "Heavy truck + wheelhouse"]
    ].map(([a, w, c, t]) => `<div class="g"><b>${a}</b><div class="bar" style="width:${w}%;min-width:fit-content;background:${c}">${t}</div></div>`).join("");

    if (typeof L === "undefined") { $("map").innerHTML = '<div class="empty" style="margin:20px">The map could not load. Check your signal and refresh.</div>'; }
    else initMap();

    document.querySelectorAll(".tabs button").forEach((t) => t.addEventListener("click", () => setBay(t.dataset.bay)));
    addEventListener("hashchange", () => { const b = location.hash === "#big" ? "big" : "little"; if (b !== bay) setBay(b, false); });
    $("addBtn").addEventListener("click", startPick);
    $("pickCancel").addEventListener("click", endPick);
    $("pickGps").addEventListener("click", () => locate());
    $("pickGo").addEventListener("click", openForm);
    $("gpsBtn").addEventListener("click", () => locate());
    $("moveBtn").addEventListener("click", () => { closeForm(); startPick(); });
    $("cancelBtn").addEventListener("click", closeForm);
    $("sheet").addEventListener("click", (e) => { if (e.target.id === "sheet") closeForm(); });
    $("form").addEventListener("submit", submit);
    $("minus").addEventListener("click", () => { const v = Math.max(0, (parseFloat($("thk").value) || 0) - 0.5); $("thk").value = v; });
    $("plus").addEventListener("click", () => { const v = Math.min(60, (parseFloat($("thk").value) || 0) + 0.5); $("thk").value = v; });
    $("noMeasure").addEventListener("change", (e) => { $("thk").disabled = e.target.checked; updPhoto(); });
    $("thk").addEventListener("input", updPhoto);
    ["minus", "plus"].forEach((id) => $(id).addEventListener("click", updPhoto));
    // Picking a danger opens the camera right away.
    document.querySelectorAll('#dangerChips input').forEach((i) => i.addEventListener("change", () => { if (updPhoto() && !photoBlob && i.value !== "none") openCamera(); }));
    $("camBtn").addEventListener("click", openCamera);
    $("galBtn").addEventListener("click", () => { $("photo").removeAttribute("capture"); $("photo").click(); });
    $("photo").addEventListener("change", async (e) => {
      const f = e.target.files[0]; if (!f) return;
      photoBlob = null; $("photoPrev").classList.add("hidden");
      try { photoBlob = await shrink(f); $("photoPrev").src = URL.createObjectURL(photoBlob); $("photoPrev").classList.remove("hidden"); $("camBtn").textContent = "📷 Retake photo"; $("formErr").textContent = ""; }
      catch { $("formErr").textContent = "That photo couldn't be read. Try another."; }
    });
    $("oldBtn").addEventListener("click", (e) => { showOld = !showOld; e.currentTarget.setAttribute("aria-pressed", showOld); load(); });
    $("refreshBtn").addEventListener("click", () => { load(); weather(); });
    $("saveSpotBtn").addEventListener("click", saveSpot);
    $("lightbox").addEventListener("click", () => $("lightbox").classList.add("hidden"));
    addEventListener("keydown", (e) => { if (e.key === "Escape") { closeForm(); endPick(); $("help").classList.add("hidden"); $("lightbox").classList.add("hidden"); } });

    document.addEventListener("click", async (e) => {
      const t = e.target.closest("[data-vote],[data-share],[data-show],[data-ap],[data-spot],[data-delspot],[data-goto],[data-zoom]");
      if (!t) return;
      if (t.dataset.goto) { e.preventDefault(); const el = document.getElementById("r-" + t.dataset.goto); if (!showOld && !el) return; map.closePopup(); el && el.scrollIntoView({ behavior: "smooth", block: "center" }); return; }
      if (t.dataset.zoom !== undefined) { $("lightbox").querySelector("img").src = t.src; $("lightbox").classList.remove("hidden"); return; }
      if (t.dataset.share) return shareReport(t.dataset.share);
      if (t.dataset.show) return showReport(t.dataset.show);
      if (t.dataset.ap) { const p = CFG.BAYS[bay].access.find((x) => x.id === t.dataset.ap); $("mapwrap").scrollIntoView({ behavior: "smooth" }); map.setView([p.lat, p.lng], 13); return; }
      if (t.dataset.spot) { const s = store.get("bdn_spots", []).find((x) => x.id === t.dataset.spot); if (s) { $("mapwrap").scrollIntoView({ behavior: "smooth" }); map.setView([s.lat, s.lng], 14); } return; }
      if (t.dataset.delspot) { store.set("bdn_spots", store.get("bdn_spots", []).filter((x) => x.id !== t.dataset.delspot)); renderSpots(); return; }
      if (t.dataset.vote) {
        const id = t.dataset.id;
        if (voted[id]) return;
        t.disabled = true;
        try {
          const res = await api.vote(id, t.dataset.vote);
          voted[id] = t.dataset.vote; store.set("bdn_votes", voted);
          if (res === "own") toast("You can't confirm or flag your own report.");
          else if (res === "dup") toast("You already voted on this report.");
          else toast(t.dataset.vote === "flag" ? "Flagged. A report with 2 flags fades until someone confirms it, and 3+ flags that outnumber confirmations hide it." : "Thanks for confirming");
          load();
        }
        catch { t.disabled = false; toast("Couldn't send that. Try again."); }
      }
    });

    // ---------- help ----------
    const openHelp = () => { $("help").classList.remove("hidden"); $("help").querySelector(".in").scrollTop = 0; };
    const closeHelp = () => { $("help").classList.add("hidden"); store.set("bdn_seen_help", 1); };
    $("helpBtn").addEventListener("click", openHelp);
    $("helpClose").addEventListener("click", closeHelp);
    $("help").addEventListener("click", (e) => { if (e.target.id === "help") closeHelp(); });
    // First visit: show the guide right after the disclaimer.
    $("enter").addEventListener("click", () => { if (!store.get("bdn_seen_help", 0)) setTimeout(openHelp, 300); });

    // ---------- share button ----------
    const SHARE_URL = "https://jvcaerialimagery-boop.github.io/bays-de-noc-ice-report/?s=3"; // new query string makes Facebook and Messenger fetch the new preview picture
    $("shareBtn").addEventListener("click", async () => {
      const data = { title: "Bays De Noc Ice Report", text: "Live community ice reports for Little and Big Bay De Noc. Check conditions or post what you find. No ice is safe ice.", url: SHARE_URL };
      if (navigator.share) { try { await navigator.share(data); return; } catch (e) { if (e && e.name === "AbortError") return; } }
      try { await navigator.clipboard.writeText(SHARE_URL); toast("Link copied. Paste it in a text or post."); }
      catch { toast("Share this link: " + SHARE_URL); }
    });

    // ---------- install button ----------
    const standalone = matchMedia("(display-mode: standalone)").matches || navigator.standalone === true;
    const ios = /iphone|ipad|ipod/i.test(navigator.userAgent) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
    let promptEvt = null;
    if (!standalone) $("installBtn").classList.remove("hidden");
    addEventListener("beforeinstallprompt", (e) => { e.preventDefault(); promptEvt = e; $("installBtn").classList.remove("hidden"); });
    addEventListener("appinstalled", () => { $("installBtn").classList.add("hidden"); toast("Installed! Look for Ice Report on your home screen."); });
    $("installBtn").addEventListener("click", async () => {
      if (promptEvt) {
        promptEvt.prompt();
        try { await promptEvt.userChoice; } catch {}
        promptEvt = null;
        return;
      }
      const ua = navigator.userAgent, android = /android/i.test(ua);
      const samsung = /SamsungBrowser/i.test(ua), firefox = /Firefox|FxiOS/i.test(ua);
      const inApp = /FBAN|FBAV|FB_IAB|FBIOS|Messenger|Instagram|Line\/|; wv\)/i.test(ua);
      $("howtoInApp").classList.toggle("hidden", !inApp);
      if (inApp) { ["howtoIos", "howtoChrome", "howtoSamsung", "howtoFirefox", "howtoTip"].forEach((id) => $(id).classList.add("hidden")); $("howto").classList.remove("hidden"); return; }
      $("howtoIos").classList.toggle("hidden", android);
      $("howtoChrome").classList.toggle("hidden", ios || samsung || firefox);
      $("howtoSamsung").classList.toggle("hidden", ios || (android && !samsung));
      $("howtoFirefox").classList.toggle("hidden", ios || (android && !firefox));
      $("howtoTip").classList.toggle("hidden", !android);
      $("howto").classList.remove("hidden");
    });
    $("howtoClose").addEventListener("click", () => $("howto").classList.add("hidden"));
    $("howto").addEventListener("click", (e) => { if (e.target.id === "howto") $("howto").classList.add("hidden"); });
    if ("serviceWorker" in navigator && location.protocol === "https:") navigator.serviceWorker.register("sw.js").catch(() => {});

    setBay(bay, false);
    // Opened from a shared report link (?r=<id>): jump to that report.
    const rid = new URLSearchParams(location.search).get("r");
    if (rid) (async () => {
      try {
        const r = await api.get(rid);
        if (!r) return toast("That report is no longer available. Ice reports expire after 48 hours.");
        if (r.bay !== bay) setBay(r.bay);
        if (ageH(r) > FRESH_H && !showOld) { showOld = true; $("oldBtn").setAttribute("aria-pressed", true); }
        await load();
        const go = () => { if ($("gate").classList.contains("hidden")) { showReport(rid); const el = document.getElementById("r-" + rid); el && el.classList.add("hl"); } else setTimeout(go, 500); };
        go();
      } catch {}
    })();
    setInterval(() => { if (!document.hidden) load(); }, 90e3);
    document.addEventListener("visibilitychange", () => { if (!document.hidden) { load(); weather(); } });
  }
  init();
})();
