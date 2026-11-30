const $ = id => document.getElementById(id);
const money = value => new Intl.NumberFormat("pt-BR", { style: "currency", currency: "BRL", maximumFractionDigits: 0 }).format(value);
const escapeHtml = value => String(value).replace(/[&<>'"]/g, char => ({"&":"&amp;","<":"&lt;",">":"&gt;","'":"&#39;",'"':"&quot;"})[char]);

async function api(url, options = {}) {
  const response = await fetch(url, { ...options, headers: { "Content-Type": "application/json", ...(options.headers || {}) } });
  const body = await response.json().catch(() => ({}));
  if (!response.ok) throw Object.assign(new Error(body.error || "Não foi possível concluir."), { status: response.status });
  return body;
}
function toast(message) {
  const element = $("toast"); element.textContent = message; element.classList.add("show");
  setTimeout(() => element.classList.remove("show"), 2800);
}
function statusLabel(status) {
  return ({ pending: "Aguardando análise", approved: "Confirmado", released: "Liberado" })[status] || status;
}
async function loadOrders() {
  try {
    const data = await api("api/admin/orders");
    $("loginView").classList.add("hidden"); $("dashboardView").classList.remove("hidden");
    $("emailWarning").classList.toggle("hidden", data.emailConfigured);
    const sold = data.orders.filter(order => order.status === "approved").reduce((sum, order) => sum + order.numbers.length, 0);
    const pending = data.orders.filter(order => order.status === "pending").length;
    $("metricAmount").textContent = money(sold * 10); $("metricSold").textContent = sold; $("metricPending").textContent = pending;
    $("orderList").innerHTML = data.orders.length ? data.orders.map(order => `
      <article class="order">
        <div><h3>${escapeHtml(order.name)}</h3><p>${escapeHtml(order.id)} · ${new Date(order.createdAt).toLocaleString("pt-BR")}</p><p>WhatsApp: ${escapeHtml(order.phone || "não informado")}</p></div>
        <div class="order-numbers">${order.numbers.map(number => `<span>${String(number).padStart(3,"0")}</span>`).join("")}</div>
        <div><strong>${money(order.total)}</strong><p class="status ${order.status}">${statusLabel(order.status)}</p><p>E-mail: ${escapeHtml(order.emailStatus || "pendente")}</p></div>
        <div class="actions">
          ${order.receiptAvailable ? `<a class="receipt" href="api/admin/orders/${encodeURIComponent(order.id)}/receipt" target="_blank">Ver comprovante</a>` : ""}
          ${order.status === "pending" ? `<button class="approve" data-action="approve" data-id="${escapeHtml(order.id)}">Aprovar</button><button class="release" data-action="release" data-id="${escapeHtml(order.id)}">Liberar</button>` : ""}
          ${order.receiptAvailable && order.emailStatus !== "sent" ? `<button class="resend" data-action="resend-email" data-id="${escapeHtml(order.id)}">Reenviar e-mail</button>` : ""}
        </div>
      </article>`).join("") : '<div class="empty-admin">Nenhuma reserva recebida ainda.</div>';
    document.querySelectorAll("[data-action]").forEach(button => button.onclick = () => act(button.dataset.id, button.dataset.action));
  } catch (error) {
    if (error.status === 401) { $("loginView").classList.remove("hidden"); $("dashboardView").classList.add("hidden"); }
    else { $("loginError").textContent = "Servidor acadêmico não conectado."; }
  }
}
async function act(id, action) {
  const labels = { approve: "Reserva aprovada.", release: "Números liberados e comprovante removido.", "resend-email": "Tentativa de e-mail concluída." };
  try { await api(`api/admin/orders/${encodeURIComponent(id)}/${action}`, { method: "POST" }); toast(labels[action]); await loadOrders(); }
  catch (error) { toast(error.message); }
}
$("loginForm").addEventListener("submit", async event => {
  event.preventDefault(); $("loginError").textContent = "";
  const form = event.currentTarget;
  try {
    await api("api/admin/login", { method: "POST", body: JSON.stringify({ password: new FormData(form).get("password") }) });
    form.reset(); await loadOrders();
  } catch (error) { $("loginError").textContent = error.message; }
});
$("logoutButton").onclick = async () => { await api("api/admin/logout", { method: "POST" }).catch(() => {}); await loadOrders(); };
loadOrders();
