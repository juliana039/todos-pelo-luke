import "dotenv/config";
import crypto from "node:crypto";
import fs from "node:fs/promises";
import path from "node:path";
import { Readable } from "node:stream";
import { fileURLToPath } from "node:url";
import express from "express";
import cookieSession from "cookie-session";
import helmet from "helmet";
import multer from "multer";
import nodemailer from "nodemailer";
import { createClient } from "@supabase/supabase-js";
import { BlobPreconditionFailedError, del, get, list, put } from "@vercel/blob";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(__dirname, "..");
const dataDir = path.join(root, "data");
const receiptDir = path.join(dataDir, "receipts");
const storePath = path.join(dataDir, "store.json");
const distDir = path.join(root, "dist");
const blobStorePath = "data/store.json";
const blobVersionPrefix = "data/store-versions/";
const blobEnabled = Boolean(process.env.BLOB_READ_WRITE_TOKEN);
const supabaseEnabled = Boolean(process.env.SUPABASE_URL && process.env.SUPABASE_PUBLISHABLE_KEY && process.env.LUKE_BACKEND_SECRET);
const supabase = supabaseEnabled ? createClient(process.env.SUPABASE_URL, process.env.SUPABASE_PUBLISHABLE_KEY, {
  auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
  global: { headers: { "x-luke-backend-key": process.env.LUKE_BACKEND_SECRET } }
}) : null;
const port = Number(process.env.PORT || 4173);
const price = 10;
const reservationMs = 24 * 60 * 60 * 1000;

if (!supabaseEnabled && !blobEnabled) await fs.mkdir(receiptDir, { recursive: true });

async function supabaseRpc(name, args = {}) {
  const { data, error } = await supabase.rpc(name, { p_secret: process.env.LUKE_BACKEND_SECRET, ...args });
  if (error) throw new Error(`Supabase: ${error.message}`);
  return data;
}
function dbOrderToOrder(row) {
  return {
    id: row.id,
    name: row.name,
    phone: row.phone || "",
    numbers: row.numbers || [],
    total: Number(row.total || 0),
    status: row.status,
    createdAt: row.created_at,
    expiresAt: row.expires_at,
    reviewedAt: row.reviewed_at,
    receiptPath: row.receipt_path,
    receiptStorage: row.receipt_path ? "supabase" : null,
    receiptOriginalName: row.receipt_original_name,
    receiptMime: row.receipt_mime,
    receiptRemovedAt: row.receipt_removed_at,
    emailStatus: row.email_status,
    emailError: row.email_error
  };
}

