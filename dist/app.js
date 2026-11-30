const PRICE = 10;
const TOTAL_NUMBERS = 200;
let selected = new Set();
let numberState = {};
let backendOnline = false;
let toastTimer;
const $ = id => document.getElementById(id);
const money = value => new Intl.NumberFormat("pt-BR", { style: "currency", currency: "BRL", maximumFractionDigits: 0 }).format(value);

async function api(url, options = {}) {
  const response = await fetch(url, options);
  const contentType = response.headers.get("content-type") || "";
  const body = contentType.includes("application/json") ? await response.json() : {};
  if (!response.ok) throw new Error(body.error || "Não foi possível concluir a operação.");
  return body;
}
async function loadNumbers() {
  try {
    const data = await api("api/numbers");
    numberState = data.numbers || {};
    backendOnline = true;
    $("serverStatus").textContent = "O comprovante será enviado e analisado pela administradora.";
  } catch {
    backendOnline = false;
    numberState = {};
    $("serverStatus").textContent = "Prévia visual: execute o servidor do projeto para enviar comprovantes.";
  }
  render();
}
function statusFor(number) { return selected.has(number) ? "selected" : numberState[number] || "available"; }
function render() {
  const grid = $("numberGrid"); grid.innerHTML = "";
  for (let number = 1; number <= TOTAL_NUMBERS; number++) {
    const status = statusFor(number), button = document.createElement("button");
    button.type = "button"; button.className = `number is-${status}`;
    button.textContent = String(number).padStart(3, "0");
    button.setAttribute("aria-label", `Número ${number}: ${status}`);
    button.disabled = status === "sold" || status === "reserved";
    button.onclick = () => { selected.has(number) ? selected.delete(number) : selected.add(number); render(); };
    grid.appendChild(button);
  }
  $("selectedPills").innerHTML = selected.size
    ? [...selected].sort((a,b)=>a-b).map(n => `<span>${String(n).padStart(3,"0")}</span>`).join("")
    : '<p class="empty">Nenhum número escolhido ainda.</p>';
  $("totalPrice").textContent = money(selected.size * PRICE);
  $("continueButton").disabled = !selected.size;
  const sold = Object.values(numberState).filter(value => value === "sold").length;
  const reserved = Object.values(numberState).filter(value => value === "reserved").length;
  $("availabilityText").textContent = `${TOTAL_NUMBERS - sold - reserved} disponíveis · ${reserved} aguardando análise · ${sold} confirmados`;
  $("confirmedCount").textContent = sold;
  $("progressText").textContent = `${money(sold * PRICE)} de ${money(9000)}`;
  $("progressBar").style.width = `${Math.min(100, sold * PRICE / 9000 * 100)}%`;
}
function randomPick() {
  const quantity = Number($("quantity").value), available = [];
  for (let n = 1; n <= TOTAL_NUMBERS; n++) if (!numberState[n] && !selected.has(n)) available.push(n);
  const amount = Math.min(quantity, available.length);
  for (let i = 0; i < amount; i++) selected.add(available.splice(Math.floor(Math.random() * available.length), 1)[0]);
  render(); toast(`${amount} número(s) escolhido(s)`);
}
function toast(message) {
  const element = $("toast"); element.textContent = message; element.classList.add("show");
  if (element.showPopover && !element.matches(":popover-open")) element.showPopover();
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => {
    element.classList.remove("show");
    if (element.hidePopover && element.matches(":popover-open")) element.hidePopover();
  }, 3200);
}
function openCheckout() {
  const numbers = [...selected].sort((a,b)=>a-b);
  $("dialogNumbers").textContent = numbers.map(n => String(n).padStart(3,"0")).join(", ");
  $("dialogTotal").textContent = money(numbers.length * PRICE);
  $("checkoutDialog").showModal();
}
async function submitReservation(event) {
  event.preventDefault();
  if (!backendOnline) return toast("Inicie o servidor do projeto para receber o comprovante.");
  const form = event.currentTarget;
  const button = $("submitReservation"), data = new FormData(form);
  data.set("numbers", JSON.stringify([...selected]));
  button.disabled = true; button.textContent = "Enviando…";
  try {
    const result = await api("api/reservations", { method: "POST", body: data });
    selected.clear();
    await loadNumbers();
    const emailNote = result.order.emailStatus === "sent" ? " O aviso foi enviado por e-mail." : " A administradora já pode conferir no painel.";
    button.textContent = "Enviado ✓";
    button.classList.add("is-success");
    toast(`Reserva ${result.order.id} recebida.${emailNote}`);
    setTimeout(() => {
      form.reset();
      $("checkoutDialog").close();
      button.disabled = false;
      button.textContent = "Enviar comprovante e reservar";
      button.classList.remove("is-success");
    }, 1600);
  } catch (error) {
    toast(error.message);
    await loadNumbers();
    button.disabled = false;
    button.textContent = "Enviar comprovante e reservar";
  }
}

$("randomButton").onclick = randomPick;
$("clearButton").onclick = () => { selected.clear(); render(); };
$("continueButton").onclick = openCheckout;
$("checkoutForm").addEventListener("submit", submitReservation);
setInterval(loadNumbers, 30000);
loadNumbers();
