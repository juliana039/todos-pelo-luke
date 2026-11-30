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
  return ({ pending: "Aguardando análise", approved: "Pagamento confirmado", released: "Cancelada · números liberados" })[status] || status;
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
        <div><p class="owner-label">Dono dos números</p><h3>${escapeHtml(order.name)}</h3><p>Reserva: ${escapeHtml(order.id)}</p><p>Enviada em: ${new Date(order.createdAt).toLocaleString("pt-BR")}</p><p><strong>WhatsApp:</strong> ${escapeHtml(order.phone || "não informado")}</p></div>
        <div><p class="owner-label">Número(s) da pessoa</p><div class="order-numbers">${order.numbers.map(number => `<span>${String(number).padStart(3,"0")}</span>`).join("")}</div></div>
        <div><strong>${money(order.total)}</strong><p class="status ${order.status}">${statusLabel(order.status)}</p><p>E-mail: ${escapeHtml(order.emailStatus || "pendente")}</p></div>
        <div class="actions">
          ${order.receiptAvailable ? `<a class="receipt" href="api/admin/orders/${encodeURIComponent(order.id)}/receipt" target="_blank">Ver comprovante</a>` : ""}
          ${order.status === "pending" ? `<button class="approve" data-action="approve" data-id="${escapeHtml(order.id)}">Confirmar pagamento</button><button class="release" data-action="release" data-id="${escapeHtml(order.id)}">Cancelar reserva</button>` : ""}
          ${order.status === "approved" ? `<button class="release" data-action="release" data-id="${escapeHtml(order.id)}">Cancelar confirmação e liberar</button>` : ""}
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
  if (action === "approve" && !window.confirm("Confirmar que o pagamento foi recebido e marcar os números como confirmados?")) return;
  if (action === "release" && !window.confirm("Cancelar esta reserva, liberar os números e apagar o comprovante?")) return;
  const labels = { approve: "Pagamento confirmado e números atribuídos à pessoa.", release: "Reserva cancelada, números liberados e comprovante removido.", "resend-email": "Tentativa de e-mail concluída." };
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
$("testEmailButton").onclick = async event => {
  const button = event.currentTarget;
  if (button.disabled) return;
  button.disabled = true;
  const originalLabel = button.textContent;
  button.textContent = "Enviando…";
  try {
    await api("api/admin/test-email", { method: "POST" });
    button.textContent = "E-mail enviado";
    toast("E-mail de teste enviado para os dois endereços.");
  } catch (error) {
    button.textContent = "Tentar novamente";
    toast(error.message);
  } finally {
    window.setTimeout(() => { button.disabled = false; if (button.textContent === "E-mail enviado") button.textContent = originalLabel; }, 2500);
  }
};
loadOrders();