const blankStore = () => ({ orders: [], updatedAt: new Date().toISOString() });
async function latestBlobVersion() {
  let cursor;
  let latest = null;
  do {
    const page = await list({
      prefix: blobVersionPrefix,
      limit: 1000,
      ...(cursor ? { cursor } : {})
    });
    for (const blob of page.blobs) {
      const match = blob.pathname.match(/\/([0-9]{12})\.json$/);
      if (!match) continue;
      const version = Number(match[1]);
      if (!latest || version > latest.version) latest = { blob, version };
    }
    cursor = page.hasMore ? page.cursor : undefined;
  } while (cursor);
  return latest;
}
async function readStoreSnapshot() {
  if (supabaseEnabled) {
    const orders = await supabaseRpc("luke_admin_orders");
    return { store: { orders: (orders || []).map(dbOrderToOrder), updatedAt: new Date().toISOString() }, version: null };
  }
  if (blobEnabled) {
    // Version files are immutable. Creating version N+1 without overwrite acts
    // as an atomic compare-and-swap when concurrent requests use the same N.
    const latest = await latestBlobVersion();
    const pathname = latest?.blob.pathname || blobStorePath;
    let result = null;
    for (let attempt = 0; attempt < (latest ? 5 : 1); attempt++) {
      result = await get(pathname, { access: "private", useCache: false });
      if (result?.statusCode === 200) break;
      await new Promise(resolve => setTimeout(resolve, 50 * (attempt + 1)));
    }
    if (latest && (!result || result.statusCode !== 200)) {
      throw Object.assign(new Error("Os dados da campanha estão sendo atualizados. Tente novamente em instantes."), { status: 503 });
    }
    if (!result || result.statusCode !== 200) return { store: blankStore(), version: latest?.version || 0 };
    const store = JSON.parse(await new Response(result.stream).text());
    return { store, version: latest?.version || 0 };
  }
  try { return { store: JSON.parse(await fs.readFile(storePath, "utf8")), version: null }; }
  catch (error) {
    if (error.code !== "ENOENT") throw error;
    const initial = blankStore();
    await writeStore(initial, null);
    return { store: initial, version: null };
  }
}
async function readStore() {
  const snapshot = await readStoreSnapshot();
  return snapshot.store || snapshot;
}
async function writeStore(store, version = null) {
  store.updatedAt = new Date().toISOString();
  if (blobEnabled) {
    const nextVersion = Number(version || 0) + 1;
    const pathname = `${blobVersionPrefix}${String(nextVersion).padStart(12, "0")}.json`;
    await put(pathname, JSON.stringify(store, null, 2), {
      access: "private",
      addRandomSuffix: false,
      allowOverwrite: false,
      cacheControlMaxAge: 31536000
    });
    return;
  }
  const temp = `${storePath}.tmp`;
  await fs.writeFile(temp, JSON.stringify(store, null, 2), "utf8");
  await fs.rename(temp, storePath);
}
let mutationQueue = Promise.resolve();
function mutateStore(mutator) {
  if (supabaseEnabled) throw new Error("Use uma operação transacional do Supabase para alterar reservas.");
  if (blobEnabled) return mutateBlobStore(mutator);
  const job = mutationQueue.then(async () => {
    const { store } = await readStoreSnapshot();
    const result = await mutator(store);
    await writeStore(store);
    return result;
  });
  mutationQueue = job.catch(() => {});
  return job;
}
async function mutateBlobStore(mutator) {
  const isPreconditionFailure = error =>
    error instanceof BlobPreconditionFailedError ||
    error?.name === "BlobPreconditionFailedError" ||
    /precondition failed|etag mismatch/i.test(String(error?.message || ""));

  for (let attempt = 0; attempt < 7; attempt++) {
    const { store, version } = await readStoreSnapshot();
    const result = await mutator(store);
    try {
      await writeStore(store, version);
      return result;
    } catch (error) {
      if (!isPreconditionFailure(error)) throw error;
      if (attempt === 6) {
        throw Object.assign(new Error("Outra reserva foi atualizada ao mesmo tempo. Aguarde um instante e tente enviar novamente."), { status: 503 });
      }
      const delay = Math.min(75 * (2 ** attempt), 750) + Math.floor(Math.random() * 75);
      await new Promise(resolve => setTimeout(resolve, delay));
    }
  }
}

async function storeReceipt(file) {
  const extension = path.extname(file.originalname).toLowerCase();
  const pathname = `receipts/${crypto.randomUUID()}${extension}`;
  if (supabaseEnabled) {
    const { error } = await supabase.storage.from("luke-receipts").upload(pathname, file.buffer, {
      contentType: file.mimetype,
      cacheControl: "0",
      upsert: false
    });
    if (error) throw new Error(`Supabase Storage: ${error.message}`);
    return pathname;
  }
  if (blobEnabled) {
    const blob = await put(pathname, file.buffer, { access: "private", addRandomSuffix: false });
    return blob.pathname;
  }
  const localPath = path.join(receiptDir, path.basename(pathname));
  await fs.writeFile(localPath, file.buffer);
  return localPath;
}
async function readReceipt(order) {
  if (!order.receiptPath) return null;
  if (order.receiptStorage === "supabase") {
    const { data, error } = await supabase.storage.from("luke-receipts").download(order.receiptPath);
    if (error || !data) return null;
    return { stream: null, buffer: async () => Buffer.from(await data.arrayBuffer()) };
  }
  if (order.receiptStorage === "blob") {
    const result = await get(order.receiptPath, { access: "private" });
    if (!result || result.statusCode !== 200) return null;
    return { stream: result.stream, buffer: async () => Buffer.from(await new Response(result.stream).arrayBuffer()) };
  }
  return { stream: null, buffer: () => fs.readFile(order.receiptPath) };
}
async function removeReceipt(order) {
  if (!order.receiptPath) return;
  if (order.receiptStorage === "supabase") {
    const { error } = await supabase.storage.from("luke-receipts").remove([order.receiptPath]);
    if (error) throw new Error(`Supabase Storage: ${error.message}`);
  } else if (order.receiptStorage === "blob") await del(order.receiptPath);
  else await fs.unlink(order.receiptPath).catch(() => {});
}

