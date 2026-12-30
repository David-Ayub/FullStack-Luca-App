const API_URL = "http://localhost:3000/api"; // Cambiar por tu URL de Render en producción
const SESSION_KEY = "luca-token-v1";
const FAMILY_KEY = "luca-family-v1";

const COLORS = ["#52dcb0", "#64b9ff", "#b29aff", "#ff9a85", "#e9c978", "#7ad8e8", "#f39ac7"];
const CATEGORY_ICONS = { Vivienda:"⌂", Alimentación:"✳", Transporte:"↗", Servicios:"ϟ", Salud:"♡", Educación:"▤", Entretenimiento:"♫", Salario:"↙", Freelance:"✧", Otros:"◈", Ahorro:"◎" };
const VIEW_TITLES = { dashboard:"Resumen", budget:"Presupuesto", movements:"Movimientos", bills:"Facturas", insights:"Recomendaciones", goals:"Metas familiares", help:"Ayuda y privacidad" };

let activeFamily = null;
let token = localStorage.getItem(SESSION_KEY) || "";
let state = { movements: [], budgets: [], bills: [], goals: [] };
let modalMode = "movement", editId = null, toastTimer;

const $ = s => document.querySelector(s);
const $$ = s => [...document.querySelectorAll(s)];
const setText = (id, v) => { const el = $("#" + id); if (el) el.textContent = v; };
const esc = s => String(s ?? "").replace(/[&<>"']/g, c => ({ "&":"&amp;", "<":"&lt;", ">":"&gt;", '"':"&quot;", "'":"&#39;" }[c]));
const money = n => new Intl.NumberFormat("es-CO", { style:"currency", currency:"COP", maximumFractionDigits:0 }).format(Number(n) || 0);
const shortMoney = n => { const v = Number(n) || 0; if (v >= 1e6) return "$" + (v / 1e6).toLocaleString("es-CO", { maximumFractionDigits:2 }) + "M"; if (v >= 1e3) return "$" + (v / 1e3).toLocaleString("es-CO", { maximumFractionDigits:0 }) + "k"; return money(v); };
const todayISO = () => new Date().toISOString().slice(0, 10);
const formatDate = s => s ? new Date(s + "T12:00:00").toLocaleDateString("es-CO", { day:"2-digit", month:"short" }).replace(".", "") : "Sin fecha";
const daysUntil = d => { const a = new Date(); a.setHours(0,0,0,0); const b = new Date((d || todayISO()) + "T00:00:00"); return Math.ceil((b - a) / 86400000); };

async function api(path, options = {}) {
  const res = await fetch(`${API_URL}${path}`, {
    ...options,
    headers: {
      "Content-Type": "application/json",
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
      ...(options.headers || {})
    }
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || "Error de conexión con el servidor");
  return data;
}

function showToast(msg) {
  const el = $("#toast");
  el.textContent = msg;
  el.classList.add("show");
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => el.classList.remove("show"), 2700);
}

const currentMonth = () => $("#monthFilter")?.value || todayISO().slice(0, 7);
const monthlyMovements = () => state.movements.filter(m => (m.date || "").startsWith(currentMonth()));
function totals() {
  const ms = monthlyMovements();
  const income = ms.filter(m => m.type === "ingreso").reduce((a, m) => a + Number(m.amount), 0);
  const expenses = ms.filter(m => m.type === "gasto").reduce((a, m) => a + Number(m.amount), 0);
  const budget = state.budgets.reduce((a, b) => a + Number(b.amount), 0);
  return { income, expenses, balance: income - expenses, budget, remaining: budget - expenses, ms };
}

async function syncState() {
  if (!token) return;
  try {
    state = await api("/state");
    renderAll();
  } catch (err) {
    showToast(err.message);
  }
}

function renderAll() {
  renderDashboard(); renderBudget(); renderMovements(); renderBills(); renderInsights(); renderGoals(); populateCategories(); updateFamilyGreeting();
}

function updateFamilyGreeting() {
  if (!activeFamily) return;
  const h = new Date().getHours();
  const g = h >= 5 && h < 12 ? "Buenos días" : h >= 12 && h < 19 ? "Buenas tardes" : "Buenas noches";
  const name = activeFamily.lastNames;
  setText("welcomeHeading", `${g}, familia ${name} ✳`);
  setText("sidebarFamilyName", `Familia ${name}`);
  setText("profileFamilyName", `Familia ${name}`);
  const initials = name.split(/\s+/).filter(Boolean).slice(0, 2).map(x => x[0].toUpperCase()).join("") || "LU";
  const avatar = $(".profile-avatar"); if (avatar) avatar.textContent = initials;
  const totalSaved = state.goals.reduce((a, x) => a + Number(x.saved), 0);
  const totalTarget = state.goals.reduce((a, x) => a + Number(x.target), 0);
  const pct = totalTarget > 0 ? Math.min(100, Math.round(totalSaved / totalTarget * 100)) : 0;
  const bar = $("#sidebarGoalBar"); if (bar) bar.style.width = `${pct}%`;
  setText("sidebarGoalText", `Objetivo de ahorro · ${pct}%`);
}

function renderDashboard() {
  const t = totals(), pending = state.bills.filter(b => b.status === "pendiente").sort((a, b) => a.due.localeCompare(b.due));
  setText("heroBalance", money(t.balance)); setText("heroIncome", money(t.income)); setText("heroExpenses", money(t.expenses));
  setText("metricIncome", money(t.income)); setText("metricExpenses", money(t.expenses)); setText("metricBudget", money(t.expenses));
  setText("budgetSub", `De ${money(t.budget)} planeados`);
  const used = t.budget > 0 ? t.expenses / t.budget * 100 : 0;
  setText("budgetTrend", `${Math.round(used)}% usado`);
  $("#budgetProgress").style.width = `${Math.min(100, Math.max(0, used))}%`;
  setText("metricBills", `${pending.length} factura${pending.length === 1 ? "" : "s"}`);
  setText("billSub", `${money(pending.reduce((a, b) => a + Number(b.amount), 0))} por pagar`);
  setText("billNavCount", pending.length);

  const byCat = {};
  t.ms.filter(m => m.type === "gasto").forEach(m => byCat[m.category] = (byCat[m.category] || 0) + Number(m.amount));
  const sorted = Object.entries(byCat).sort((a, b) => b[1] - a[1]);
  const total = sorted.reduce((a, x) => a + x[1], 0);
  let deg = 0;
  const segments = sorted.map(([, val], i) => { const end = deg + (total ? val / total * 100 : 0); const out = `${COLORS[i % COLORS.length]} ${deg}% ${end}%`; deg = end; return out; });
  $("#donutChart").style.background = segments.length ? `conic-gradient(${segments.join(",")})` : "conic-gradient(#29414e 0 100%)";
  setText("donutTotal", shortMoney(total));
  $("#categoryLegend").innerHTML = sorted.length ? sorted.slice(0, 5).map(([cat, val], i) => `<div class="legend-item"><span class="legend-dot" style="background:${COLORS[i % COLORS.length]}"></span><span class="legend-name">${esc(cat)}</span><span class="legend-value">${money(val)}</span></div>`).join("") : `<p class="subheading">Aún no hay gastos registrados.</p>`;
  $("#upcomingBills").innerHTML = pending.slice(0, 3).map(b => `<div class="upcoming-item"><span class="bill-icon">${CATEGORY_ICONS[b.category] || "▤"}</span><div class="bill-info"><strong>${esc(b.title)}</strong><small>Vence el ${formatDate(b.due)}</small></div><div class="bill-value"><strong>${money(b.amount)}</strong><span class="due-label ${daysUntil(b.due) <= 3 ? "soon" : ""}">${daysUntil(b.due) < 0 ? "Vencida" : daysUntil(b.due) === 0 ? "Vence hoy" : `En ${daysUntil(b.due)} días`}</span></div></div>`).join("") || `<div class="empty-state">¡Todo al día! No hay facturas pendientes.</div>`;
  const recent = [...t.ms].sort((a, b) => b.date.localeCompare(a.date)).slice(0, 5);
  $("#recentMovements").innerHTML = recent.map(m => `<tr><td><div class="movement-name"><span class="movement-icon" style="background:${m.type === "ingreso" ? "#55e0b216" : "#ff9a8517"};color:${m.type === "ingreso" ? "#6be8bc" : "#ffab9a"}">${CATEGORY_ICONS[m.category] || "◈"}</span><div><strong>${esc(m.title)}</strong><small>${m.type === "ingreso" ? "Ingreso" : "Gasto"}</small></div></div></td><td><span class="category-pill">${esc(m.category)}</span></td><td>${formatDate(m.date)}</td><td class="align-right ${m.type === "ingreso" ? "amount-positive" : "amount-negative"}">${m.type === "ingreso" ? "+" : "−"} ${money(m.amount)}</td></tr>`).join("") || `<tr><td colspan="4">Sin movimientos en este periodo.</td></tr>`;
  setText("teaserText", t.balance < 0 ? "Los gastos superan los ingresos registrados. Revisen juntos las prioridades." : used > 85 ? "El presupuesto está cerca de su límite. Una revisión tranquila ayudará a priorizar." : "Una revisión breve cada semana puede ayudar a que toda la familia tenga claras sus prioridades.");
}

function renderBudget() {
  const t = totals();
  setText("budgetTotalLarge", money(t.budget)); setText("budgetSpentLarge", money(t.expenses)); setText("budgetRemainingLarge", money(t.remaining));
  const spent = {}; t.ms.filter(m => m.type === "gasto").forEach(m => spent[m.category] = (spent[m.category] || 0) + Number(m.amount));
  $("#budgetCategories").innerHTML = state.budgets.map((b, i) => {
    const actual = spent[b.category] || 0, pct = b.amount ? actual / b.amount * 100 : 0, over = pct > 100;
    return `<div class="budget-category" data-budget-id="${b.id}"><div class="budget-cat-name"><span class="category-symbol" style="background:${COLORS[i % COLORS.length]}18;color:${COLORS[i % COLORS.length]}">${CATEGORY_ICONS[b.category] || "◈"}</span><div><strong>${esc(b.category)}</strong><small>${over ? "Límite superado" : `${Math.max(0, Math.round(100 - pct))}% disponible`}</small></div></div><div class="budget-bar-area"><div class="budget-bar-top"><span>${money(actual)} gastados</span><span>${Math.round(pct)}%</span></div><div class="budget-bar"><span style="width:${Math.min(100, pct)}%;background:${over ? "#ff8f80" : COLORS[i % COLORS.length]}"></span></div></div><div class="budget-amount"><strong>${money(b.amount)}</strong><small>presupuesto</small></div></div>`;
  }).join("") || `<div class="empty-state">Agrega una categoría para comenzar tu presupuesto.</div>`;
}

function populateCategories() {
  const cats = [...new Set([...state.budgets.map(b => b.category), ...state.movements.map(m => m.category), "Vivienda","Alimentación","Transporte","Servicios","Salud","Educación","Entretenimiento","Otros"])].sort();
  const sel = $("#categoryFilter"); if (!sel) return;
  const prev = sel.value;
  sel.innerHTML = `<option value="all">Todas las categorías</option>` + cats.map(c => `<option value="${esc(c)}">${esc(c)}</option>`).join("");
  sel.value = cats.includes(prev) ? prev : "all";
}

function renderMovements() {
  const ms = [...monthlyMovements()].sort((a, b) => b.date.localeCompare(a.date));
  setText("movementIncome", money(ms.filter(m => m.type === "ingreso").reduce((a, m) => a + Number(m.amount), 0)));
  setText("movementExpenses", money(ms.filter(m => m.type === "gasto").reduce((a, m) => a + Number(m.amount), 0)));
  setText("movementCount", ms.length);
  const q = ($("#movementSearch")?.value || "").toLowerCase(), type = $("#typeFilter")?.value || "all", cat = $("#categoryFilter")?.value || "all";
  const filtered = ms.filter(m => (`${m.title} ${m.description || ""}`).toLowerCase().includes(q) && (type === "all" || m.type === type) && (cat === "all" || m.category === cat));
  $("#allMovements").innerHTML = filtered.map(m => `<tr><td><div class="movement-name"><span class="movement-icon" style="background:${m.type === "ingreso" ? "#55e0b216" : "#ff9a8517"};color:${m.type === "ingreso" ? "#6be8bc" : "#ffab9a"}">${CATEGORY_ICONS[m.category] || "◈"}</span><div><strong>${esc(m.title)}</strong><small>${esc(m.description || "Sin descripción")}</small></div></div></td><td><span class="category-pill">${m.type === "ingreso" ? "Ingreso" : "Gasto"}</span></td><td>${esc(m.category)}</td><td>${formatDate(m.date)}</td><td class="align-right ${m.type === "ingreso" ? "amount-positive" : "amount-negative"}">${m.type === "ingreso" ? "+" : "−"} ${money(m.amount)}</td><td><div class="action-cell"><button class="tiny-action" data-edit-movement="${m.id}">Editar</button><button class="tiny-action delete" data-delete-movement="${m.id}">×</button></div></td></tr>`).join("");
  $("#movementEmpty").classList.toggle("hidden", filtered.length > 0);
}

function renderBills() {
  const pending = state.bills.filter(b => b.status === "pendiente"), paid = state.bills.filter(b => b.status === "pagada");
  setText("pendingAmount", money(pending.reduce((a, b) => a + Number(b.amount), 0)));
  setText("paidCount", `${paid.length} factura${paid.length === 1 ? "" : "s"}`);
  const next = [...pending].sort((a, b) => a.due.localeCompare(b.due))[0];
  setText("nextDue", next ? formatDate(next.due) : "Todo al día");
  setText("nextDueName", next ? next.title : "No hay pagos pendientes");
  const filter = $("#billFilter")?.value || "all";
  const bills = state.bills.filter(b => filter === "all" || b.status === filter).sort((a, b) => a.due.localeCompare(b.due));
  $("#allBills").innerHTML = bills.map(b => `<tr><td><div class="movement-name"><span class="movement-icon" style="background:#b29aff14;color:#c3afff">▤</span><div><strong>${esc(b.title)}</strong><small>${esc(b.category || "Otros")}</small></div></div></td><td>${formatDate(b.due)} ${b.status === "pendiente" && daysUntil(b.due) < 0 ? '<span class="due-label soon">· Vencida</span>' : ""}</td><td><span class="bill-status ${b.status === "pagada" ? "status-paid" : "status-pending"}">${b.status === "pagada" ? "Pagada" : "Pendiente"}</span></td><td class="align-right">${money(b.amount)}</td><td><button class="bill-action ${b.status === "pagada" ? "undo" : ""}" data-toggle-bill="${b.id}">${b.status === "pagada" ? "Desmarcar" : "Marcar pagada"}</button> <button class="tiny-action delete" data-delete-bill="${b.id}">×</button></td></tr>`).join("");
  $("#billEmpty").classList.toggle("hidden", bills.length > 0);
}

function renderInsights() {
  const t = totals(), spent = {}; t.ms.filter(m => m.type === "gasto").forEach(m => spent[m.category] = (spent[m.category] || 0) + Number(m.amount));
  const list = [];
  if (t.balance < 0) list.push({ icon:"↗", color:"#ff9a85", tag:"Balance mensual", title:"Revisen juntos las prioridades", body:`Los gastos superan los ingresos en ${money(Math.abs(t.balance))}.`, action:"Acción sugerida: elijan una prioridad para revisar en familia." });
  if (t.budget > 0 && t.expenses / t.budget > .8) list.push({ icon:"◉", color:"#ffbd7d", tag:"Presupuesto", title:"El presupuesto está cerca del límite", body:`Han registrado ${Math.round(t.expenses / t.budget * 100)}% del presupuesto planeado.`, action:"Acción sugerida: revisen las categorías con saldo disponible." });
  state.budgets.filter(b => (spent[b.category] || 0) > b.amount).forEach(b => list.push({ icon:CATEGORY_ICONS[b.category] || "◈", color:"#ff9a85", tag:"Categoría por revisar", title:`Gasto por encima de ${b.category.toLowerCase()}`, body:`El gasto es ${money(spent[b.category])} frente a ${money(b.amount)} planeados.`, action:"Acción sugerida: acuerden un ajuste realista." }));
  list.push({ icon:"◎", color:"#7cbcff", tag:"Metas compartidas", title:"Conviertan una idea en una meta concreta", body:"Definan juntos cuánto pueden aportar sin descuidar necesidades esenciales.", action:"Acción sugerida: consulten Metas familiares." });
  $("#insightsList").innerHTML = list.map((x, i) => `<article class="insight-card" style="animation-delay:${i * 70}ms"><div class="insight-card-top"><span class="insight-card-icon" style="background:${x.color}18;color:${x.color}">${x.icon}</span><span class="insight-tag">${esc(x.tag)}</span></div><h3>${esc(x.title)}</h3><p>${esc(x.body)}</p><div class="insight-action">${esc(x.action)}</div></article>`).join("");
}

function renderGoals() {
  $("#goalsGrid").innerHTML = state.goals.map(g => {
    const pct = g.target ? Math.min(100, Number(g.saved) / Number(g.target) * 100) : 0;
    return `<article class="goal-card"><div class="goal-icon" style="background:${g.color}19;color:${g.color}">${esc(g.icon || "◎")}</div><h3>${esc(g.title)}</h3><p>Meta familiar compartida</p><div class="goal-numbers"><strong>${money(g.saved)}</strong><span>de ${money(g.target)}</span></div><div class="goal-progress"><span style="width:${pct}%;background:linear-gradient(90deg,${g.color},#a2f5d6)"></span></div><div class="goal-bottom"><span>${Math.round(pct)}% completado</span><strong>${money(Math.max(0, g.target - g.saved))} por ahorrar</strong></div><div class="goal-actions"><button class="tiny-action" data-add-saving="${g.id}">＋ Registrar ahorro</button><button class="tiny-action" data-edit-goal="${g.id}">Editar</button></div></article>`;
  }).join("") || `<div class="empty-state">Todavía no hay metas. ¡Creen la primera!</div>`;
}

function navigate(view) {
  if (!VIEW_TITLES[view]) return;
  $$(".view").forEach(v => v.classList.toggle("active-view", v.id === `view-${view}`));
  $$(".nav-item[data-view]").forEach(b => b.classList.toggle("active", b.dataset.view === view));
  setText("breadcrumbTitle", VIEW_TITLES[view]);
  $("#sidebar").classList.remove("open");
  window.scrollTo({ top: 0, behavior: "smooth" });
}

function openModal(mode, id = null) {
  modalMode = mode; editId = id; let title = "", body = "";
  if (mode === "movement") {
    const it = id ? state.movements.find(x => x.id === id) : null;
    title = it ? "Editar movimiento" : "Nuevo movimiento";
    body = `<div class="field"><label>Tipo</label><select name="type" required><option value="ingreso" ${it?.type === "ingreso" ? "selected" : ""}>Ingreso</option><option value="gasto" ${!it || it.type === "gasto" ? "selected" : ""}>Gasto</option></select></div>
    <div class="field"><label>Valor (COP)</label><input name="amount" type="number" min="1" value="${it?.amount ?? ""}" required></div>
    <div class="field full"><label>Concepto</label><input name="title" maxlength="70" value="${esc(it?.title || "")}" required></div>
    <div class="field"><label>Categoría</label><select name="category">${["Salario","Freelance","Vivienda","Alimentación","Transporte","Servicios","Salud","Educación","Entretenimiento","Otros"].map(c => `<option ${it?.category === c ? "selected" : ""}>${c}</option>`).join("")}</select></div>
    <div class="field"><label>Fecha</label><input name="date" type="date" value="${it?.date || todayISO()}" required></div>
    <div class="field full"><label>Descripción</label><input name="description" maxlength="120" value="${esc(it?.description || "")}"></div>`;
  } else if (mode === "bill") {
    const it = id ? state.bills.find(x => x.id === id) : null;
    title = it ? "Editar factura" : "Añadir factura";
    body = `<div class="field full"><label>Nombre</label><input name="title" maxlength="70" value="${esc(it?.title || "")}" required></div>
    <div class="field"><label>Valor (COP)</label><input name="amount" type="number" min="1" value="${it?.amount ?? ""}" required></div>
    <div class="field"><label>Vencimiento</label><input name="due" type="date" value="${it?.due || todayISO()}" required></div>
    <div class="field"><label>Categoría</label><select name="category">${["Servicios","Vivienda","Alimentación","Transporte","Salud","Educación","Otros"].map(c => `<option ${it?.category === c ? "selected" : ""}>${c}</option>`).join("")}</select></div>
    <div class="field"><label>Estado</label><select name="status"><option value="pendiente" ${it?.status !== "pagada" ? "selected" : ""}>Pendiente</option><option value="pagada" ${it?.status === "pagada" ? "selected" : ""}>Pagada</option></select></div>`;
  } else if (mode === "budget") {
    const it = id ? state.budgets.find(x => x.id === id) : null;
    title = it ? "Ajustar presupuesto" : "Nueva categoría";
    body = `<div class="field full"><label>Categoría</label><select name="category">${["Vivienda","Alimentación","Transporte","Servicios","Salud","Educación","Entretenimiento","Otros"].map(c => `<option ${it?.category === c ? "selected" : ""}>${c}</option>`).join("")}</select></div>
    <div class="field full"><label>Límite mensual (COP)</label><input name="amount" type="number" min="0" step="1000" value="${it?.amount ?? ""}" required></div>`;
  } else if (mode === "goal") {
    const it = id ? state.goals.find(x => x.id === id) : null;
    title = it ? "Editar meta" : "Nueva meta familiar";
    body = `<div class="field full"><label>Nombre</label><input name="title" maxlength="70" value="${esc(it?.title || "")}" required></div>
    <div class="field"><label>Objetivo (COP)</label><input name="target" type="number" min="1" value="${it?.target ?? ""}" required></div>
    <div class="field"><label>Ahorrado (COP)</label><input name="saved" type="number" min="0" value="${it?.saved ?? 0}" required></div>
    <div class="field full"><label>Fecha de revisión</label><input name="deadline" type="date" value="${it?.deadline || "2027-12-31"}"></div>`;
  } else if (mode === "saving") {
    const it = state.goals.find(x => x.id === id);
    title = "Registrar ahorro";
    body = `<div class="field full"><label>Meta</label><input value="${esc(it?.title || "")}" disabled></div>
    <div class="field full"><label>¿Cuánto agregaron? (COP)</label><input name="savingAmount" type="number" min="1" required></div>`;
  }
  setText("modalTitle", title);
  $("#modalFields").innerHTML = body;
  $("#modalBackdrop").classList.remove("hidden");
  document.body.style.overflow = "hidden";
}

function closeModal() { $("#modalBackdrop").classList.add("hidden"); document.body.style.overflow = ""; editId = null; }

$("#entryForm").addEventListener("submit", async e => {
  e.preventDefault();
  const v = Object.fromEntries(new FormData(e.currentTarget).entries());
  try {
    if (modalMode === "movement") {
      const payload = { type: v.type, title: v.title.trim(), category: v.category, date: v.date, amount: Number(v.amount), description: v.description.trim() };
      editId ? await api(`/movements/${editId}`, { method: "PUT", body: JSON.stringify(payload) }) : await api("/movements", { method: "POST", body: JSON.stringify(payload) });
      showToast(editId ? "Movimiento actualizado." : "Movimiento registrado.");
    } else if (modalMode === "bill") {
      const payload = { title: v.title.trim(), amount: Number(v.amount), due: v.due, status: v.status, category: v.category };
      editId ? await api(`/bills/${editId}`, { method: "PUT", body: JSON.stringify(payload) }) : await api("/bills", { method: "POST", body: JSON.stringify(payload) });
      showToast(editId ? "Factura actualizada." : "Factura añadida.");
    } else if (modalMode === "budget") {
      const payload = { category: v.category, amount: Number(v.amount) };
      editId ? await api(`/budgets/${editId}`, { method: "PUT", body: JSON.stringify(payload) }) : await api("/budgets", { method: "POST", body: JSON.stringify(payload) });
      showToast("Presupuesto actualizado.");
    } else if (modalMode === "goal") {
      const payload = { title: v.title.trim(), target: Number(v.target), saved: Number(v.saved), deadline: v.deadline || null, icon: "◎", color: COLORS[state.goals.length % COLORS.length] };
      editId ? await api(`/goals/${editId}`, { method: "PUT", body: JSON.stringify(payload) }) : await api("/goals", { method: "POST", body: JSON.stringify(payload) });
      showToast(editId ? "Meta actualizada." : "Meta creada.");
    } else if (modalMode === "saving") {
      const g = state.goals.find(x => x.id === editId);
      await api(`/goals/${editId}`, { method: "PUT", body: JSON.stringify({ saved: Number(g.saved) + Number(v.savingAmount) }) });
      showToast("¡Ahorro agregado!");
    }
    closeModal();
    await syncState();
  } catch (err) {
    showToast(err.message);
  }
});

function showAuth(mode) {
  const isLogin = mode === "login";
  $("#loginForm").classList.toggle("hidden", !isLogin);
  $("#registerForm").classList.toggle("hidden", isLogin);
  $("#showLogin").classList.toggle("active", isLogin);
  $("#showRegister").classList.toggle("active", !isLogin);
  setText("authTitle", isLogin ? "Qué bueno tenerlos aquí." : "Creen el espacio de su familia.");
  setText("authSubtitle", isLogin ? "Inicien sesión para continuar cuidando las finanzas de su familia." : "Configuren sus datos iniciales en un minuto.");
}

function enterFamily(family, jwtToken) {
  activeFamily = family;
  token = jwtToken;
  localStorage.setItem(SESSION_KEY, token);
  localStorage.setItem(FAMILY_KEY, JSON.stringify(family));
  $("#authScreen").classList.add("auth-hidden");
  document.body.classList.remove("auth-locked");
  syncState();
}

function logoutFamily() {
  activeFamily = null;
  token = "";
  state = { movements: [], budgets: [], bills: [], goals: [] };
  localStorage.removeItem(SESSION_KEY);
  localStorage.removeItem(FAMILY_KEY);
  $("#authScreen").classList.remove("auth-hidden");
  document.body.classList.add("auth-locked");
  showAuth("login");
}

function bindEvents() {
  $$("[data-view]").forEach(b => b.addEventListener("click", () => navigate(b.dataset.view)));
  $$("[data-goto]").forEach(b => b.addEventListener("click", () => navigate(b.dataset.goto)));
  $("#mobileMenu").addEventListener("click", () => $("#sidebar").classList.toggle("open"));
  $("#quickAdd").addEventListener("click", () => openModal("movement"));
  $("#addMovementButton").addEventListener("click", () => openModal("movement"));
  $("#addBillButton").addEventListener("click", () => openModal("bill"));
  $("#addBudgetButton").addEventListener("click", () => openModal("budget"));
  $("#addGoalButton").addEventListener("click", () => openModal("goal"));
  $("#modalClose").addEventListener("click", closeModal);
  $("#modalCancel").addEventListener("click", closeModal);
  $("#modalBackdrop").addEventListener("click", e => { if (e.target === $("#modalBackdrop")) closeModal(); });
  document.addEventListener("keydown", e => { if (e.key === "Escape") closeModal(); });
  $("#monthFilter").addEventListener("change", () => { renderAll(); setText("budgetMonthBadge", $("#monthFilter").selectedOptions[0].textContent); });
  ["movementSearch", "typeFilter", "categoryFilter"].forEach(id => $("#" + id).addEventListener("input", renderMovements));
  $("#billFilter").addEventListener("change", renderBills);
  $("#notificationButton").addEventListener("click", () => navigate("bills"));
  $("#logoutButton").addEventListener("click", logoutFamily);

  $("#allMovements").addEventListener("click", async e => {
    const edit = e.target.closest("[data-edit-movement]"), del = e.target.closest("[data-delete-movement]");
    if (edit) openModal("movement", edit.dataset.editMovement);
    if (del && confirm("¿Eliminar este movimiento?")) { await api(`/movements/${del.dataset.deleteMovement}`, { method: "DELETE" }); showToast("Movimiento eliminado."); syncState(); }
  });

  $("#allBills").addEventListener("click", async e => {
    const toggle = e.target.closest("[data-toggle-bill]"), del = e.target.closest("[data-delete-bill]");
    if (toggle) {
      const b = state.bills.find(x => x.id === toggle.dataset.toggleBill);
      await api(`/bills/${b.id}`, { method: "PUT", body: JSON.stringify({ status: b.status === "pagada" ? "pendiente" : "pagada" }) });
      showToast("Estado actualizado."); syncState();
    }
    if (del && confirm("¿Eliminar esta factura?")) { await api(`/bills/${del.dataset.deleteBill}`, { method: "DELETE" }); showToast("Factura eliminada."); syncState(); }
  });

  $("#budgetCategories").addEventListener("dblclick", e => {
    const row = e.target.closest(".budget-category");
    if (row) openModal("budget", row.dataset.budgetId);
  });

  $("#goalsGrid").addEventListener("click", e => {
    const add = e.target.closest("[data-add-saving]"), edit = e.target.closest("[data-edit-goal]");
    if (add) openModal("saving", add.dataset.addSaving);
    if (edit) openModal("goal", edit.dataset.editGoal);
  });

  $("#newQuestion").addEventListener("click", () => {
    const qs = ["¿Qué gasto podríamos planear mejor el próximo mes?", "¿Qué significa para cada uno sentirse tranquilo con el dinero?", "¿Qué meta pequeña nos gustaría alcanzar juntos?", "¿Cómo podemos repartir las responsabilidades de los pagos de forma justa?"];
    $(".conversation-card h2").textContent = qs[Math.floor(Math.random() * qs.length)];
  });

  $("#exportData").addEventListener("click", () => {
    const blob = new Blob([JSON.stringify(state, null, 2)], { type: "application/json" });
    const a = document.createElement("a"); a.href = URL.createObjectURL(blob); a.download = "luca-respaldo.json"; a.click();
    showToast("Copia exportada.");
  });

  $("#showLogin").addEventListener("click", () => showAuth("login"));
  $("#showRegister").addEventListener("click", () => showAuth("register"));

  $("#loginForm").addEventListener("submit", async e => {
    e.preventDefault();
    try {
      const data = await api("/auth/login", { method: "POST", body: JSON.stringify({ username: $("#loginUser").value, password: $("#loginPassword").value }) });
      enterFamily(data.family, data.token);
    } catch (err) {
      $("#loginError").textContent = err.message;
    }
  });

  $("#registerForm").addEventListener("submit", async e => {
    e.preventDefault();
    const errEl = $("#registerError"); errEl.textContent = "";
    if ($("#registerPassword").value !== $("#registerPasswordConfirm").value) { errEl.textContent = "Las contraseñas no coinciden."; return; }
    try {
      const data = await api("/auth/register", {
        method: "POST",
        body: JSON.stringify({
          lastNames: $("#familyLastNames").value.trim(),
          username: $("#registerUser").value.trim(),
          password: $("#registerPassword").value,
          salary: Number($("#setupSalary").value),
          otherIncome: Number($("#setupOtherIncome").value),
          budgetTotal: Number($("#setupBudget").value),
          savingsGoal: Number($("#setupSavings").value)
        })
      });
      enterFamily(data.family, data.token);
    } catch (err) {
      errEl.textContent = err.message;
    }
  });
}

bindEvents();
const savedFamily = localStorage.getItem(FAMILY_KEY);
if (token && savedFamily) {
  enterFamily(JSON.parse(savedFamily), token);
} else {
  document.body.classList.add("auth-locked");
  showAuth("login");
}