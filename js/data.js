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

  if (!REAL) { document.addEventListener('DOMContentLoaded', () => { document.getElementById('app').innerHTML = '<p style="padding:30px">إعدادات الاتصال ناقصة في config.js</p>'; }); }
  window.DB = real;
})();