function numberMap(store) {
  const now = Date.now();
  const map = {};
  for (const order of store.orders) {
    if (order.status === "approved") order.numbers.forEach(n => map[n] = "sold");
    if (order.status === "pending" && new Date(order.expiresAt).getTime() > now) order.numbers.forEach(n => map[n] = "reserved");
  }
  return map;
}
function safeOrder(order) {
  const { receiptPath, ...safe } = order;
  return { ...safe, receiptAvailable: Boolean(receiptPath) };
}
function adminOnly(req, res, next) {
  if (!req.session.admin) return res.status(401).json({ error: "Acesso administrativo necessário." });
  next();
}
function adminRecipients() {
  return String(process.env.ADMIN_EMAIL || "")
    .split(/[;,\n]/)
    .map(email => email.trim())
    .filter(Boolean);
}
function configuredEmail() {
  return Boolean(process.env.SMTP_HOST && process.env.SMTP_USER && process.env.SMTP_PASS && adminRecipients().length);
}
function mailTransport() {
  return nodemailer.createTransport({
    host: process.env.SMTP_HOST,
    port: Number(process.env.SMTP_PORT || 587),
    secure: String(process.env.SMTP_SECURE).toLowerCase() === "true",
    connectionTimeout: 8000,
    greetingTimeout: 5000,
    socketTimeout: 10000,
    auth: { user: process.env.SMTP_USER, pass: process.env.SMTP_PASS }
  });
}
async function emailOrder(order, suppliedReceipt = null) {
  if (!configuredEmail()) return { status: "not_configured", error: "SMTP não configurado" };
  try {
    const receipt = suppliedReceipt || await readReceipt(order);
    if (!receipt) throw new Error("Comprovante não encontrado");
    const content = Buffer.isBuffer(receipt) ? receipt : await receipt.buffer();
    const formattedNumbers = order.numbers.map(number => String(number).padStart(3, "0")).join(", ");
    await mailTransport().sendMail({
      from: process.env.SMTP_FROM || process.env.SMTP_USER,
      to: adminRecipients(),
      subject: `Comprovante de ${order.name} — números ${formattedNumbers}`,
      text: [
        "Um novo comprovante foi recebido no projeto Todos pelo Luke.",
        "",
        `Reserva: ${order.id}`,
        `Nome da pessoa: ${order.name}`,
        `WhatsApp: ${order.phone || "Não informado"}`,
        `NÚMEROS ESCOLHIDOS: ${formattedNumbers}`,
        `Total informado: R$ ${order.total.toFixed(2).replace(".", ",")}`,
        "",
        "O comprovante está anexado a este e-mail.",
        "Entre no painel administrativo para conferir e aprovar ou liberar os números."
      ].join("\n"),
      attachments: [{ filename: order.receiptOriginalName, content, contentType: order.receiptMime }]
    });
    return { status: "sent", error: null };
  } catch (error) {
    return { status: "failed", error: error.message.slice(0, 300) };
  }
}

async function sendTestEmail() {
  if (!configuredEmail()) return { status: "not_configured", error: "O envio de e-mail ainda não está configurado." };
  try {
    await mailTransport().sendMail({
      from: process.env.SMTP_FROM || process.env.SMTP_USER,
      to: adminRecipients(),
      subject: "Teste de e-mail — Todos pelo Luke",
      text: [
        "Este é um e-mail de teste do projeto acadêmico Todos pelo Luke.",
        "",
        "O envio de notificações do site está conectado.",
        "Nenhum comprovante ou dado de participante foi incluído neste teste.",
        "",
        "Quando uma reserva real for enviada, o e-mail informará o nome, o WhatsApp (se preenchido), os números escolhidos e levará o comprovante em anexo."
      ].join("\n")
    });
    return { status: "sent", error: null };
  } catch (error) {
    return { status: "failed", error: error.message.slice(0, 300) };
  }
}

const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 8 * 1024 * 1024, files: 1 },
  fileFilter: (_req, file, cb) => {
    const allowed = new Set(["image/jpeg", "image/png", "application/pdf"]);
    const allowedExtensions = new Set([".jpg", ".jpeg", ".png", ".pdf"]);
    const accepted = allowed.has(file.mimetype) && allowedExtensions.has(path.extname(file.originalname).toLowerCase());
    cb(accepted ? null : new Error("Envie JPG, PNG ou PDF."), accepted);
  }
});

const app = express();
if (process.env.VERCEL === "1") app.set("trust proxy", 1);
app.use(helmet({ contentSecurityPolicy: false }));
app.use(express.json({ limit: "100kb" }));
app.use(cookieSession({
  name: "luke_admin",
  keys: [process.env.SESSION_SECRET || crypto.randomBytes(32).toString("hex")],
  httpOnly: true,
  sameSite: "strict",
  secure: process.env.VERCEL === "1",
  maxAge: 8 * 60 * 60 * 1000
}));

