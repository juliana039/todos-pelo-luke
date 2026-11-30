const STORAGE_KEY = "luke-demo-v1";
const RESERVATION_MS = 15 * 60 * 1000;
const PRICE = 10;
const channel = "BroadcastChannel" in window ? new BroadcastChannel("luke-demo") : null;
let selected = new Set();

const $ = (id) => document.getElementById(id);
const seedState = () => ({
  numbers: Object.fromEntries([3,7,14,22,35,41,58,73,88,101,119,133,147,162,178,193].map(n => [n,{status:"sold"}])),
  orders: [], updatedAt: Date.now()
});
function readState(){
  try { const value = JSON.parse(localStorage.getItem(STORAGE_KEY)); return value && value.numbers ? value : seedState(); }
  catch { return seedState(); }
}
function cleanExpired(state){
  const now=Date.now(); let changed=false;
  for(const [n,v] of Object.entries(state.numbers)){if(v.status==="reserved"&&v.expiresAt<=now){delete state.numbers[n];changed=true}}
  state.orders.forEach(o=>{if(o.status==="pending"&&o.expiresAt<=now){o.status="expired";changed=true}});
  if(changed) writeState(state,false); return state;
}
function writeState(state,broadcast=true){state.updatedAt=Date.now();localStorage.setItem(STORAGE_KEY,JSON.stringify(state));if(broadcast&&channel)channel.postMessage("update")}
function money(v){return new Intl.NumberFormat("pt-BR",{style:"currency",currency:"BRL",maximumFractionDigits:0}).format(v)}
function statusFor(n,state){return selected.has(n)?"selected":state.numbers[n]?.status||"available"}
function render(){
  const state=cleanExpired(readState()), grid=$("numberGrid"); grid.innerHTML="";
  for(let n=1;n<=200;n++){const status=statusFor(n,state),b=document.createElement("button");b.type="button";b.className=`number is-${status}`;b.textContent=String(n).padStart(3,"0");b.setAttribute("aria-label",`Número ${n}: ${status}`);b.disabled=status==="sold"||status==="reserved";b.onclick=()=>toggle(n);grid.appendChild(b)}
  const pills=$("selectedPills");pills.innerHTML=selected.size?[...selected].sort((a,b)=>a-b).map(n=>`<span>${String(n).padStart(3,"0")}</span>`).join(""):'<p class="empty">Nenhum número escolhido ainda.</p>';
  $("totalPrice").textContent=money(selected.size*PRICE);$("continueButton").disabled=!selected.size;
  const sold=Object.values(state.numbers).filter(v=>v.status==="sold").length,reserved=Object.values(state.numbers).filter(v=>v.status==="reserved").length;
  $("availabilityText").textContent=`${200-sold-reserved} disponíveis · ${reserved} reservados temporariamente · ${sold} confirmados na simulação`;
  $("confirmedCount").textContent=sold;$("progressText").textContent=`${money(sold*PRICE)} de ${money(9000)}`;$("progressBar").style.width=`${Math.min(100,sold*PRICE/9000*100)}%`;
}
function toggle(n){selected.has(n)?selected.delete(n):selected.add(n);render()}
function randomPick(){
  const qty=Number($("quantity").value),state=cleanExpired(readState());const available=[];
  for(let n=1;n<=200;n++)if(!state.numbers[n]&&!selected.has(n))available.push(n);
  for(let i=0;i<Math.min(qty,available.length);i++){const index=Math.floor(Math.random()*available.length);selected.add(available.splice(index,1)[0])}
  render();toast(`${Math.min(qty,available.length+qty)} número(s) escolhido(s)`)
}
function toast(message){const el=$("toast");el.textContent=message;el.classList.add("show");setTimeout(()=>el.classList.remove("show"),2600)}
function openCheckout(){const nums=[...selected].sort((a,b)=>a-b);$("dialogNumbers").textContent=nums.map(n=>String(n).padStart(3,"0")).join(", ");$("dialogTotal").textContent=money(nums.length*PRICE);$("checkoutDialog").showModal()}
function submitOrder(event){
  event.preventDefault();const form=new FormData(event.currentTarget),state=cleanExpired(readState()),nums=[...selected].sort((a,b)=>a-b);
  if(nums.some(n=>state.numbers[n])){toast("Um número acabou de ser reservado. Escolha novamente.");$("checkoutDialog").close();selected=new Set(nums.filter(n=>!state.numbers[n]));render();return}
  const expiresAt=Date.now()+RESERVATION_MS,id=`DEMO-${Date.now().toString(36).toUpperCase()}`;
  const order={id,name:String(form.get("name")||""),phone:String(form.get("phone")||""),method:form.get("method"),numbers:nums,total:nums.length*PRICE,status:"pending",createdAt:Date.now(),expiresAt,receiptName:form.get("receipt")?.name||null};
  state.orders.unshift(order);nums.forEach(n=>state.numbers[n]={status:"reserved",orderId:id,expiresAt});writeState(state);selected.clear();event.currentTarget.reset();$("checkoutDialog").close();render();toast(`Reserva ${id} criada — apenas demonstração`)
}
$("randomButton").onclick=randomPick;$("clearButton").onclick=()=>{selected.clear();render()};$("continueButton").onclick=openCheckout;$("checkoutForm").addEventListener("submit",submitOrder);
document.querySelectorAll('input[name="method"]').forEach(el=>el.onchange=()=>$("uploadWrap").style.display=el.value==="manual"&&el.checked?"grid":document.querySelector('input[name="method"]:checked').value==="manual"?"grid":"none");
window.addEventListener("storage",render);if(channel)channel.onmessage=render;setInterval(render,30000);render();
