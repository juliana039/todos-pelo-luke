const PRICE = 10;
const TOTAL_NUMBERS = 200;
let selected = new Set();
let numberState = {};
let backendOnline = false;
let numbersLoaded = false;
let toastTimer;
let reservationSubmitting = false;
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
  numbersLoaded = true;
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
  $("availabilityText").textContent = numbersLoaded
    ? `${TOTAL_NUMBERS - sold - reserved} disponíveis · ${reserved} aguardando análise · ${sold} confirmados`
    : "Carregando disponibilidade…";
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
async function copyDonationNumber(event) {
  const button = event.currentTarget;
  const value = button.dataset.copy;
  try {
    if (navigator.clipboard && window.isSecureContext) {
      await navigator.clipboard.writeText(value);
    } else {
      const input = document.createElement("textarea");
      input.value = value;
      input.setAttribute("readonly", "");
      input.style.position = "fixed";
      input.style.opacity = "0";
      document.body.appendChild(input);
      input.select();
      document.execCommand("copy");
      input.remove();
    }
    const hint = button.querySelector("small");
    if (hint) {
      button.classList.add("is-copied");
      hint.innerHTML = 'Copiado <span aria-hidden="true">✓</span>';
      setTimeout(() => {
        button.classList.remove("is-copied");
        hint.innerHTML = 'Toque para copiar <span aria-hidden="true">⧉</span>';
      }, 2200);
    }
    toast("Número copiado: 030.292.722-06");
  } catch {
    toast("Não foi possível copiar. Selecione o número manualmente.");
  }
}
function openCheckout() {
  const numbers = [...selected].sort((a,b)=>a-b);
  $("dialogNumbers").textContent = numbers.map(n => String(n).padStart(3,"0")).join(", ");
  $("dialogTotal").textContent = money(numbers.length * PRICE);
  $("checkoutDialog").showModal();
}
async function submitReservation(event) {
  event.preventDefault();
  event.stopImmediatePropagation();
  if (reservationSubmitting) return;
  if (!backendOnline) return toast("Inicie o servidor do projeto para receber o comprovante.");
  const form = event.currentTarget;
  const button = $("submitReservation"), data = new FormData(form);
  data.set("numbers", JSON.stringify([...selected]));
  reservationSubmitting = true;
  button.disabled = true;
  button.setAttribute("aria-busy", "true");
  button.classList.add("is-loading");
  button.textContent = "Enviando… aguarde";
  $("closeCheckout").disabled = true;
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
      reservationSubmitting = false;
      button.disabled = false;
      button.removeAttribute("aria-busy");
      button.textContent = "Enviar comprovante e reservar";
      button.classList.remove("is-loading", "is-success");
      $("closeCheckout").disabled = false;
    }, 1600);
  } catch (error) {
    toast(error.message);
    await loadNumbers();
    reservationSubmitting = false;
    button.disabled = false;
    button.removeAttribute("aria-busy");
    button.classList.remove("is-loading");
    button.textContent = "Enviar comprovante e reservar";
    $("closeCheckout").disabled = false;
  }
}

$("randomButton").onclick = randomPick;
$("clearButton").onclick = () => { selected.clear(); render(); };
$("continueButton").onclick = openCheckout;
$("copyDonation").onclick = copyDonationNumber;
$("copyPixCheckout").onclick = copyDonationNumber;
$("closeCheckout").onclick = () => { if (!reservationSubmitting) $("checkoutDialog").close(); };
$("checkoutDialog").addEventListener("cancel", event => { if (reservationSubmitting) event.preventDefault(); });
$("checkoutForm").addEventListener("submit", submitReservation);
setInterval(loadNumbers, 30000);
render();
loadNumbers();