app.get("/api/health", (_req, res) => res.json({ ok: true, emailConfigured: configuredEmail(), storage: supabaseEnabled ? "supabase" : blobEnabled ? "vercel-blob" : "local" }));
app.get("/admin", (_req, res) => res.sendFile(path.join(distDir, "admin.html")));
app.get("/api/numbers", async (_req, res, next) => {
  try { res.json({ numbers: numberMap(await readStore()), price, reservationHours: 24 }); }
  catch (error) { next(error); }
});

app.post("/api/reservations", upload.single("receipt"), async (req, res, next) => {
  let receiptPath = null;
  let saved = false;
  try {
    if (!req.file) return res.status(400).json({ error: "O comprovante é obrigatório." });
    const numbers = JSON.parse(req.body.numbers || "[]").map(Number);
    const unique = [...new Set(numbers)].sort((a, b) => a - b);
    const name = String(req.body.name || "").trim();
    const phone = String(req.body.phone || "").trim();
    if (!name || !unique.length || unique.length > 20 || unique.some(n => !Number.isInteger(n) || n < 1 || n > 200)) {
      return res.status(400).json({ error: "Revise o nome e os números escolhidos." });
    }
    receiptPath = await storeReceipt(req.file);
    let order;
    if (supabaseEnabled) {
      try {
        order = dbOrderToOrder(await supabaseRpc("luke_create_order", {
          p_id: `LUK-${Date.now().toString(36).toUpperCase()}`,
          p_name: name,
          p_phone: phone,
          p_numbers: unique,
          p_total: unique.length * price,
          p_receipt_path: receiptPath,
          p_receipt_original_name: req.file.originalname,
          p_receipt_mime: req.file.mimetype
        }));
      } catch (error) {
        if (/number_unavailable/i.test(error.message)) throw Object.assign(new Error("Um dos números já foi reservado."), { status: 409 });
        throw error;
      }
    } else {
      order = await mutateStore(async store => {
        const occupied = numberMap(store);
        if (unique.some(n => occupied[n])) throw Object.assign(new Error("Um dos números já foi reservado."), { status: 409 });
        const createdAt = new Date();
        const item = {
          id: `LUK-${Date.now().toString(36).toUpperCase()}`,
          name, phone, numbers: unique, total: unique.length * price,
          status: "pending", createdAt: createdAt.toISOString(),
          expiresAt: new Date(createdAt.getTime() + reservationMs).toISOString(),
          receiptPath, receiptStorage: blobEnabled ? "blob" : "local", receiptOriginalName: req.file.originalname,
          receiptMime: req.file.mimetype, emailStatus: "pending", emailError: null
        };
        store.orders.unshift(item);
        return item;
      });
    }
    saved = true;
    const email = await emailOrder(order, req.file.buffer);
    if (supabaseEnabled) await supabaseRpc("luke_update_email", { p_id: order.id, p_email_status: email.status, p_email_error: email.error });
    else await mutateStore(async store => {
      const savedOrder = store.orders.find(item => item.id === order.id);
      if (savedOrder) { savedOrder.emailStatus = email.status; savedOrder.emailError = email.error; }
    });
    res.status(201).json({ order: safeOrder({ ...order, emailStatus: email.status, emailError: email.error }) });
  } catch (error) {
    if (receiptPath && !saved) await removeReceipt({ receiptPath, receiptStorage: supabaseEnabled ? "supabase" : blobEnabled ? "blob" : "local" }).catch(() => {});
    next(error);
  }
});

