// Single data layer. Real Supabase (PostgREST + GoTrue) when config is set, otherwise a local demo store.
(function () {
  const C = window.ADMIN_CONFIG || {};
  const REAL = !!(C.SUPABASE_URL && C.SUPABASE_ANON_KEY);
  const LS = "toolbox_admin_mock_v2";
  const TS = "toolbox_admin_session_v1";

  /* ---------- real client ---------- */
  let session = null;
  try { session = JSON.parse(localStorage.getItem(TS) || "null"); } catch (e) {}
  const hdr = (extra) => Object.assign({
    apikey: C.SUPABASE_ANON_KEY,
    Authorization: "Bearer " + ((session && session.access_token) || C.SUPABASE_ANON_KEY),
    "Content-Type": "application/json"
  }, extra || {});
  async function rest(path, opt) {
    const r = await fetch(C.SUPABASE_URL + "/rest/v1/" + path, opt);
    const t = await r.text();
    if (!r.ok) { let m = t; try { m = JSON.parse(t).message || t; } catch (e) {} throw new Error(m); }
    return t ? JSON.parse(t) : null;
  }
  async function refresh() {
    if (!session || !session.refresh_token) return;
    if (session.expires_at && session.expires_at * 1000 - Date.now() > 60000) return;
    const r = await fetch(C.SUPABASE_URL + "/auth/v1/token?grant_type=refresh_token", { method: "POST", headers: { apikey: C.SUPABASE_ANON_KEY, "Content-Type": "application/json" }, body: JSON.stringify({ refresh_token: session.refresh_token }) });
    if (r.ok) { session = await r.json(); localStorage.setItem(TS, JSON.stringify(session)); } else { session = null; localStorage.removeItem(TS); }
  }
  const qs = (f) => Object.entries(f || {}).map(([k, v]) => k + "=eq." + encodeURIComponent(v)).join("&");

  const real = {
    mode: "supabase",
    async login(email, password) {
      const r = await fetch(C.SUPABASE_URL + "/auth/v1/token?grant_type=password", { method: "POST", headers: { apikey: C.SUPABASE_ANON_KEY, "Content-Type": "application/json" }, body: JSON.stringify({ email, password }) });
      const j = await r.json();
      if (!r.ok) throw new Error(j.error_description || j.msg || "بيانات الدخول غير صحيحة");
      session = j; localStorage.setItem(TS, JSON.stringify(j));
      const ok = await rest("rpc/is_admin", { method: "POST", headers: hdr(), body: "{}" }).catch(() => false);
      if (ok !== true) { session = null; localStorage.removeItem(TS); throw new Error("هذا الحساب ليس مديرًا"); }
      return { email: j.user.email };
    },
    async me() {
      if (!session) return null; await refresh(); if (!session) return null;
      return { email: session.user.email };
    },
    logout() { session = null; localStorage.removeItem(TS); },
    async select(t, o) {
      o = o || {}; await refresh();
      let p = t + "?select=*" + (o.filter ? "&" + qs(o.filter) : "");
      if (o.order) p += "&order=" + o.order;
      p += "&limit=" + (o.limit || 5000);
      return rest(p, { headers: hdr() });
    },
    async insert(t, row) { await refresh(); const r = await rest(t, { method: "POST", headers: hdr({ Prefer: "return=representation" }), body: JSON.stringify(row) }); return r[0]; },
    async upsert(t, row, key) { await refresh(); const r = await rest(t + "?on_conflict=" + (key || ""), { method: "POST", headers: hdr({ Prefer: "resolution=merge-duplicates,return=representation" }), body: JSON.stringify(row) }); return r[0]; },
    async update(t, filter, patch) { await refresh(); return rest(t + "?" + qs(filter), { method: "PATCH", headers: hdr({ Prefer: "return=representation" }), body: JSON.stringify(patch) }); },
    async remove(t, filter) { await refresh(); return rest(t + "?" + qs(filter), { method: "DELETE", headers: hdr() }); },
    async rpc(fn, args) { await refresh(); return rest("rpc/" + fn, { method: "POST", headers: hdr(), body: JSON.stringify(args || {}) }); }
  };

  /* ---------- mock store ---------- */
  function rnd(seed) { let s = seed; return () => (s = (s * 1664525 + 1013904223) % 4294967296) / 4294967296; }
  function seed() {
    const R = rnd(7), pick = (a) => a[Math.floor(R() * a.length)], now = Date.now(), D = 864e5;
    const tools = [
      ["pdf_merge", "دمج PDF", "📑"], ["pdf_split", "تقسيم PDF", "✂️"], ["img2pdf", "صور إلى PDF", "🖼️"], ["img_compress", "ضغط الصور", "🗜️"],
      ["img_resize", "تغيير مقاس الصور", "📐"], ["qr_gen", "إنشاء QR", "🔳"], ["qr_scan", "مسح QR", "📷"], ["units", "تحويل الوحدات", "⚖️"],
      ["wordcount", "عدّاد الكلمات", "🔤"], ["password", "مولّد كلمات السر", "🔐"], ["age", "حاسبة العمر والتواريخ", "🎂"], ["json_fmt", "منسّق JSON", "🧾"],
      ["base64", "ترميز Base64", "🔣"], ["color", "منتقي الألوان", "🎨"], ["case_conv", "تحويل حالة الحروف", "Aa"], ["hash", "تجزئة النصوص", "#️⃣"],
      ["timer", "مؤقت وعدّاد", "⏱️"], ["percent", "حاسبة النسب", "％"], ["loan", "حاسبة الأقساط", "🏦"], ["notes", "ملاحظات سريعة", "📝"]
    ].map((t, i) => ({ tool_key: t[0], name_ar: t[1], icon: t[2], enabled: true, sort: i + 1, min_version: "1.0.0" }));
    const names = ["أحمد", "محمد", "محمود", "مصطفى", "يوسف", "عمر", "علي", "سارة", "منى", "نور", "هبة", "ياسمين", "كريم", "حسن", "ليلى", "رنا", "طارق", "إسلام", "آية", "هدى"];
    const fam = ["السيد", "حسن", "إبراهيم", "عبدالله", "فتحي", "جمال", "سالم", "منصور", "رمضان", "خليل"];
    const users = [], devices = [], usage = [], settings = [];
    const hex = () => Math.floor(R() * 16 ** 8).toString(16).padStart(8, "0");
    const uid = () => `${hex()}-${hex().slice(0, 4)}-4${hex().slice(0, 3)}-a${hex().slice(0, 3)}-${hex()}${hex().slice(0, 4)}`;
    for (let i = 0; i < 34; i++) {
      const n = pick(names) + " " + pick(fam), created = now - R() * 60 * D;
      users.push({ id: uid(), email: `user${i + 1}@example.com`, phone: R() > .5 ? "+2010" + Math.floor(R() * 1e8).toString().padStart(8, "0") : "", name: n, status: i === 5 || i === 21 ? "blocked" : "active", created_at: new Date(created).toISOString(), last_seen_at: new Date(now - R() * 9 * D).toISOString(), notes: "" });
    }
    const vers = ["1.0.0", "1.0.0", "1.0.0", "1.1.0"], plats = ["android", "android", "android", "web", "ios"];
    for (let i = 0; i < 58; i++) {
      const u = i < 34 ? users[i] : (i < 46 ? pick(users) : null);
      const first = now - R() * 55 * D;
      devices.push({ device_id: "dev-" + hex() + hex().slice(0, 4), user_id: u ? u.id : null, platform: pick(plats), app_version: pick(vers), locale: "ar-EG", status: i === 9 ? "blocked" : "active", first_seen_at: new Date(first).toISOString(), last_seen_at: new Date(now - (i % 6 === 0 ? R() * 12 * 60e3 : R() * 6 * D * (i % 4 === 0 ? 3 : 1))).toISOString() });
    }
    devices.forEach((d) => {
      const n = Math.floor(R() * 40) + 3;
      for (let k = 0; k < n; k++) {
        const w = R() ** 2; usage.push({ id: usage.length + 1, device_id: d.device_id, user_id: d.user_id, tool_key: tools[Math.floor(w * tools.length)].tool_key, used_at: new Date(now - R() ** 1.6 * 30 * D).toISOString() });
      }
      settings.push({ device_id: d.device_id, user_id: d.user_id, settings: { theme: pick(["light", "dark", "auto"]), paper: "A4", quality: 80 }, updated_at: d.last_seen_at });
    });
    return {
      app_users: users, app_devices: devices, toolbox_settings: settings, toolbox_usage: usage, app_tools: tools,
      app_notices: [{ id: uid(), title: "أهلاً بك في صندوق أدوات", body: "جرّب الأدوات الجديدة وشاركنا رأيك.", active: true, user_id: null, created_at: new Date(now - 3 * D).toISOString() }],
      app_releases: [{ version: "1.0.0", notes: "الإصدار الأول: 11 أداة تعمل بدون إنترنت.", url: "https://github.com/sa-forever-dist/toolbox/releases/download/v1.0.0/toolbox-1.0.0.apk", published_at: new Date(now - 1 * D).toISOString() }],
      admin_audit: [],
      app_config: [
        { key: "maintenance", value: { on: false, message: "التطبيق تحت الصيانة حاليًا، نعود قريبًا." } },
        { key: "update_policy", value: { min_version: "1.0.0", force: false, message: "يوجد تحديث جديد، يرجى التحديث للمتابعة." } },
        { key: "branding", value: { app_name: "صندوق أدوات", tagline: "كل أدواتك في مكان واحد", primary: "#0f766e", accent: "#f59e0b", radius: 16, default_theme: "auto", welcome: "أهلاً بك" } },
        { key: "defaults", value: { paper: "A4", quality: 80, max_image_px: 2048, signup_required: false, sync_enabled: true, language: "ar" } },
        { key: "flags", value: { allow_signup: true, show_notices: true, collect_usage: true, show_ads: false } }
      ],
      app_tool_overrides: []
    };
  }
  function load() { try { const s = JSON.parse(localStorage.getItem(LS)); if (s) return s; } catch (e) {} const s = seed(); localStorage.setItem(LS, JSON.stringify(s)); return s; }
  let M = load();
  const save = () => localStorage.setItem(LS, JSON.stringify(M));
  const PK = { app_users: "id", app_devices: "device_id", toolbox_settings: "device_id", app_tools: "tool_key", app_notices: "id", app_releases: "version", app_config: "key", app_tool_overrides: "id", toolbox_usage: "id", admin_audit: "id" };
  const match = (r, f) => Object.entries(f || {}).every(([k, v]) => String(r[k]) === String(v));
  const mock = {
    mode: "demo",
    async login(email, password) {
      if (email === "admin@demo.local" && password === "admin123") { localStorage.setItem(TS, JSON.stringify({ email })); return { email }; }
      throw new Error("وضع التجربة: admin@demo.local / admin123");
    },
    async me() { try { return JSON.parse(localStorage.getItem(TS)); } catch (e) { return null; } },
    logout() { localStorage.removeItem(TS); },
    async select(t, o) {
      o = o || {}; let r = (M[t] || []).filter((x) => match(x, o.filter));
      if (o.order) { const [c, d] = o.order.split("."); r = r.slice().sort((a, b) => (a[c] > b[c] ? 1 : a[c] < b[c] ? -1 : 0) * (d === "desc" ? -1 : 1)); }
      return r.slice(0, o.limit || 5000).map((x) => JSON.parse(JSON.stringify(x)));
    },
    async insert(t, row) { row = Object.assign({}, row); const pk = PK[t]; if ((pk === "id" && !row.id)) row.id = t === "app_notices" || t === "app_users" ? crypto.randomUUID() : (Math.max(0, ...M[t].map((x) => +x.id || 0)) + 1); M[t].push(row); save(); return row; },
    async upsert(t, row) { const pk = PK[t]; const i = M[t].findIndex((x) => x[pk] === row[pk]); if (i >= 0) M[t][i] = Object.assign(M[t][i], row); else { if (pk === "id" && !row.id) row.id = crypto.randomUUID(); M[t].push(row); } save(); return row; },
    async update(t, f, p) { const r = M[t].filter((x) => match(x, f)); r.forEach((x) => Object.assign(x, p)); save(); return r; },
    async remove(t, f) { M[t] = M[t].filter((x) => !match(x, f)); save(); },
    async rpc(fn, a) {
      if (fn === "admin_delete_user") { M.app_users = M.app_users.filter((u) => u.id !== a.uid); M.app_devices.forEach((d) => { if (d.user_id === a.uid) d.user_id = null; }); save(); }
    },
    resetDemo() { M = seed(); save(); }
  };
  window.DB = REAL ? real : mock;
})();
