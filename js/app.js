(function () {
  "use strict";
  const $ = (s, r) => (r || document).querySelector(s);
  const esc = (s) => String(s == null ? "" : s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const nf = (n) => new Intl.NumberFormat("ar-EG").format(n);
  const NOW = () => Date.now();
  const rel = (iso) => {
    if (!iso) return "—"; const s = (NOW() - new Date(iso)) / 1000;
    if (s < 60) return "الآن"; if (s < 3600) return "منذ " + nf(Math.floor(s / 60)) + " د";
    if (s < 86400) return "منذ " + nf(Math.floor(s / 3600)) + " س"; return "منذ " + nf(Math.floor(s / 86400)) + " يوم";
  };
  const dt = (iso) => iso ? new Date(iso).toLocaleString("ar-EG", { dateStyle: "medium", timeStyle: "short" }) : "—";
  const online = (iso) => iso && NOW() - new Date(iso) < 15 * 60e3;
  const short = (s) => (s || "").slice(0, 8);
  const vcmp = (a, b) => { const x = String(a).split(".").map(Number), y = String(b).split(".").map(Number); for (let i = 0; i < 3; i++) { if ((x[i] || 0) !== (y[i] || 0)) return (x[i] || 0) - (y[i] || 0); } return 0; };

  let admin = null, page = "dash", S = {}, filters = {}, liveTimer = null;
  const PAGES = [
    ["dash", "📊", "لوحة المتابعة"], ["users", "👥", "المستخدمون"], ["devices", "📱", "الأجهزة"], ["tools", "🧰", "الأدوات"],
    ["notices", "🔔", "الإشعارات"], ["releases", "🚀", "الإصدارات والتحديث"], ["config", "🎛️", "التحكم بالتطبيق"], ["usage", "📈", "إحصائيات الاستخدام"],
    ["export", "📤", "تصدير CSV"], ["audit", "🧾", "سجل العمليات"]
  ];

  function toast(m, err) { const t = $("#toast"); t.textContent = m; t.className = "show" + (err ? " err" : ""); clearTimeout(toast.t); toast.t = setTimeout(() => (t.className = ""), 2800); }
  async function log(action, target) { try { await DB.insert("admin_audit", { admin_email: admin.email, action, target: target || "", at: new Date().toISOString() }); } catch (e) { console.warn("audit", e); } }
  async function act(fn, ok) { try { await fn(); if (ok) toast(ok); } catch (e) { toast("تعذّر التنفيذ: " + e.message, true); } }

  async function loadAll() {
    const [users, devices, usage, tools, notices, releases, audit, cfg, ov, settings] = await Promise.all([
      DB.select("app_users", { order: "created_at.desc" }), DB.select("app_devices", { order: "last_seen_at.desc" }),
      DB.select("toolbox_usage", { order: "used_at.desc", limit: 20000 }), DB.select("app_tools", { order: "sort.asc" }),
      DB.select("app_notices", { order: "created_at.desc" }), DB.select("app_releases", { order: "published_at.desc" }),
      DB.select("admin_audit", { order: "at.desc", limit: 1000 }), DB.select("app_config").catch(() => []),
      DB.select("app_tool_overrides").catch(() => []), DB.select("toolbox_settings").catch(() => [])
    ]);
    S = { users, devices, usage, tools, notices, releases, audit, ov, settings, cfg: Object.fromEntries(cfg.map((c) => [c.key, c.value])) };
    S.uById = Object.fromEntries(users.map((u) => [u.id, u]));
    S.dById = Object.fromEntries(devices.map((d) => [d.device_id, d]));
    S.tName = Object.fromEntries(tools.map((t) => [t.tool_key, t.name_ar]));
  }
  const cfg = (k, d) => Object.assign({}, d || {}, S.cfg[k] || {});
  async function setCfg(key, value, label) {
    await DB.upsert("app_config", { key, value, updated_at: new Date().toISOString() }, "key"); S.cfg[key] = value; await log("تعديل إعداد: " + label, key);
  }

  /* ---------- shell ---------- */
  function applyTheme() { document.documentElement.dataset.theme = localStorage.getItem("adm_theme") || "light"; }
  function render() {
    applyTheme();
    if (!admin) return renderLogin();
    const cur = PAGES.find((p) => p[0] === page);
    $("#app").innerHTML = `<div class="shell"><aside class="side" id="side"><div class="brand"><i>🧰</i><div>إدارة صندوق أدوات</div></div>
      <nav class="nav">${PAGES.map((p) => `<button data-nav="${p[0]}" class="${p[0] === page ? "on" : ""}"><span class="ic">${p[1]}</span>${p[2]}</button>`).join("")}</nav>
      <div class="foot"><div class="ltr small">${esc(admin.email)}</div><div class="row" style="margin-top:8px"><button class="btn sm" data-act="theme">🌓 المظهر</button><button class="btn sm bad" data-act="logout">خروج</button></div></div></aside>
      <main><div class="top"><button class="btn menu-btn" data-act="menu">☰</button><h1>${cur[1]} ${cur[2]}</h1><span id="actions"></span></div>
      ${DB.mode === "demo" ? `<div class="banner">وضع التجربة: البيانات هنا محلية على هذا المتصفح فقط. بعد ربط Supabase تظهر بيانات المستخدمين الحقيقية.</div>` : ""}
      <div id="view"></div></main></div>`;
    renderView();
  }
  function renderLogin() {
    $("#app").innerHTML = `<div class="login"><form class="card" id="lf"><div style="font-size:40px">🧰</div><h1>لوحة إدارة صندوق أدوات</h1><p class="mut" style="margin:0 0 18px">سجّل الدخول بحساب المدير</p>
      <div class="f"><label>البريد الإلكتروني</label><input name="e" type="email" required autocomplete="username" dir="ltr" value="${DB.mode === "demo" ? "admin@demo.local" : ""}"></div>
      <div class="f"><label>كلمة السر</label><input name="p" type="password" required autocomplete="current-password" dir="ltr" value="${DB.mode === "demo" ? "admin123" : ""}"></div>
      <button class="btn pri" style="width:100%;justify-content:center" id="lb">دخول</button><div id="le" class="small" style="color:var(--bad);margin-top:10px"></div>
      ${DB.mode === "demo" ? `<p class="small mut">وضع التجربة (بيانات محلية): admin@demo.local / admin123</p>` : ""}</form></div>`;
    $("#lf").onsubmit = async (e) => {
      e.preventDefault(); const f = e.target; $("#lb").disabled = true; $("#le").textContent = "";
      try { admin = await DB.login(f.e.value.trim(), f.p.value); await loadAll(); await log("تسجيل دخول", admin.email); render(); startLive(); }
      catch (er) { $("#le").textContent = er.message; $("#lb").disabled = false; }
    };
  }
  function startLive() { clearInterval(liveTimer); liveTimer = setInterval(async () => { if (!admin || document.hidden || $(".modal-bg")) return; if (["dash", "usage", "devices"].includes(page)) { try { await loadAll(); renderView(); } catch (e) {} } }, 12000); }

  function renderView() {
    const v = $("#view"); if (!v) return; $("#actions").innerHTML = "";
    ({ dash, users, devices, tools, notices, releases, config, usage, exp, audit })[page === "export" ? "exp" : page](v);
  }

  /* ---------- helpers ---------- */
  function table(cols, rows, empty) {
    if (!rows.length) return `<div class="card empty">${empty || "لا توجد بيانات"}</div>`;
    return `<div class="tw"><table><thead><tr>${cols.map((c) => `<th class="${c.s ? "s" : ""}" ${c.s ? `data-sort="${c.s}"` : ""}>${c.h}</th>`).join("")}</tr></thead><tbody>${rows.join("")}</tbody></table></div>`;
  }
  function modal(html) { closeModal(); const d = document.createElement("div"); d.className = "modal-bg"; d.innerHTML = `<div class="modal">${html}</div>`; d.addEventListener("mousedown", (e) => { if (e.target === d) closeModal(); }); document.body.appendChild(d); }
  function closeModal() { document.querySelectorAll(".modal-bg").forEach((m) => m.remove()); }
  function confirmBox(msg, ok) { return new Promise((res) => { modal(`<h3>تأكيد</h3><p>${msg}</p><div class="row"><button class="btn bad" id="cy">تأكيد</button><button class="btn" id="cn">إلغاء</button></div>`); $("#cy").onclick = () => { closeModal(); res(true); }; $("#cn").onclick = () => { closeModal(); res(false); }; }); }
  const sw = (on, attr) => `<label class="sw"><input type="checkbox" ${on ? "checked" : ""} ${attr}><span></span></label>`;
  function sortRows(rows, key, dir) { return rows.slice().sort((a, b) => { const x = a[key], y = b[key]; return (x > y ? 1 : x < y ? -1 : 0) * dir; }); }
  function userLabel(id) { const u = S.uById[id]; return u ? u.name || u.email : "زائر (بدون حساب)"; }
  const stat = (s) => `<span class="tag ${s === "blocked" ? "bad" : "ok"}">${s === "blocked" ? "محظور" : "نشط"}</span>`;
  const usageBy = (k) => { const m = {}; S.usage.forEach((u) => { m[u[k]] = (m[u[k]] || 0) + 1; }); return m; };
  function bars(entries, max) {
    max = max || Math.max(1, ...entries.map((e) => e[1]));
    return `<div class="bars">${entries.map((e) => `<div class="b"><span class="n" title="${esc(e[0])}">${esc(e[0])}</span><span class="t"><i style="width:${(e[1] / max) * 100}%"></i></span><span class="c">${nf(e[1])}</span></div>`).join("") || '<div class="empty">لا بيانات</div>'}</div>`;
  }
  function dailySeries(days, filterFn) {
    const arr = [], base = new Date(); base.setHours(0, 0, 0, 0);
    for (let i = days - 1; i >= 0; i--) arr.push({ t: base.getTime() - i * 864e5, n: 0 });
    S.usage.forEach((u) => { if (filterFn && !filterFn(u)) return; const t = new Date(u.used_at); t.setHours(0, 0, 0, 0); const i = arr.findIndex((a) => a.t === t.getTime()); if (i >= 0) arr[i].n++; });
    return arr;
  }
  function lineChart(arr) {
    const W = 640, H = 220, P = 30, max = Math.max(1, ...arr.map((a) => a.n)), step = (W - P * 2) / Math.max(1, arr.length - 1);
    const pts = arr.map((a, i) => [W - P - i * step, H - P - (a.n / max) * (H - P * 2)]).reverse();
    const pts2 = arr.map((a, i) => [P + i * step, H - P - (a.n / max) * (H - P * 2)]);
    const path = pts2.map((p, i) => (i ? "L" : "M") + p[0].toFixed(1) + " " + p[1].toFixed(1)).join(" ");
    const area = path + ` L${pts2[pts2.length - 1][0]} ${H - P} L${P} ${H - P} Z`;
    const lab = arr.map((a, i) => i % Math.ceil(arr.length / 6) === 0 ? `<text x="${pts2[i][0]}" y="${H - 8}" font-size="11" text-anchor="middle" fill="var(--mut)">${new Date(a.t).toLocaleDateString("ar-EG", { day: "numeric", month: "short" })}</text>` : "").join("");
    const grid = [0, .5, 1].map((f) => `<line x1="${P}" x2="${W - P}" y1="${H - P - f * (H - P * 2)}" y2="${H - P - f * (H - P * 2)}" stroke="var(--bd)"/><text x="${P - 6}" y="${H - P - f * (H - P * 2) + 4}" font-size="11" text-anchor="end" fill="var(--mut)">${nf(Math.round(max * f))}</text>`).join("");
    return `<svg class="chart" viewBox="0 0 ${W} ${H}" direction="ltr"><defs><linearGradient id="g" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="var(--p2)" stop-opacity=".4"/><stop offset="1" stop-color="var(--p2)" stop-opacity="0"/></linearGradient></defs>${grid}<path d="${area}" fill="url(#g)"/><path d="${path}" fill="none" stroke="var(--p)" stroke-width="2.5" stroke-linejoin="round"/>${pts2.map((p, i) => `<circle cx="${p[0]}" cy="${p[1]}" r="3" fill="var(--p)"><title>${new Date(arr[i].t).toLocaleDateString("ar-EG")}: ${arr[i].n}</title></circle>`).join("")}${lab}</svg>`;
  }
  function toolEnabledFor(tk, user, dev) {
    const t = S.tools.find((x) => x.tool_key === tk); if (!t || !t.enabled) return false;
    const o = (scope, target) => S.ov.find((x) => x.tool_key === tk && x.scope === scope && String(x.target) === String(target));
    const od = dev && o("device", dev); if (od) return od.enabled; const ou = user && o("user", user); if (ou) return ou.enabled; return true;
  }

  /* ---------- pages ---------- */
  function dash(v) {
    $("#actions").innerHTML = `<span class="live">مباشر</span>`;
    const day = NOW() - 864e5, live = S.devices.filter((d) => online(d.last_seen_at)).length;
    const u24 = S.usage.filter((u) => new Date(u.used_at) > day).length;
    const act24 = S.devices.filter((d) => new Date(d.last_seen_at) > day).length;
    const reg = S.users.length, guest = S.devices.filter((d) => !d.user_id).length;
    const m = cfg("maintenance", { on: false });
    const top = Object.entries(usageBy("tool_key")).sort((a, b) => b[1] - a[1]).slice(0, 7).map(([k, n]) => [S.tName[k] || k, n]);
    const plat = {}; S.devices.forEach((d) => (plat[d.platform] = (plat[d.platform] || 0) + 1));
    const ver = {}; S.devices.forEach((d) => (ver[d.app_version] = (ver[d.app_version] || 0) + 1));
    const feed = S.usage.slice(0, 8).map((u) => `<tr><td>${esc(S.tName[u.tool_key] || u.tool_key)}</td><td>${esc(userLabel(u.user_id))}</td><td class="mut">${rel(u.used_at)}</td></tr>`).join("");
    v.innerHTML = `${m.on ? `<div class="banner">⚠️ وضع الصيانة مفعّل الآن، المستخدمون يرون رسالة الصيانة. <a href="#" data-nav="config">إيقافه</a></div>` : ""}
    <div class="grid g4">
      <div class="card kpi"><div class="l">المستخدمون المسجلون</div><div class="v">${nf(reg)}</div><div class="d">${nf(S.users.filter((u) => u.status === "blocked").length)} محظور</div></div>
      <div class="card kpi"><div class="l">الأجهزة</div><div class="v">${nf(S.devices.length)}</div><div class="d">${nf(guest)} بدون حساب</div></div>
      <div class="card kpi"><div class="l">نشط الآن (آخر ١٥ دقيقة)</div><div class="v">${nf(live)}</div><div class="d">${nf(act24)} جهاز خلال ٢٤ ساعة</div></div>
      <div class="card kpi"><div class="l">استخدام الأدوات (٢٤ س)</div><div class="v">${nf(u24)}</div><div class="d">${nf(S.usage.length)} إجمالي</div></div>
    </div>
    <div class="grid g2" style="margin-top:14px"><div class="card"><h2>الاستخدام آخر ١٤ يوم</h2>${lineChart(dailySeries(14))}</div>
      <div class="card"><h2>أكثر الأدوات استخدامًا</h2>${bars(top)}</div></div>
    <div class="grid g3" style="margin-top:14px"><div class="card"><h2>المنصات</h2>${bars(Object.entries(plat))}</div><div class="card"><h2>إصدارات التطبيق</h2>${bars(Object.entries(ver))}</div>
      <div class="card"><h2>آخر نشاط</h2><table style="min-width:0"><tbody>${feed || '<tr><td class="empty">لا نشاط</td></tr>'}</tbody></table></div></div>`;
  }

  function users(v) {
    const F = (filters.users = filters.users || { q: "", st: "", sort: "created_at", dir: -1 });
    const devc = {}, usec = usageBy("user_id"); S.devices.forEach((d) => d.user_id && (devc[d.user_id] = (devc[d.user_id] || 0) + 1));
    $("#actions").innerHTML = `<button class="btn pri" data-act="csv" data-t="users">⬇️ CSV</button>`;
    const draw = () => {
      let rows = S.users.filter((u) => (!F.st || u.status === F.st) && (!F.q || (u.name + u.email + u.phone + u.id).toLowerCase().includes(F.q.toLowerCase())));
      rows = sortRows(rows, F.sort, F.dir);
      $("#tb").innerHTML = table([{ h: "الاسم", s: "name" }, { h: "البريد", s: "email" }, { h: "الحالة", s: "status" }, { h: "الأجهزة" }, { h: "الاستخدام" }, { h: "آخر نشاط", s: "last_seen_at" }, { h: "التسجيل", s: "created_at" }, { h: "" }],
        rows.map((u) => `<tr><td><span class="dot ${online(u.last_seen_at) ? "on" : ""}"></span>${esc(u.name || "—")}</td><td class="ltr">${esc(u.email)}</td><td>${stat(u.status)}</td><td>${nf(devc[u.id] || 0)}</td><td>${nf(usec[u.id] || 0)}</td><td class="mut">${rel(u.last_seen_at)}</td><td class="mut">${dt(u.created_at)}</td><td><button class="btn sm" data-user="${u.id}">إدارة</button></td></tr>`), "لا يوجد مستخدمون مطابقون");
    };
    v.innerHTML = `<div class="row" style="margin-bottom:12px"><div class="grow"><input id="q" placeholder="بحث بالاسم أو البريد أو الهاتف" value="${esc(F.q)}"></div>
      <select id="st" style="width:auto"><option value="">كل الحالات</option><option value="active" ${F.st === "active" ? "selected" : ""}>نشط</option><option value="blocked" ${F.st === "blocked" ? "selected" : ""}>محظور</option></select>
      <span class="mut small">${nf(S.users.length)} مستخدم</span></div><div id="tb"></div>`;
    draw();
    $("#q").oninput = (e) => { F.q = e.target.value; draw(); }; $("#st").onchange = (e) => { F.st = e.target.value; draw(); };
    v.onclick = (e) => { const th = e.target.closest("[data-sort]"); if (th) { const k = th.dataset.sort; F.dir = F.sort === k ? -F.dir : 1; F.sort = k; draw(); } };
  }

  function userModal(id) {
    const u = S.uById[id]; if (!u) return;
    const devs = S.devices.filter((d) => d.user_id === id), uses = S.usage.filter((x) => x.user_id === id);
    const top = Object.entries(uses.reduce((m, x) => ((m[x.tool_key] = (m[x.tool_key] || 0) + 1), m), {})).sort((a, b) => b[1] - a[1]).slice(0, 6).map(([k, n]) => [S.tName[k] || k, n]);
    modal(`<h3>👤 ${esc(u.name || u.email)} ${stat(u.status)}<button class="btn sm x" data-act="close">✕</button></h3>
      <div class="grid g2"><div class="f"><label>الاسم</label><input id="un" value="${esc(u.name)}"></div><div class="f"><label>الهاتف</label><input id="up" dir="ltr" value="${esc(u.phone)}"></div></div>
      <div class="f"><label>البريد (للقراءة فقط)</label><input dir="ltr" value="${esc(u.email)}" readonly></div>
      <div class="f"><label>ملاحظات داخلية</label><textarea id="uno" rows="2">${esc(u.notes)}</textarea></div>
      <div class="small mut" style="margin-bottom:12px">التسجيل: ${dt(u.created_at)} · آخر نشاط: ${rel(u.last_seen_at)} · المعرّف: <span class="ltr">${short(u.id)}</span></div>
      <div class="row" style="margin-bottom:16px"><button class="btn pri" data-act="user-save" data-id="${id}">حفظ</button>
        <button class="btn ${u.status === "blocked" ? "" : "bad"}" data-act="user-block" data-id="${id}">${u.status === "blocked" ? "إلغاء الحظر" : "حظر المستخدم"}</button>
        <button class="btn" data-act="notice-to" data-id="${id}">🔔 إرسال إشعار</button><button class="btn bad" data-act="user-del" data-id="${id}">حذف المستخدم</button></div>
      <h2>أجهزته (${nf(devs.length)})</h2>${devs.length ? table([{ h: "الجهاز" }, { h: "المنصة" }, { h: "الإصدار" }, { h: "الحالة" }, { h: "آخر نشاط" }], devs.map((d) => `<tr><td class="ltr">${short(d.device_id.replace("dev-", ""))}</td><td>${esc(d.platform)}</td><td class="ltr">${esc(d.app_version)}</td><td>${stat(d.status)}</td><td class="mut">${rel(d.last_seen_at)}</td></tr>`)) : '<div class="mut">لا أجهزة</div>'}
      <h2 style="margin-top:16px">ما يستخدمه</h2>${bars(top)}
      <h2 style="margin-top:16px">الأدوات لهذا المستخدم فقط</h2><p class="mut small" style="margin-top:-6px">يتجاوز الإعداد العام. الأدوات المعطّلة عامًا تظل معطّلة.</p>
      <div class="tools">${S.tools.map((t) => `<div class="card tool"><div class="ti">${esc(t.icon)}</div><div class="grow"><b>${esc(t.name_ar)}</b></div>${sw(toolEnabledFor(t.tool_key, id), `data-ov="user" data-target="${id}" data-tool="${t.tool_key}"`)}</div>`).join("")}</div>`);
  }
  function deviceModal(did) {
    const d = S.dById[did]; if (!d) return; const st = S.settings.find((s) => s.device_id === did);
    const uses = S.usage.filter((x) => x.device_id === did);
    const top = Object.entries(uses.reduce((m, x) => ((m[x.tool_key] = (m[x.tool_key] || 0) + 1), m), {})).sort((a, b) => b[1] - a[1]).slice(0, 6).map(([k, n]) => [S.tName[k] || k, n]);
    modal(`<h3>📱 جهاز ${short(did.replace("dev-", ""))} ${stat(d.status)}<button class="btn sm x" data-act="close">✕</button></h3>
      <div class="grid g2 small"><div>المنصة: <b>${esc(d.platform)}</b></div><div>الإصدار: <b class="ltr">${esc(d.app_version)}</b></div><div>اللغة: <b>${esc(d.locale)}</b></div><div>المالك: <b>${esc(userLabel(d.user_id))}</b></div>
      <div>أول ظهور: ${dt(d.first_seen_at)}</div><div>آخر نشاط: ${rel(d.last_seen_at)}</div></div>
      <div class="row" style="margin:14px 0"><button class="btn ${d.status === "blocked" ? "" : "bad"}" data-act="dev-block" data-id="${did}">${d.status === "blocked" ? "إلغاء حظر الجهاز" : "حظر الجهاز"}</button>
      <button class="btn" data-act="dev-reset" data-id="${did}">♻️ تصفير الجهاز</button>${d.user_id ? `<button class="btn" data-user="${d.user_id}">فتح المستخدم</button>` : ""}</div>
      <p class="small mut" style="margin-top:-6px">التصفير: يمسح التطبيق بياناته المحلية وإعداداته في التشغيل التالي (آخر تصفير: ${d.reset_at ? dt(d.reset_at) : "لم يحدث"}).</p>
      <h2>ما يستخدمه</h2>${bars(top)}<h2 style="margin-top:16px">الإعدادات المحفوظة</h2><pre class="card ltr small" style="margin:0;overflow:auto;white-space:pre-wrap">${esc(JSON.stringify(st ? st.settings : {}, null, 2))}</pre>
      <h2 style="margin-top:16px">الأدوات لهذا الجهاز فقط</h2><div class="tools">${S.tools.map((t) => `<div class="card tool"><div class="ti">${esc(t.icon)}</div><div class="grow"><b>${esc(t.name_ar)}</b></div>${sw(toolEnabledFor(t.tool_key, null, did), `data-ov="device" data-target="${did}" data-tool="${t.tool_key}"`)}</div>`).join("")}</div>`);
  }

  function devices(v) {
    const F = (filters.devices = filters.devices || { q: "", pl: "", st: "", sort: "last_seen_at", dir: -1 });
    $("#actions").innerHTML = `<span class="live">مباشر</span> <button class="btn pri" data-act="csv" data-t="devices">⬇️ CSV</button>`;
    const uc = usageBy("device_id");
    const plats = [...new Set(S.devices.map((d) => d.platform))];
    const draw = () => {
      let rows = S.devices.filter((d) => (!F.pl || d.platform === F.pl) && (!F.st || d.status === F.st) && (!F.q || (d.device_id + userLabel(d.user_id) + d.app_version).toLowerCase().includes(F.q.toLowerCase())));
      rows = sortRows(rows, F.sort, F.dir);
      $("#tb").innerHTML = table([{ h: "الجهاز", s: "device_id" }, { h: "المستخدم" }, { h: "المنصة", s: "platform" }, { h: "الإصدار", s: "app_version" }, { h: "الحالة", s: "status" }, { h: "الاستخدام" }, { h: "آخر نشاط", s: "last_seen_at" }, { h: "" }],
        rows.map((d) => `<tr><td class="ltr"><span class="dot ${online(d.last_seen_at) ? "on" : ""}"></span>${short(d.device_id.replace("dev-", ""))}</td><td>${esc(userLabel(d.user_id))}</td><td>${esc(d.platform)}</td><td class="ltr">${esc(d.app_version)}</td><td>${stat(d.status)}</td><td>${nf(uc[d.device_id] || 0)}</td><td class="mut">${rel(d.last_seen_at)}</td><td><button class="btn sm" data-dev="${esc(d.device_id)}">إدارة</button></td></tr>`));
    };
    v.innerHTML = `<div class="row" style="margin-bottom:12px"><div class="grow"><input id="q" placeholder="بحث بالمعرّف أو المستخدم أو الإصدار" value="${esc(F.q)}"></div>
      <select id="pl" style="width:auto"><option value="">كل المنصات</option>${plats.map((p) => `<option ${F.pl === p ? "selected" : ""}>${esc(p)}</option>`).join("")}</select>
      <select id="st" style="width:auto"><option value="">كل الحالات</option><option value="active" ${F.st === "active" ? "selected" : ""}>نشط</option><option value="blocked" ${F.st === "blocked" ? "selected" : ""}>محظور</option></select></div><div id="tb"></div>`;
    draw();
    $("#q").oninput = (e) => { F.q = e.target.value; draw(); }; $("#pl").onchange = (e) => { F.pl = e.target.value; draw(); }; $("#st").onchange = (e) => { F.st = e.target.value; draw(); };
    v.onclick = (e) => { const th = e.target.closest("[data-sort]"); if (th) { const k = th.dataset.sort; F.dir = F.sort === k ? -F.dir : 1; F.sort = k; draw(); } };
  }

  function tools(v) {
    const uc = usageBy("tool_key");
    $("#actions").innerHTML = `<button class="btn" data-act="tools-all" data-on="1">تفعيل الكل</button> <button class="btn" data-act="tools-all" data-on="0">تعطيل الكل</button> <button class="btn pri" data-act="tool-new">＋ أداة</button>`;
    const nOv = (k) => S.ov.filter((o) => o.tool_key === k).length;
    v.innerHTML = `<p class="mut" style="margin-top:0">التغيير هنا ينعكس في التطبيق عند التشغيل التالي لكل المستخدمين. لتعطيل أداة لمستخدم أو جهاز واحد افتح بطاقته.</p><div class="tools">${S.tools.map((t) => `<div class="card tool"><div class="ti">${esc(t.icon)}</div><div class="grow"><b>${esc(t.name_ar)}</b><span class="mut small">${nf(uc[t.tool_key] || 0)} استخدام${nOv(t.tool_key) ? " · " + nf(nOv(t.tool_key)) + " استثناء" : ""}</span></div><button class="btn sm" data-tool-edit="${t.tool_key}">✎</button>${sw(t.enabled, `data-gtool="${t.tool_key}"`)}</div>`).join("")}</div>`;
  }
  function toolForm(t) {
    modal(`<h3>${t ? "تعديل أداة" : "أداة جديدة"}<button class="btn sm x" data-act="close">✕</button></h3>
      <div class="grid g2"><div class="f"><label>المفتاح (إنجليزي، ثابت)</label><input id="tk" dir="ltr" value="${esc(t ? t.tool_key : "")}" ${t ? "readonly" : ""}></div><div class="f"><label>الاسم بالعربية</label><input id="tn" value="${esc(t ? t.name_ar : "")}"></div>
      <div class="f"><label>الأيقونة</label><input id="ti" value="${esc(t ? t.icon : "🧩")}"></div><div class="f"><label>الترتيب</label><input id="ts" type="number" value="${t ? t.sort : S.tools.length + 1}"></div>
      <div class="f"><label>أقل إصدار يدعمها</label><input id="tm" dir="ltr" value="${esc(t ? t.min_version : "1.0.0")}"></div></div>
      <div class="row"><button class="btn pri" data-act="tool-save" data-new="${t ? 0 : 1}">حفظ</button>${t ? `<button class="btn bad" data-act="tool-del" data-id="${t.tool_key}">حذف الأداة</button>` : ""}</div>`);
  }

  function notices(v) {
    v.innerHTML = `<div class="card" style="margin-bottom:14px"><h2>إشعار جديد داخل التطبيق</h2>
      <div class="f"><label>العنوان</label><input id="nt"></div><div class="f"><label>النص</label><textarea id="nb" rows="3"></textarea></div>
      <div class="row"><div class="grow"><label>المستلم</label><select id="nu"><option value="">كل المستخدمين</option>${S.users.map((u) => `<option value="${u.id}">${esc(u.name || u.email)} (${esc(u.email)})</option>`).join("")}</select></div>
      <button class="btn pri" data-act="notice-send" style="align-self:flex-end">إرسال الإشعار</button></div></div>
      ${table([{ h: "العنوان" }, { h: "المستلم" }, { h: "التاريخ" }, { h: "نشط" }, { h: "" }], S.notices.map((n) => `<tr><td><b>${esc(n.title)}</b><div class="mut small" style="max-width:380px;white-space:normal">${esc(n.body)}</div></td><td>${n.user_id ? esc(userLabel(n.user_id)) : '<span class="tag">الجميع</span>'}</td><td class="mut">${dt(n.created_at)}</td><td>${sw(n.active, `data-ntoggle="${n.id}"`)}</td><td><button class="btn sm bad" data-act="notice-del" data-id="${n.id}">حذف</button></td></tr>`), "لا توجد إشعارات")}`;
  }

  function releases(v) {
    const up = cfg("update_policy", { min_version: "1.0.0", force: false, message: "" }), latest = S.releases[0];
    v.innerHTML = `<div class="grid g2"><div class="card"><h2>نشر إصدار جديد</h2>
      <div class="f"><label>رقم الإصدار (مثال 1.1.0)</label><input id="rv" dir="ltr" placeholder="${latest ? esc(latest.version) : "1.0.0"}"></div>
      <div class="f"><label>ملاحظات الإصدار</label><textarea id="rn" rows="3"></textarea></div><div class="f"><label>رابط التحميل</label><input id="ru" dir="ltr" placeholder="https://..."></div>
      <div class="row" style="margin-bottom:12px"><label style="margin:0;display:flex;gap:8px;align-items:center"><input type="checkbox" id="rf"> إجبار التحديث (يمنع الإصدارات الأقدم)</label></div>
      <button class="btn pri" data-act="rel-pub">نشر الإصدار</button></div>
      <div class="card"><h2>سياسة التحديث</h2><div class="f"><label>أقل إصدار مسموح</label><input id="pm" dir="ltr" value="${esc(up.min_version)}"></div>
      <div class="row f"><label style="margin:0;display:flex;gap:8px;align-items:center"><input type="checkbox" id="pf" ${up.force ? "checked" : ""}> إجبار المستخدمين على التحديث</label></div>
      <div class="f"><label>رسالة التحديث</label><textarea id="pmsg" rows="2">${esc(up.message)}</textarea></div><button class="btn pri" data-act="policy-save">حفظ السياسة</button>
      <p class="small mut">${nf(S.devices.filter((d) => vcmp(d.app_version, up.min_version) < 0).length)} جهاز تحت الحد الأدنى الحالي.</p></div></div>
      <h2 style="margin:18px 0 10px">الإصدارات المنشورة</h2>${table([{ h: "الإصدار" }, { h: "الملاحظات" }, { h: "الرابط" }, { h: "التاريخ" }, { h: "الأجهزة عليه" }, { h: "" }], S.releases.map((r) => `<tr><td class="ltr"><b>${esc(r.version)}</b></td><td style="white-space:normal;max-width:320px">${esc(r.notes)}</td><td class="ltr">${r.url ? `<a href="${esc(r.url)}" target="_blank" rel="noopener">تحميل</a>` : "—"}</td><td class="mut">${dt(r.published_at)}</td><td>${nf(S.devices.filter((d) => d.app_version === r.version).length)}</td><td><button class="btn sm bad" data-act="rel-del" data-id="${esc(r.version)}">حذف</button></td></tr>`), "لا إصدارات")}`;
  }

  function config(v) {
    const m = cfg("maintenance", { on: false, message: "" }), b = cfg("branding", {}), d = cfg("defaults", {}), fl = cfg("flags", {});
    const flagNames = { allow_signup: "السماح بإنشاء حسابات", show_notices: "عرض الإشعارات", collect_usage: "جمع إحصائيات الاستخدام", show_ads: "عرض الإعلانات" };
    v.innerHTML = `<div class="grid g2">
      <div class="card"><h2>🛠️ وضع الصيانة</h2><div class="row f"><label style="margin:0">تفعيل الصيانة (يغلق التطبيق لكل المستخدمين)</label><span style="margin-inline-start:auto">${sw(m.on, 'id="mon"')}</span></div>
        <div class="f"><label>رسالة الصيانة</label><textarea id="mmsg" rows="2">${esc(m.message)}</textarea></div><button class="btn pri" data-act="maint-save">حفظ</button></div>
      <div class="card"><h2>🏷️ الهوية والمظهر</h2><div class="grid g2"><div class="f"><label>اسم التطبيق</label><input id="ban" value="${esc(b.app_name)}"></div><div class="f"><label>الشعار النصي</label><input id="bat" value="${esc(b.tagline)}"></div>
        <div class="f"><label>اللون الأساسي</label><input id="bpc" type="color" value="${esc(b.primary || "#0f766e")}"></div><div class="f"><label>اللون الثانوي</label><input id="bac" type="color" value="${esc(b.accent || "#f59e0b")}"></div>
        <div class="f"><label>استدارة الزوايا: <span id="brv">${esc(b.radius || 16)}</span></label><input id="br" type="range" min="0" max="28" value="${esc(b.radius || 16)}"></div>
        <div class="f"><label>المظهر الافتراضي</label><select id="bth">${["auto", "light", "dark"].map((x) => `<option value="${x}" ${b.default_theme === x ? "selected" : ""}>${{ auto: "تلقائي", light: "فاتح", dark: "غامق" }[x]}</option>`).join("")}</select></div></div>
        <div class="f"><label>رسالة الترحيب</label><input id="bw" value="${esc(b.welcome)}"></div>
        <div id="prev" class="card" style="padding:14px;margin-bottom:12px"></div><button class="btn pri" data-act="brand-save">حفظ الهوية</button></div>
      <div class="card"><h2>⚙️ الإعدادات الافتراضية للتطبيق</h2><div class="grid g2">
        <div class="f"><label>مقاس الورق</label><select id="dp">${["A4", "Letter", "A5"].map((x) => `<option ${d.paper === x ? "selected" : ""}>${x}</option>`).join("")}</select></div>
        <div class="f"><label>جودة الضغط: <span id="dqv">${esc(d.quality)}</span></label><input id="dq" type="range" min="30" max="100" value="${esc(d.quality || 80)}"></div>
        <div class="f"><label>أقصى بُعد للصور (px)</label><input id="dm" type="number" value="${esc(d.max_image_px)}"></div><div class="f"><label>اللغة</label><select id="dl"><option value="ar" ${d.language === "ar" ? "selected" : ""}>العربية</option><option value="en" ${d.language === "en" ? "selected" : ""}>English</option></select></div></div>
        <div class="row f"><label style="margin:0;display:flex;gap:8px;align-items:center"><input type="checkbox" id="dsy" ${d.sync_enabled ? "checked" : ""}> تفعيل المزامنة السحابية للمسجلين</label></div>
        <div class="row f"><label style="margin:0;display:flex;gap:8px;align-items:center"><input type="checkbox" id="dsr" ${d.signup_required ? "checked" : ""}> التسجيل إلزامي (الأصل: اختياري)</label></div><button class="btn pri" data-act="def-save">حفظ الافتراضيات</button></div>
      <div class="card"><h2>🚦 مفاتيح الميزات</h2>${Object.keys(flagNames).map((k) => `<div class="row f"><label style="margin:0">${flagNames[k]}</label><span style="margin-inline-start:auto">${sw(fl[k], `data-flag="${k}"`)}</span></div>`).join("")}
        <h2 style="margin-top:18px">إعداد متقدم (JSON)</h2><div class="f"><select id="jk">${Object.keys(S.cfg).map((k) => `<option>${esc(k)}</option>`).join("")}</select></div><div class="f"><textarea id="jv" rows="7" dir="ltr" style="font-family:monospace;font-size:13px"></textarea></div>
        <div class="row"><button class="btn pri" data-act="json-save">حفظ</button><input id="jnew" placeholder="مفتاح جديد" dir="ltr" style="width:140px"><button class="btn" data-act="json-new">＋ إضافة</button></div></div></div>`;
    const prev = () => { const p = $("#bpc").value, a = $("#bac").value, r = $("#br").value; $("#brv").textContent = r; $("#prev").innerHTML = `<div style="display:flex;gap:12px;align-items:center"><div style="width:48px;height:48px;border-radius:${r}px;background:${p};color:#fff;display:grid;place-items:center;font-size:22px">🧰</div><div style="flex:1"><b>${esc($("#ban").value)}</b><div class="mut small">${esc($("#bat").value)}</div></div><div style="padding:7px 14px;border-radius:${r}px;background:${a};color:#000;font-weight:700">زر</div></div>`; };
    ["ban", "bat", "bpc", "bac", "br"].forEach((i) => ($("#" + i).oninput = prev)); prev();
    $("#dq").oninput = (e) => ($("#dqv").textContent = e.target.value);
    const jl = () => ($("#jv").value = JSON.stringify(S.cfg[$("#jk").value] || {}, null, 2)); $("#jk").onchange = jl; jl();
  }

  function usage(v) {
    const R = (filters.usage = filters.usage || { days: 14 });
    const cut = NOW() - R.days * 864e5, rows = S.usage.filter((u) => new Date(u.used_at) > cut);
    const byTool = Object.entries(rows.reduce((m, u) => ((m[S.tName[u.tool_key] || u.tool_key] = (m[S.tName[u.tool_key] || u.tool_key] || 0) + 1), m), {})).sort((a, b) => b[1] - a[1]);
    const byUser = Object.entries(rows.reduce((m, u) => ((m[userLabel(u.user_id)] = (m[userLabel(u.user_id)] || 0) + 1), m), {})).sort((a, b) => b[1] - a[1]).slice(0, 8);
    const hours = new Array(24).fill(0); rows.forEach((u) => hours[new Date(u.used_at).getHours()]++);
    const hmax = Math.max(1, ...hours);
    const verOf = (u) => (S.dById[u.device_id] || {}).app_version || "؟";
    const byVer = Object.entries(rows.reduce((m, u) => ((m[verOf(u)] = (m[verOf(u)] || 0) + 1), m), {}));
    $("#actions").innerHTML = `<span class="live">مباشر</span> <button class="btn pri" data-act="csv" data-t="usage">⬇️ CSV</button>`;
    v.innerHTML = `<div class="row" style="margin-bottom:12px"><div class="seg">${[7, 14, 30, 90].map((d) => `<button data-range="${d}" class="${R.days === d ? "on" : ""}">${nf(d)} يوم</button>`).join("")}</div><span class="mut small">${nf(rows.length)} عملية استخدام</span></div>
      <div class="card"><h2>الاستخدام اليومي</h2>${lineChart(dailySeries(Math.min(R.days, 30), (u) => new Date(u.used_at) > cut))}</div>
      <div class="grid g2" style="margin-top:14px"><div class="card"><h2>حسب الأداة</h2>${bars(byTool.slice(0, 12))}</div><div class="card"><h2>أكثر المستخدمين نشاطًا</h2>${bars(byUser)}</div></div>
      <div class="grid g2" style="margin-top:14px"><div class="card"><h2>ساعات الذروة</h2><div style="display:flex;align-items:flex-end;gap:3px;height:120px;direction:ltr">${hours.map((h, i) => `<div title="${i}:00 — ${h}" style="flex:1;height:${Math.max(3, (h / hmax) * 100)}%;background:var(--p);opacity:${0.35 + 0.65 * h / hmax};border-radius:4px 4px 0 0"></div>`).join("")}</div><div class="row small mut" style="justify-content:space-between;direction:ltr"><span>0</span><span>6</span><span>12</span><span>18</span><span>23</span></div></div>
      <div class="card"><h2>حسب إصدار التطبيق</h2>${bars(byVer)}</div></div>`;
  }

  const TABLES = { users: ["app_users", "المستخدمون"], devices: ["app_devices", "الأجهزة"], usage: ["toolbox_usage", "الاستخدام"], settings: ["toolbox_settings", "إعدادات الأجهزة"], tools: ["app_tools", "الأدوات"], notices: ["app_notices", "الإشعارات"], releases: ["app_releases", "الإصدارات"], audit: ["admin_audit", "سجل العمليات"] };
  function csvOf(key) {
    const rows = key === "settings" ? S.settings.map((s) => Object.assign({}, s, { settings: JSON.stringify(s.settings) })) : S[key];
    if (!rows.length) return "";
    const cols = Object.keys(rows[0]); const q = (x) => { x = x == null ? "" : String(x); if (/^[=+\-@]/.test(x)) x = "'" + x; return '"' + x.replace(/"/g, '""') + '"'; };
    return cols.join(",") + "\n" + rows.map((r) => cols.map((c) => q(r[c])).join(",")).join("\n");
  }
  function download(name, text) { const a = document.createElement("a"); a.href = URL.createObjectURL(new Blob(["\ufeff" + text], { type: "text/csv;charset=utf-8" })); a.download = name; document.body.appendChild(a); a.click(); a.remove(); }
  function exp(v) {
    v.innerHTML = `<p class="mut" style="margin-top:0">ملفات CSV بترميز UTF-8 تفتح في Excel بالعربية صحيحة.</p><div class="tools">${Object.entries(TABLES).map(([k, t]) => `<div class="card tool"><div class="grow"><b>${t[1]}</b><span class="mut small ltr">${t[0]} · ${nf((S[k] || []).length)} صف</span></div><button class="btn sm pri" data-act="csv" data-t="${k}">⬇️ CSV</button></div>`).join("")}</div>
      <div style="margin-top:16px"><button class="btn pri" data-act="csv-all">⬇️ تصدير كل شيء في ملف واحد</button></div>`;
  }
  function audit(v) {
    const F = (filters.audit = filters.audit || { q: "" });
    $("#actions").innerHTML = `<button class="btn pri" data-act="csv" data-t="audit">⬇️ CSV</button>`;
    const draw = () => { const rows = S.audit.filter((a) => !F.q || (a.action + a.target + a.admin_email).toLowerCase().includes(F.q.toLowerCase())); $("#tb").innerHTML = table([{ h: "الوقت" }, { h: "المدير" }, { h: "العملية" }, { h: "الهدف" }], rows.slice(0, 300).map((a) => `<tr><td class="mut">${dt(a.at)}</td><td class="ltr">${esc(a.admin_email)}</td><td>${esc(a.action)}</td><td class="ltr">${esc(a.target)}</td></tr>`), "لم تُسجَّل عمليات بعد"); };
    v.innerHTML = `<div class="f"><input id="q" placeholder="بحث في السجل" value="${esc(F.q)}"></div><div id="tb"></div>`; draw(); $("#q").oninput = (e) => { F.q = e.target.value; draw(); };
  }

  /* ---------- actions ---------- */
  async function refreshView(keepModal) { await loadAll(); if (!keepModal) closeModal(); renderView(); }
  const A = {
    close: closeModal, menu() { $("#side").classList.toggle("open"); }, theme() { localStorage.setItem("adm_theme", (localStorage.getItem("adm_theme") || "light") === "light" ? "dark" : "light"); applyTheme(); },
    logout() { DB.logout(); admin = null; clearInterval(liveTimer); render(); },
    async "user-save"(el) { const id = el.dataset.id; await act(async () => { await DB.update("app_users", { id }, { name: $("#un").value, phone: $("#up").value, notes: $("#uno").value }); await log("تعديل بيانات مستخدم", id); await refreshView(); }, "تم الحفظ"); },
    async "user-block"(el) { const id = el.dataset.id, u = S.uById[id], ns = u.status === "blocked" ? "active" : "blocked"; await act(async () => { await DB.update("app_users", { id }, { status: ns }); await log(ns === "blocked" ? "حظر مستخدم" : "إلغاء حظر مستخدم", id); await refreshView(); }, ns === "blocked" ? "تم حظر المستخدم" : "تم إلغاء الحظر"); },
    async "user-del"(el) { const id = el.dataset.id; if (!(await confirmBox(`حذف المستخدم <b>${esc(userLabel(id))}</b> نهائيًا مع حسابه وإعداداته؟ لا يمكن التراجع.`))) return; await act(async () => { await DB.rpc("admin_delete_user", { uid: id }); await log("حذف مستخدم", id); await refreshView(); }, "تم حذف المستخدم"); },
    "notice-to"(el) { const id = el.dataset.id; modal(`<h3>🔔 إشعار إلى ${esc(userLabel(id))}<button class="btn sm x" data-act="close">✕</button></h3><div class="f"><label>العنوان</label><input id="nt"></div><div class="f"><label>النص</label><textarea id="nb" rows="3"></textarea></div><button class="btn pri" data-act="notice-send" data-to="${id}">إرسال</button>`); },
    async "notice-send"(el) {
      const title = $("#nt").value.trim(), body = $("#nb").value.trim(), to = el.dataset.to || ($("#nu") ? $("#nu").value : ""); if (!title || !body) return toast("اكتب العنوان والنص", true);
      await act(async () => { await DB.insert("app_notices", { title, body, active: true, user_id: to || null, created_at: new Date().toISOString() }); await log("إرسال إشعار", to ? userLabel(to) : "الجميع"); await refreshView(); }, "تم إرسال الإشعار");
    },
    async "notice-del"(el) { await act(async () => { await DB.remove("app_notices", { id: el.dataset.id }); await log("حذف إشعار", el.dataset.id); await refreshView(); }, "تم الحذف"); },
    async "dev-block"(el) { const id = el.dataset.id, d = S.dById[id], ns = d.status === "blocked" ? "active" : "blocked"; await act(async () => { await DB.update("app_devices", { device_id: id }, { status: ns }); await log(ns === "blocked" ? "حظر جهاز" : "إلغاء حظر جهاز", id); await refreshView(); }, ns === "blocked" ? "تم حظر الجهاز" : "تم إلغاء الحظر"); },
    async "dev-reset"(el) { const id = el.dataset.id; if (!(await confirmBox("تصفير الجهاز؟ سيمسح التطبيق على هذا الجهاز بياناته المحلية عند التشغيل التالي."))) return; await act(async () => { await DB.update("app_devices", { device_id: id }, { reset_at: new Date().toISOString() }); await DB.remove("toolbox_settings", { device_id: id }).catch(() => {}); await log("تصفير جهاز", id); await refreshView(); }, "تم أمر التصفير"); },
    async "tools-all"(el) { const on = el.dataset.on === "1"; await act(async () => { for (const t of S.tools) await DB.update("app_tools", { tool_key: t.tool_key }, { enabled: on }); await log(on ? "تفعيل كل الأدوات" : "تعطيل كل الأدوات", "app_tools"); await refreshView(); }, "تم"); },
    "tool-new"() { toolForm(null); },
    async "tool-save"(el) {
      const row = { tool_key: $("#tk").value.trim(), name_ar: $("#tn").value.trim(), icon: $("#ti").value.trim() || "🧩", sort: +$("#ts").value || 0, min_version: $("#tm").value.trim() || "1.0.0" };
      if (!/^[a-z0-9_]+$/.test(row.tool_key) || !row.name_ar) return toast("المفتاح بالإنجليزية (a-z 0-9 _) والاسم مطلوب", true);
      await act(async () => { if (el.dataset.new === "1") { if (S.tools.some((t) => t.tool_key === row.tool_key)) throw new Error("المفتاح موجود"); await DB.insert("app_tools", Object.assign(row, { enabled: true })); } else await DB.update("app_tools", { tool_key: row.tool_key }, row); await log(el.dataset.new === "1" ? "إضافة أداة" : "تعديل أداة", row.tool_key); await refreshView(); }, "تم الحفظ");
    },
    async "tool-del"(el) { if (!(await confirmBox("حذف الأداة من القائمة؟"))) return; await act(async () => { await DB.remove("app_tools", { tool_key: el.dataset.id }); await log("حذف أداة", el.dataset.id); await refreshView(); }, "تم الحذف"); },
    async "rel-pub"() {
      const version = $("#rv").value.trim(), notes = $("#rn").value.trim(), url = $("#ru").value.trim(), force = $("#rf").checked;
      if (!/^\d+\.\d+\.\d+$/.test(version)) return toast("رقم الإصدار بصيغة 1.2.3", true); if (S.releases.some((r) => r.version === version)) return toast("الإصدار موجود بالفعل", true);
      await act(async () => { await DB.insert("app_releases", { version, notes, url, published_at: new Date().toISOString() }); await log("نشر إصدار", version);
        if (force) { await setCfg("update_policy", Object.assign(cfg("update_policy"), { min_version: version, force: true }), "إجبار التحديث"); } await refreshView(); }, "تم نشر الإصدار");
    },
    async "rel-del"(el) { if (!(await confirmBox("حذف هذا الإصدار؟"))) return; await act(async () => { await DB.remove("app_releases", { version: el.dataset.id }); await log("حذف إصدار", el.dataset.id); await refreshView(); }, "تم الحذف"); },
    async "policy-save"() { await act(async () => { await setCfg("update_policy", { min_version: $("#pm").value.trim(), force: $("#pf").checked, message: $("#pmsg").value }, "سياسة التحديث"); await refreshView(); }, "تم حفظ السياسة"); },
    async "maint-save"() { await act(async () => { await setCfg("maintenance", { on: $("#mon").checked, message: $("#mmsg").value }, "وضع الصيانة"); await refreshView(); }, "تم الحفظ"); },
    async "brand-save"() { await act(async () => { await setCfg("branding", { app_name: $("#ban").value, tagline: $("#bat").value, primary: $("#bpc").value, accent: $("#bac").value, radius: +$("#br").value, default_theme: $("#bth").value, welcome: $("#bw").value }, "الهوية والمظهر"); await refreshView(); }, "تم حفظ الهوية"); },
    async "def-save"() { await act(async () => { await setCfg("defaults", Object.assign(cfg("defaults"), { paper: $("#dp").value, quality: +$("#dq").value, max_image_px: +$("#dm").value, language: $("#dl").value, sync_enabled: $("#dsy").checked, signup_required: $("#dsr").checked }), "الافتراضيات"); await refreshView(); }, "تم الحفظ"); },
    async "json-save"() { let val; try { val = JSON.parse($("#jv").value); } catch (e) { return toast("JSON غير صالح", true); } await act(async () => { await setCfg($("#jk").value, val, "إعداد متقدم"); await refreshView(); }, "تم الحفظ"); },
    async "json-new"() { const k = $("#jnew").value.trim(); if (!/^[a-z0-9_]+$/.test(k)) return toast("اسم المفتاح a-z 0-9 _", true); await act(async () => { await setCfg(k, {}, "إنشاء إعداد"); await refreshView(); }, "تمت الإضافة"); },
    csv(el) { const k = el.dataset.t; download(TABLES[k][0] + ".csv", csvOf(k)); log("تصدير CSV", TABLES[k][0]).then(() => loadAll()); toast("تم التصدير"); },
    csvAll() { const t = Object.keys(TABLES).map((k) => `# ${TABLES[k][0]}\n${csvOf(k)}`).join("\n\n"); download("toolbox_all.csv", t); log("تصدير كل البيانات CSV", "all"); toast("تم التصدير"); }
  };
  A["csv-all"] = A.csvAll;

  document.addEventListener("click", async (e) => {
    const g = (s) => e.target.closest(s);
    let el;
    if ((el = g("[data-nav]"))) { e.preventDefault(); page = el.dataset.nav; $("#side") && $("#side").classList.remove("open"); try { await loadAll(); } catch (er) {} render(); return; }
    if ((el = g("[data-user]"))) { userModal(el.dataset.user); return; }
    if ((el = g("[data-dev]"))) { deviceModal(el.dataset.dev); return; }
    if ((el = g("[data-tool-edit]"))) { toolForm(S.tools.find((t) => t.tool_key === el.dataset.toolEdit)); return; }
    if ((el = g("[data-range]"))) { filters.usage.days = +el.dataset.range; renderView(); return; }
    if ((el = g("[data-act]"))) { const f = A[el.dataset.act]; if (f) f(el); }
  });
  document.addEventListener("change", async (e) => {
    const t = e.target;
    if (t.dataset.gtool) { await act(async () => { await DB.update("app_tools", { tool_key: t.dataset.gtool }, { enabled: t.checked }); await log((t.checked ? "تفعيل أداة للجميع: " : "تعطيل أداة للجميع: ") + t.dataset.gtool, "app_tools"); await refreshView(); }, t.checked ? "تم تفعيل الأداة" : "تم تعطيل الأداة"); }
    else if (t.dataset.ntoggle) { await act(async () => { await DB.update("app_notices", { id: t.dataset.ntoggle }, { active: t.checked }); await log("تغيير حالة إشعار", t.dataset.ntoggle); await refreshView(); }, "تم"); }
    else if (t.dataset.flag) { await act(async () => { const f = cfg("flags"); f[t.dataset.flag] = t.checked; await setCfg("flags", f, "مفتاح ميزة " + t.dataset.flag); await refreshView(); }, "تم الحفظ"); }
    else if (t.dataset.ov) {
      const { ov: scope, target, tool } = t.dataset;
      await act(async () => {
        const ex = S.ov.find((o) => o.tool_key === tool && o.scope === scope && String(o.target) === String(target));
        if (ex) await DB.update("app_tool_overrides", { id: ex.id }, { enabled: t.checked }); else await DB.insert("app_tool_overrides", { tool_key: tool, scope, target, enabled: t.checked });
        await log((t.checked ? "تفعيل أداة لـ" : "تعطيل أداة لـ") + (scope === "user" ? "مستخدم: " : "جهاز: ") + tool, target); await loadAll();
      }, t.checked ? "تم التفعيل لهذا الهدف" : "تم التعطيل لهذا الهدف");
    }
  });

  (async function init() {
    applyTheme();
    try { admin = await DB.me(); if (admin) { await loadAll(); startLive(); } } catch (e) { admin = null; }
    render();
    const q = new URLSearchParams(location.search).get("p"); if (admin && q && PAGES.some((p) => p[0] === q)) { page = q; render(); }
  })();
})();