app.post("/api/admin/login", (req, res) => {
  if (!process.env.ADMIN_PASSWORD) return res.status(503).json({ error: "Defina ADMIN_PASSWORD no arquivo .env." });
  const supplied = Buffer.from(String(req.body.password || ""));
  const expected = Buffer.from(process.env.ADMIN_PASSWORD);
  if (supplied.length !== expected.length || !crypto.timingSafeEqual(supplied, expected)) return res.status(401).json({ error: "Senha incorreta." });
  req.session.admin = true;
  res.json({ ok: true });
});
app.post("/api/admin/logout", adminOnly, (req, res) => { req.session = null; res.json({ ok: true }); });
app.get("/api/admin/orders", adminOnly, async (_req, res, next) => {
  try { res.json({ orders: (await readStore()).orders.map(safeOrder), emailConfigured: configuredEmail() }); }
  catch (error) { next(error); }
});
app.post("/api/admin/test-email", adminOnly, async (_req, res, next) => {
  try {
    const email = await sendTestEmail();
    if (email.status !== "sent") return res.status(email.status === "not_configured" ? 503 : 502).json({ error: email.error });
    res.json({ status: "sent" });
  } catch (error) { next(error); }
});
app.get("/api/admin/orders/:id/receipt", adminOnly, async (req, res, next) => {
  try {
    const order = (await readStore()).orders.find(item => item.id === req.params.id);
    if (!order?.receiptPath) return res.status(404).json({ error: "Comprovante não encontrado." });
    if (order.receiptStorage === "blob") {
      const receipt = await readReceipt(order);
      if (!receipt?.stream) return res.status(404).json({ error: "Comprovante não encontrado." });
      res.set({ "Content-Type": order.receiptMime, "Cache-Control": "private, no-store", "X-Content-Type-Options": "nosniff" });
      Readable.fromWeb(receipt.stream).pipe(res);
    } else if (order.receiptStorage === "supabase") {
      const receipt = await readReceipt(order);
      if (!receipt) return res.status(404).json({ error: "Comprovante não encontrado." });
      res.set({ "Content-Type": order.receiptMime, "Cache-Control": "private, no-store", "X-Content-Type-Options": "nosniff" });
      res.send(await receipt.buffer());
    } else res.type(order.receiptMime).sendFile(path.resolve(order.receiptPath));
  } catch (error) { next(error); }
});
app.post("/api/admin/orders/:id/approve", adminOnly, async (req, res, next) => {
  try {
    const order = supabaseEnabled ? dbOrderToOrder(await supabaseRpc("luke_approve_order", { p_id: req.params.id })) : await mutateStore(async store => {
      const item = store.orders.find(order => order.id === req.params.id);
      if (!item) throw Object.assign(new Error("Reserva não encontrada."), { status: 404 });
      if (item.status !== "pending") throw Object.assign(new Error("A reserva já foi processada."), { status: 409 });
      item.status = "approved"; item.reviewedAt = new Date().toISOString();
      return safeOrder(item);
    });
    res.json({ order });
  } catch (error) { next(error); }
});
app.post("/api/admin/orders/:id/release", adminOnly, async (req, res, next) => {
  try {
    let receiptToRemove;
    let order;
    if (supabaseEnabled) {
      const current = (await readStore()).orders.find(item => item.id === req.params.id);
      if (!current) return res.status(404).json({ error: "Reserva não encontrada." });
      receiptToRemove = { receiptPath: current.receiptPath, receiptStorage: current.receiptStorage };
      order = dbOrderToOrder(await supabaseRpc("luke_release_order", { p_id: req.params.id }));
    } else order = await mutateStore(async store => {
      const item = store.orders.find(order => order.id === req.params.id);
      if (!item) throw Object.assign(new Error("Reserva não encontrada."), { status: 404 });
      receiptToRemove = { receiptPath: item.receiptPath, receiptStorage: item.receiptStorage };
      item.status = "released"; item.reviewedAt = new Date().toISOString();
      item.receiptPath = null; item.receiptRemovedAt = new Date().toISOString();
      return safeOrder(item);
    });
    await removeReceipt(receiptToRemove).catch(() => {});
    res.json({ order });
  } catch (error) { next(error); }
});
app.post("/api/admin/orders/:id/resend-email", adminOnly, async (req, res, next) => {
  try {
    const order = (await readStore()).orders.find(item => item.id === req.params.id);
    if (!order) return res.status(404).json({ error: "Reserva não encontrada." });
    const email = await emailOrder(order);
    if (supabaseEnabled) await supabaseRpc("luke_update_email", { p_id: order.id, p_email_status: email.status, p_email_error: email.error });
    else await mutateStore(async store => {
      const savedOrder = store.orders.find(item => item.id === order.id);
      savedOrder.emailStatus = email.status; savedOrder.emailError = email.error;
    });
    res.json({ emailStatus: email.status, emailError: email.error });
  } catch (error) { next(error); }
});

app.use(express.static(distDir));
app.use((error, _req, res, _next) => {
  console.error(error);
  res.status(error.status || 500).json({ error: error.message || "Erro interno." });
});

export default app;

if (process.env.VERCEL !== "1") {
  app.listen(port, () => {
    console.log(`Todos pelo Luke: http://localhost:${port}`);
    console.log(`E-mail administrativo: ${process.env.ADMIN_EMAIL || "não configurado"}`);
  });
}
