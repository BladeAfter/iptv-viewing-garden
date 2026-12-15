/* UltraVision - contas, sessoes e painel administrativo */
import { createHmac, randomBytes, randomInt, scryptSync, timingSafeEqual } from 'node:crypto';
import { promises as fs } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { normalizePixKey, normalizePixText, pixPayload } from './pix.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const DATA_DIR = path.join(ROOT, 'data');
const STORE_FILE = path.join(DATA_DIR, 'accounts.json');
const SECRET_FILE = path.join(DATA_DIR, 'session-secret');
const SEED_FILE = path.join(DATA_DIR, 'admin-inicial.txt');
const PROVIDER_FILE =
  process.env.UV_PROVIDER_ACCOUNTS || path.resolve(ROOT, '..', 'lunyx-tv', 'data', 'accounts.json');

export const COOKIE_NAME = 'uv_sess';
const CLIENT_MAX_AGE = 7 * 24 * 60 * 60;
const PANEL_MAX_AGE = 12 * 60 * 60;
const ACTIVE_WINDOW = 5 * 60 * 1000;
const IDLE_LIMIT = 24 * 60 * 60 * 1000;
const MAX_CLIENT_CONNECTIONS = 2;
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
const USERNAME_RE = /^[a-zA-Z0-9][a-zA-Z0-9._-]{2,23}$/;
const PASSWORD_CHARS = 'abcdefghjkmnpqrstuvwxyz23456789';
const CREDIT_PRICE_CENTS = 300;
const MAX_ORDER_CREDITS = 999;
const MAX_PENDING_ORDERS = 5;
const ORDER_HISTORY_LIMIT = 200;
const PIX_UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

let store = null;
let secret = '';
let initPromise = null;
let writeChain = Promise.resolve();
const sessions = new Map();

/* ── util ─────────────────────────────────────────────────────────────── */

function httpError(status, message) {
  const err = new Error(message);
  err.status = status;
  return err;
}

function newId(prefix) {
  return `${prefix}_${randomBytes(6).toString('hex')}`;
}

function nowIso() {
  return new Date().toISOString();
}

function safeEqual(a, b) {
  const left = Buffer.from(String(a ?? ''));
  const right = Buffer.from(String(b ?? ''));
  if (left.length !== right.length) return false;
  return timingSafeEqual(left, right);
}

function clampMonths(value) {
  const n = Math.round(Number(value) || 1);
  return Math.min(Math.max(n, 1), 24);
}

function daysLeft(expiresAt) {
  if (!expiresAt) return null;
  return Math.ceil((Date.parse(expiresAt) - Date.now()) / 86_400_000);
}

function generatePassword(length = 10) {
  let out = '';
  for (let i = 0; i < length; i += 1) out += PASSWORD_CHARS[randomInt(PASSWORD_CHARS.length)];
  return out;
}

export function hashPassword(password) {
  const salt = randomBytes(16);
  const hash = scryptSync(String(password), salt, 64);
  return `s1$${salt.toString('hex')}$${hash.toString('hex')}`;
}

function verifyPassword(password, stored) {
  const [scheme, saltHex, hashHex] = String(stored || '').split('$');
  if (scheme !== 's1' || !saltHex || !hashHex) return false;
  try {
    const hash = scryptSync(String(password), Buffer.from(saltHex, 'hex'), 64);
    const expected = Buffer.from(hashHex, 'hex');
    return hash.length === expected.length && timingSafeEqual(hash, expected);
  } catch {
    return false;
  }
}

/* ── store ────────────────────────────────────────────────────────────── */

function normalizeClient(raw = {}) {
  const username = String(raw.username || '').trim();
  if (!username) return null;
  const expiresAt = raw.expiresAt || raw.expires || null;
  return {
    id: raw.id || newId('cli'),
    username,
    password: String(raw.password || ''),
    label: raw.label ? String(raw.label).trim() : null,
    panelId: raw.panelId || null,
    adult: raw.adult === true,
    enabled: raw.enabled !== false,
    expiresAt: expiresAt ? new Date(expiresAt).toISOString() : null,
    maxConnections: MAX_CLIENT_CONNECTIONS,
    createdAt: raw.createdAt || nowIso(),
    lastLoginAt: raw.lastLoginAt || null
  };
}

function normalizePanel(raw = {}) {
  const email = String(raw.email || '').trim().toLowerCase();
  if (!email) return null;
  const status = ['pending', 'approved', 'blocked', 'rejected'].includes(raw.status)
    ? raw.status
    : 'pending';
  return {
    id: raw.id || newId('pnl'),
    email,
    name: raw.name ? String(raw.name).trim() : null,
    passwordHash: raw.passwordHash || (raw.password ? hashPassword(raw.password) : ''),
    status,
    credits: Math.max(0, Math.round(Number(raw.credits) || 0)),
    createdAt: raw.createdAt || nowIso(),
    approvedAt: raw.approvedAt || null,
    lastLoginAt: raw.lastLoginAt || null
  };
}

function normalizeAdmin(raw = {}) {
  const email = String(raw.email || '').trim().toLowerCase();
  if (!email) return null;
  return {
    id: raw.id || newId('adm'),
    email,
    name: raw.name ? String(raw.name).trim() : 'Administrador',
    passwordHash: raw.passwordHash || (raw.password ? hashPassword(raw.password) : ''),
    createdAt: raw.createdAt || nowIso(),
    lastLoginAt: raw.lastLoginAt || null
  };
}

function normalizeSettings(raw = {}) {
  const source = raw && typeof raw === 'object' ? raw : {};
  return {
    pixKey: String(source.pixKey || '').trim(),
    pixName: String(source.pixName || '').trim(),
    pixCity: String(source.pixCity || '').trim()
  };
}

function generateOrderCode() {
  return `UV${randomBytes(5).toString('hex').toUpperCase()}`;
}

function normalizeOrder(raw = {}) {
  if (!raw || typeof raw !== 'object' || !raw.id || !raw.panelId) return null;
  const credits = Math.round(Number(raw.credits) || 0);
  if (credits < 1 || credits > MAX_ORDER_CREDITS) return null;
  const status = ['pending', 'paid', 'cancelled', 'rejected'].includes(raw.status) ? raw.status : 'pending';
  const unitCents = Math.round(Number(raw.unitCents) || CREDIT_PRICE_CENTS) || CREDIT_PRICE_CENTS;
  return {
    id: String(raw.id),
    code: String(raw.code || generateOrderCode()).toUpperCase(),
    panelId: String(raw.panelId),
    panelEmail: String(raw.panelEmail || '').trim().toLowerCase(),
    credits,
    unitCents,
    totalCents: Math.round(Number(raw.totalCents) || credits * unitCents),
    status,
    createdAt: raw.createdAt || nowIso(),
    updatedAt: raw.updatedAt || raw.createdAt || nowIso(),
    paidAt: raw.paidAt || null,
    paidBy: raw.paidBy || null,
    closedAt: raw.closedAt || null
  };
}

function normalizeStore(raw) {
  const out = { admins: [], panels: [], clients: [], orders: [], settings: normalizeSettings() };
  if (Array.isArray(raw)) {
    out.clients = raw.map(normalizeClient).filter(Boolean);
    return out;
  }
  if (!raw || typeof raw !== 'object') return out;
  out.admins = (Array.isArray(raw.admins) ? raw.admins : []).map(normalizeAdmin).filter(Boolean);
  out.panels = (Array.isArray(raw.panels) ? raw.panels : []).map(normalizePanel).filter(Boolean);
  out.clients = (Array.isArray(raw.clients) ? raw.clients : []).map(normalizeClient).filter(Boolean);
  out.orders = (Array.isArray(raw.orders) ? raw.orders : []).map(normalizeOrder).filter(Boolean);
  out.settings = normalizeSettings(raw.settings);
  return out;
}

async function persist() {
  const snapshot = JSON.stringify(store, null, 2);
  writeChain = writeChain
    .then(async () => {
      await fs.mkdir(DATA_DIR, { recursive: true });
      const tmp = `${STORE_FILE}.tmp`;
      await fs.writeFile(tmp, snapshot, { mode: 0o600 });
      await fs.rename(tmp, STORE_FILE);
    })
    .catch((err) => console.error('[auth] falha ao salvar contas:', err.message));
  return writeChain;
}

async function init() {
  await fs.mkdir(DATA_DIR, { recursive: true });

  try {
    secret = (await fs.readFile(SECRET_FILE, 'utf8')).trim();
  } catch {
    /* primeira execucao */
  }
  if (!secret || secret.length < 32) {
    secret = randomBytes(48).toString('hex');
    await fs.writeFile(SECRET_FILE, `${secret}\n`, { mode: 0o600 });
  }

  let raw = null;
  try {
    raw = JSON.parse(await fs.readFile(STORE_FILE, 'utf8'));
  } catch {
    /* sem contas ainda */
  }
  store = normalizeStore(raw);

  let changed = !raw;
  if (!store.admins.length) {
    const email = String(process.env.UV_ADMIN_EMAIL || 'admin@ultravision.tv').trim().toLowerCase();
    const password = String(process.env.UV_ADMIN_PASSWORD || '').trim() || generatePassword(12);
    store.admins.push({
      id: newId('adm'),
      email,
      name: 'Administrador',
      passwordHash: hashPassword(password),
      createdAt: nowIso(),
      lastLoginAt: null
    });
    await fs.writeFile(
      SEED_FILE,
      `UltraVision - painel administrativo\n\nemail: ${email}\nsenha: ${password}\n\nTroque a senha em "Minha conta" depois do primeiro acesso.\n`,
      { mode: 0o600 }
    );
    console.log('');
    console.log('  PAINEL ADMINISTRATIVO CRIADO');
    console.log(`  email: ${email}`);
    console.log(`  senha: ${password}`);
    console.log(`  (salvo em ${SEED_FILE})`);
    console.log('');
    changed = true;
  }

  if (changed) await persist();
  return store;
}

export function ensureStore() {
  if (store) return Promise.resolve(store);
  if (!initPromise) {
    initPromise = init().catch((err) => {
      initPromise = null;
      throw err;
    });
  }
  return initPromise;
}

function findAccount(role, id) {
  if (!store) return null;
  if (role === 'admin') return store.admins.find((entry) => entry.id === id) || null;
  if (role === 'panel') return store.panels.find((entry) => entry.id === id) || null;
  return store.clients.find((entry) => entry.id === id) || null;
}

function clientUsable(client) {
  if (!client || client.enabled === false) return false;
  if (client.expiresAt && Date.parse(client.expiresAt) <= Date.now()) return false;
  return true;
}

/* ── sessoes ──────────────────────────────────────────────────────────── */

function signPayload(payload) {
  return createHmac('sha256', secret).update(payload).digest('base64url');
}

function issueToken(session) {
  const payload = Buffer.from(JSON.stringify({ sid: session.sid, exp: session.exp })).toString('base64url');
  return `${payload}.${signPayload(payload)}`;
}

function verifyToken(token) {
  const [payload, signature] = String(token || '').split('.');
  if (!payload || !signature) return null;
  const expected = signPayload(payload);
  if (expected.length !== signature.length) return null;
  if (!timingSafeEqual(Buffer.from(expected), Buffer.from(signature))) return null;
  try {
    const data = JSON.parse(Buffer.from(payload, 'base64url').toString('utf8'));
    if (!data?.sid || !Number(data.exp) || data.exp <= Date.now()) return null;
    return data;
  } catch {
    return null;
  }
}

function pruneSessions() {
  const now = Date.now();
  for (const [sid, entry] of sessions) {
    if (entry.exp <= now || now - entry.lastSeen > IDLE_LIMIT) sessions.delete(sid);
  }
}

function createSession(role, id, ip, ua) {
  pruneSessions();
  const now = Date.now();
  if (role === 'client') {
    for (const [sid, entry] of sessions) {
      if (entry.role === 'client' && entry.id === id && entry.ip === ip) sessions.delete(sid);
    }
    const otherIps = [...sessions.values()].filter(
      (entry) =>
        entry.role === 'client' &&
        entry.id === id &&
        entry.ip !== ip &&
        now - entry.lastSeen < ACTIVE_WINDOW
    );
    if (otherIps.length >= MAX_CLIENT_CONNECTIONS) {
      throw httpError(
        429,
        `Limite de ${MAX_CLIENT_CONNECTIONS} acessos simultâneos (1 por IP). Feche o app em outro aparelho e tente de novo.`
      );
    }
  }
  const ttl = (role === 'client' ? CLIENT_MAX_AGE : PANEL_MAX_AGE) * 1000;
  const session = {
    sid: randomBytes(18).toString('hex'),
    role,
    id,
    ip,
    ua: String(ua || '').slice(0, 200),
    createdAt: now,
    lastSeen: now,
    exp: now + ttl
  };
  sessions.set(session.sid, session);
  return { session, token: issueToken(session), maxAge: Math.floor(ttl / 1000) };
}

export function readCookie(req, name = COOKIE_NAME) {
  const raw = String(req?.headers?.cookie || '');
  for (const part of raw.split(';')) {
    const [key, ...rest] = part.trim().split('=');
    if (key === name) return decodeURIComponent(rest.join('='));
  }
  return '';
}

export function sessionCookie(token, maxAge, secure) {
  return `${COOKIE_NAME}=${encodeURIComponent(token)}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${maxAge}${
    secure ? '; Secure' : ''
  }`;
}

export function clearSessionCookie(secure) {
  return `${COOKIE_NAME}=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0${secure ? '; Secure' : ''}`;
}

export function isSecure(req) {
  const proto = String(req?.headers?.['x-forwarded-proto'] || '')
    .split(',')[0]
    .trim();
  return proto === 'https' || !!req?.socket?.encrypted;
}

export function clientIp(req) {
  const forwarded = String(req?.headers?.['x-forwarded-for'] || '')
    .split(',')[0]
    .trim();
  const raw = forwarded || req?.socket?.remoteAddress || '';
  return raw.replace(/^::ffff:/, '') || 'desconhecido';
}

export async function readSession(req) {
  await ensureStore();
  pruneSessions();
  const data = verifyToken(readCookie(req));
  if (!data) return null;
  const entry = sessions.get(data.sid);
  if (!entry) return null;
  const account = findAccount(entry.role, entry.id);
  if (!account) {
    sessions.delete(entry.sid);
    return null;
  }
  if (entry.role === 'client' && !clientUsable(account)) {
    sessions.delete(entry.sid);
    return null;
  }
  if (entry.role === 'panel' && account.status !== 'approved') {
    sessions.delete(entry.sid);
    return null;
  }
  entry.lastSeen = Date.now();
  return { ...entry, account };
}

export function logout(req) {
  const data = verifyToken(readCookie(req));
  if (data) sessions.delete(data.sid);
}

export function publicSession(session) {
  if (!session) return null;
  const account = session.account;
  if (session.role === 'client') {
    return {
      role: 'client',
      id: account.id,
      username: account.username,
      label: account.label || null,
      adult: account.adult === true,
      expiresAt: account.expiresAt || null,
      daysLeft: daysLeft(account.expiresAt),
      maxConnections: MAX_CLIENT_CONNECTIONS
    };
  }
  if (session.role === 'panel') {
    return {
      role: 'panel',
      id: account.id,
      email: account.email,
      name: account.name || null,
      credits: account.credits || 0,
      status: account.status
    };
  }
  return {
    role: 'admin',
    id: account.id,
    email: account.email,
    name: account.name || 'Administrador'
  };
}

/* ── login / cadastro ─────────────────────────────────────────────────── */

export async function login({ mode, identifier, password, ip, ua }) {
  await ensureStore();
  const loginId = String(identifier || '').trim();
  const pass = String(password || '');
  if (!loginId || !pass) throw httpError(400, 'Informe usuário e senha');

  if (mode === 'panel') {
    const admin = store.admins.find((entry) => entry.email.toLowerCase() === loginId.toLowerCase());
    if (admin && verifyPassword(pass, admin.passwordHash)) {
      admin.lastLoginAt = nowIso();
      await persist();
      const created = createSession('admin', admin.id, ip, ua);
      return {
        token: created.token,
        maxAge: created.maxAge,
        session: publicSession({ ...created.session, account: admin })
      };
    }

    const panel = store.panels.find((entry) => entry.email.toLowerCase() === loginId.toLowerCase());
    if (!panel || !verifyPassword(pass, panel.passwordHash)) {
      throw httpError(401, 'Email ou senha inválidos');
    }
    if (panel.status === 'pending') {
      throw httpError(403, 'Cadastro aguardando aprovação do administrador.');
    }
    if (panel.status === 'rejected') {
      throw httpError(403, 'Cadastro não aprovado. Fale com o administrador.');
    }
    if (panel.status !== 'approved') {
      throw httpError(403, 'Painel bloqueado. Fale com o administrador.');
    }
    panel.lastLoginAt = nowIso();
    await persist();
    const created = createSession('panel', panel.id, ip, ua);
    return {
      token: created.token,
      maxAge: created.maxAge,
      session: publicSession({ ...created.session, account: panel })
    };
  }

  const client = store.clients.find((entry) => entry.username.toLowerCase() === loginId.toLowerCase());
  if (!client || !safeEqual(client.password, pass)) {
    throw httpError(401, 'Usuário ou senha inválidos');
  }
  if (client.enabled === false) throw httpError(403, 'Conta bloqueada. Fale com o suporte.');
  if (client.expiresAt && Date.parse(client.expiresAt) <= Date.now()) {
    throw httpError(403, 'Seu acesso expirou. Renove com o suporte.');
  }
  client.lastLoginAt = nowIso();
  await persist();
  const created = createSession('client', client.id, ip, ua);
  return {
    token: created.token,
    maxAge: created.maxAge,
    session: publicSession({ ...created.session, account: client })
  };
}

export async function signup({ email, password, name }) {
  await ensureStore();
  const mail = String(email || '').trim().toLowerCase();
  const pass = String(password || '');
  if (!EMAIL_RE.test(mail)) throw httpError(400, 'Informe um email válido');
  if (pass.length < 8) throw httpError(400, 'A senha precisa ter pelo menos 8 caracteres');
  if (
    store.admins.some((entry) => entry.email.toLowerCase() === mail) ||
    store.panels.some((entry) => entry.email.toLowerCase() === mail)
  ) {
    throw httpError(409, 'Já existe um cadastro com este email');
  }
  const panel = {
    id: newId('pnl'),
    email: mail,
    name: String(name || '').trim() || mail.split('@')[0],
    passwordHash: hashPassword(pass),
    status: 'pending',
    credits: 5,
    createdAt: nowIso(),
    approvedAt: null,
    lastLoginAt: null
  };
  store.panels.push(panel);
  await persist();
  return { email: panel.email, status: panel.status, credits: panel.credits };
}

export async function changePassword(session, current, next) {
  await ensureStore();
  if (session.role !== 'admin' && session.role !== 'panel') {
    throw httpError(403, 'Clientes não alteram a senha por aqui');
  }
  const account = findAccount(session.role, session.id);
  if (!account) throw httpError(401, 'Sessão inválida');
  if (!verifyPassword(String(current || ''), account.passwordHash)) {
    throw httpError(400, 'Senha atual incorreta');
  }
  if (String(next || '').length < 8) throw httpError(400, 'A nova senha precisa ter pelo menos 8 caracteres');
  account.passwordHash = hashPassword(next);
  await persist();
  return { ok: true };
}

/* ── provedor (Xtream/M3U) ────────────────────────────────────────────── */

export async function syncProvider() {
  await ensureStore();
  try {
    let existing = [];
    try {
      const raw = JSON.parse(await fs.readFile(PROVIDER_FILE, 'utf8'));
      existing = Array.isArray(raw) ? raw : raw.accounts || [];
    } catch {
      /* provedor sem contas ainda */
    }
    const managed = store.clients.map((client) => ({
      username: client.username,
      password: client.password,
      enabled: client.enabled !== false,
      expires: client.expiresAt || null,
      maxConnections: MAX_CLIENT_CONNECTIONS,
      adult: client.adult === true,
      createdAt: client.createdAt || nowIso(),
      source: 'ultravision'
    }));
    const names = new Set(managed.map((entry) => entry.username.toLowerCase()));
    const kept = existing.filter(
      (entry) =>
        entry &&
        entry.source !== 'ultravision' &&
        !names.has(String(entry.username || '').toLowerCase())
    );
    const merged = [...kept, ...managed];
    await fs.mkdir(path.dirname(PROVIDER_FILE), { recursive: true });
    const tmp = `${PROVIDER_FILE}.tmp`;
    await fs.writeFile(tmp, JSON.stringify(merged, null, 2), { mode: 0o600 });
    await fs.rename(tmp, PROVIDER_FILE);
    return { ok: true, count: managed.length };
  } catch (err) {
    console.error('[auth] falha ao sincronizar provedor:', err.message);
    return { ok: false, error: err.message };
  }
}

/* ── painel ───────────────────────────────────────────────────────────── */

function clientView(client, online, panelsById) {
  const expired = !!client.expiresAt && Date.parse(client.expiresAt) <= Date.now();
  const panel = client.panelId ? panelsById.get(client.panelId) : null;
  return {
    id: client.id,
    username: client.username,
    password: client.password,
    label: client.label || null,
    adult: client.adult === true,
    enabled: client.enabled !== false,
    expiresAt: client.expiresAt || null,
    daysLeft: daysLeft(client.expiresAt),
    expired,
    online,
    maxConnections: MAX_CLIENT_CONNECTIONS,
    panelId: client.panelId || null,
    panelEmail: panel ? panel.email : null,
    createdAt: client.createdAt || null,
    lastLoginAt: client.lastLoginAt || null
  };
}

function panelView(panel, now) {
  const mine = store.clients.filter((client) => client.panelId === panel.id);
  return {
    id: panel.id,
    email: panel.email,
    name: panel.name || null,
    status: panel.status,
    credits: panel.credits || 0,
    createdAt: panel.createdAt || null,
    approvedAt: panel.approvedAt || null,
    lastLoginAt: panel.lastLoginAt || null,
    clients: mine.length,
    active: mine.filter(
      (client) =>
        client.enabled !== false && (!client.expiresAt || Date.parse(client.expiresAt) > now)
    ).length
  };
}

function sessionList(session) {
  pruneSessions();
  const now = Date.now();
  const mine = new Set(
    session.role === 'panel'
      ? store.clients.filter((client) => client.panelId === session.id).map((client) => client.id)
      : []
  );
  const out = [];
  for (const entry of sessions.values()) {
    if (entry.role !== 'client') continue;
    if (session.role === 'panel' && !mine.has(entry.id)) continue;
    const account = findAccount('client', entry.id);
    if (!account) continue;
    out.push({
      sid: entry.sid,
      id: account.id,
      username: account.username,
      label: account.label || null,
      ip: entry.ip,
      ua: entry.ua || '',
      createdAt: new Date(entry.createdAt).toISOString(),
      lastSeen: new Date(entry.lastSeen).toISOString(),
      online: now - entry.lastSeen < ACTIVE_WINDOW
    });
  }
  return out.sort((a, b) => Number(b.online) - Number(a.online) || b.lastSeen.localeCompare(a.lastSeen));
}

export async function overview(session) {
  await ensureStore();
  const now = Date.now();
  const isAdmin = session.role === 'admin';
  const panelsById = new Map(store.panels.map((panel) => [panel.id, panel]));
  const clients = isAdmin
    ? store.clients
    : store.clients.filter((client) => client.panelId === session.id);

  const onlineMap = new Map();
  for (const entry of sessions.values()) {
    if (entry.role !== 'client' || now - entry.lastSeen >= ACTIVE_WINDOW) continue;
    onlineMap.set(entry.id, (onlineMap.get(entry.id) || 0) + 1);
  }

  const list = clients
    .map((client) => clientView(client, onlineMap.get(client.id) || 0, panelsById))
    .sort((a, b) => String(a.username).localeCompare(String(b.username), 'pt-BR'));
  const panels = isAdmin ? store.panels.map((panel) => panelView(panel, now)) : [];
  const panel = session.role === 'panel' ? store.panels.find((entry) => entry.id === session.id) : null;
  const pendingOrders = store.orders.filter(
    (order) => order.status === 'pending' && (isAdmin || order.panelId === session.id)
  ).length;

  return {
    role: session.role,
    account: publicSession(session),
    credits: panel ? panel.credits || 0 : null,
    stats: {
      clients: list.length,
      active: list.filter((client) => !client.expired && client.enabled).length,
      expired: list.filter((client) => client.expired).length,
      blocked: list.filter((client) => !client.enabled).length,
      online: list.filter((client) => client.online > 0).length,
      panels: panels.length,
      pending: panels.filter((entry) => entry.status === 'pending').length,
      credits: panel ? panel.credits || 0 : null,
      pendingOrders
    },
    clients: list,
    panels,
    sessions: sessionList(session),
    now: new Date(now).toISOString()
  };
}

function requirePanelAccount(session) {
  if (session.role === 'admin') return null;
  if (session.role !== 'panel') throw httpError(403, 'Sem permissão');
  const panel = store.panels.find((entry) => entry.id === session.id);
  if (!panel || panel.status !== 'approved') throw httpError(403, 'Painel bloqueado');
  return panel;
}

export async function createClient(session, input = {}) {
  await ensureStore();
  if (session.role !== 'admin' && session.role !== 'panel') throw httpError(403, 'Sem permissão');

  const username = String(input.username || '').trim();
  if (!USERNAME_RE.test(username)) {
    throw httpError(400, 'Usuário inválido: 3 a 24 caracteres, começando por letra ou número (pode usar . _ -)');
  }
  if (store.clients.some((entry) => entry.username.toLowerCase() === username.toLowerCase())) {
    throw httpError(409, 'Este usuário já existe');
  }
  const months = clampMonths(input.months);
  const password = String(input.password || '').trim() || generatePassword(10);
  if (password.length < 4) throw httpError(400, 'A senha precisa ter pelo menos 4 caracteres');

  const panel = requirePanelAccount(session);
  if (panel) {
    if ((panel.credits || 0) < months) {
      throw httpError(
        402,
        `Créditos insuficientes: você tem ${panel.credits || 0} e precisa de ${months} para ${months} ${
          months === 1 ? 'mês' : 'meses'
        }.`
      );
    }
    panel.credits = (panel.credits || 0) - months;
  }

  const now = Date.now();
  const client = {
    id: newId('cli'),
    username,
    password,
    label: String(input.label || '').trim() || null,
    panelId: panel ? panel.id : input.panelId || null,
    adult: input.adult === true,
    enabled: true,
    expiresAt: new Date(now + months * 30 * 86_400_000).toISOString(),
    maxConnections: MAX_CLIENT_CONNECTIONS,
    createdAt: new Date(now).toISOString(),
    lastLoginAt: null
  };
  store.clients.push(client);
  await persist();
  const sync = await syncProvider();
  return {
    client: clientView(client, 0, new Map(store.panels.map((entry) => [entry.id, entry]))),
    credits: panel ? panel.credits : null,
    sync
  };
}

function findClientFor(session, id) {
  const client = store.clients.find((entry) => entry.id === id);
  if (!client) throw httpError(404, 'Cliente não encontrado');
  if (session.role !== 'admin' && client.panelId !== session.id) {
    throw httpError(403, 'Este cliente não pertence ao seu painel');
  }
  return client;
}

function kickClient(clientId) {
  for (const [sid, entry] of sessions) {
    if (entry.role === 'client' && entry.id === clientId) sessions.delete(sid);
  }
}

export async function updateClient(session, id, patch = {}) {
  await ensureStore();
  const client = findClientFor(session, id);
  const panel = requirePanelAccount(session);

  if (patch.addMonths != null) {
    const months = clampMonths(patch.addMonths);
    if (panel) {
      if ((panel.credits || 0) < months) {
        throw httpError(402, `Créditos insuficientes: você tem ${panel.credits || 0} e precisa de ${months}.`);
      }
      panel.credits = (panel.credits || 0) - months;
    }
    const base = Math.max(Date.now(), client.expiresAt ? Date.parse(client.expiresAt) : 0);
    client.expiresAt = new Date(base + months * 30 * 86_400_000).toISOString();
    if (client.enabled === false && patch.enabled == null) client.enabled = true;
  }

  if ('adult' in patch) client.adult = patch.adult === true;
  if ('enabled' in patch) {
    client.enabled = patch.enabled === true;
    if (!client.enabled) kickClient(client.id);
  }
  if ('label' in patch) client.label = String(patch.label || '').trim() || null;

  if (patch.password != null) {
    const next = String(patch.password).trim();
    if (next.length < 4) throw httpError(400, 'A senha precisa ter pelo menos 4 caracteres');
    client.password = next;
    kickClient(client.id);
  }

  await persist();
  const sync = await syncProvider();
  return {
    client: clientView(
      client,
      0,
      new Map(store.panels.map((entry) => [entry.id, entry]))
    ),
    credits: panel ? panel.credits : null,
    sync
  };
}

export async function deleteClient(session, id) {
  await ensureStore();
  const client = findClientFor(session, id);
  store.clients = store.clients.filter((entry) => entry.id !== client.id);
  kickClient(client.id);
  await persist();
  const sync = await syncProvider();
  return { ok: true, sync };
}

export async function createPanel(session, input = {}) {
  await ensureStore();
  if (session.role !== 'admin') throw httpError(403, 'Somente o administrador');
  const email = String(input.email || '').trim().toLowerCase();
  const password = String(input.password || '');
  if (!EMAIL_RE.test(email)) throw httpError(400, 'Informe um email válido');
  if (password.length < 8) throw httpError(400, 'A senha precisa ter pelo menos 8 caracteres');
  if (
    store.admins.some((entry) => entry.email.toLowerCase() === email) ||
    store.panels.some((entry) => entry.email.toLowerCase() === email)
  ) {
    throw httpError(409, 'Já existe um cadastro com este email');
  }
  const panel = {
    id: newId('pnl'),
    email,
    name: String(input.name || '').trim() || email.split('@')[0],
    passwordHash: hashPassword(password),
    status: 'approved',
    credits: Math.max(0, Math.round(Number(input.credits) || 5)),
    createdAt: nowIso(),
    approvedAt: nowIso(),
    lastLoginAt: null
  };
  store.panels.push(panel);
  await persist();
  return { panel: panelView(panel, Date.now()) };
}

export async function decidePanel(session, id, action) {
  await ensureStore();
  if (session.role !== 'admin') throw httpError(403, 'Somente o administrador');
  const panel = store.panels.find((entry) => entry.id === id);
  if (!panel) throw httpError(404, 'Painel não encontrado');

  if (action === 'approve') {
    panel.status = 'approved';
    panel.approvedAt = panel.approvedAt || nowIso();
    if (panel.credits == null) panel.credits = 5;
  } else if (action === 'reject') {
    panel.status = 'rejected';
  } else if (action === 'block') {
    panel.status = 'blocked';
  } else if (action === 'unblock') {
    panel.status = 'approved';
  } else {
    throw httpError(400, 'Ação inválida');
  }
  await persist();
  return { panel: panelView(panel, Date.now()) };
}

export async function setCredits(session, id, { add, set } = {}) {
  await ensureStore();
  if (session.role !== 'admin') throw httpError(403, 'Somente o administrador');
  const panel = store.panels.find((entry) => entry.id === id);
  if (!panel) throw httpError(404, 'Painel não encontrado');
  if (set != null) panel.credits = Math.max(0, Math.round(Number(set) || 0));
  else panel.credits = Math.max(0, (panel.credits || 0) + Math.round(Number(add) || 0));
  await persist();
  return { panel: panelView(panel, Date.now()) };
}

export async function resetPanelPassword(session, id, password) {
  await ensureStore();
  if (session.role !== 'admin') throw httpError(403, 'Somente o administrador');
  const panel = store.panels.find((entry) => entry.id === id);
  if (!panel) throw httpError(404, 'Painel não encontrado');
  const next = String(password || '');
  if (next.length < 8) throw httpError(400, 'A senha precisa ter pelo menos 8 caracteres');
  panel.passwordHash = hashPassword(next);
  await persist();
  return { ok: true };
}

export async function revokeSession(session, sid) {
  await ensureStore();
  const entry = sessions.get(String(sid || ''));
  if (!entry || entry.role !== 'client') throw httpError(404, 'Sessão não encontrada');
  if (session.role !== 'admin') {
    const client = store.clients.find((item) => item.id === entry.id);
    if (!client || client.panelId !== session.id) throw httpError(403, 'Sem permissão');
  }
  sessions.delete(entry.sid);
  return { ok: true };
}

/* ── créditos (compra via Pix) ────────────────────────────────────────── */

function orderView(order, { admin = false } = {}) {
  const settings = store.settings || normalizeSettings();
  const pix =
    order.status === 'pending' && settings.pixKey
      ? pixPayload({
          key: settings.pixKey,
          name: settings.pixName,
          city: settings.pixCity,
          amountCents: order.totalCents,
          txid: order.code
        })
      : null;
  return {
    id: order.id,
    code: order.code,
    panelId: order.panelId,
    panelEmail: order.panelEmail,
    credits: order.credits,
    unitCents: order.unitCents,
    totalCents: order.totalCents,
    status: order.status,
    createdAt: order.createdAt,
    updatedAt: order.updatedAt,
    paidAt: order.paidAt,
    closedAt: order.closedAt,
    pix,
    ...(admin ? { paidBy: order.paidBy } : {})
  };
}

export async function creditStore(session) {
  await ensureStore();
  const isAdmin = session.role === 'admin';
  if (!isAdmin && session.role !== 'panel') throw httpError(403, 'Sem permissão');
  const settings = store.settings || normalizeSettings();
  const mine = store.orders
    .filter((order) => isAdmin || order.panelId === session.id)
    .slice()
    .sort((a, b) => String(b.createdAt).localeCompare(String(a.createdAt)));
  const pending = mine.filter((order) => order.status === 'pending');
  const history = mine.filter((order) => order.status !== 'pending').slice(0, ORDER_HISTORY_LIMIT);
  return {
    role: session.role,
    priceCents: CREDIT_PRICE_CENTS,
    available: !!settings.pixKey,
    pendingCount: pending.length,
    ...(isAdmin
      ? { settings: { pixKey: settings.pixKey, pixName: settings.pixName, pixCity: settings.pixCity } }
      : {}),
    orders: [...pending, ...history].map((order) => orderView(order, { admin: isAdmin }))
  };
}

export async function createCreditOrder(session, input = {}) {
  await ensureStore();
  const panel = requirePanelAccount(session);
  if (!panel) throw httpError(403, 'Somente painéis de revendedor podem comprar créditos');
  const settings = store.settings || (store.settings = normalizeSettings());
  if (!settings.pixKey) throw httpError(409, 'Pagamento Pix indisponível no momento. Fale com o administrador.');
  const credits = Math.round(Number(input.credits));
  if (!Number.isFinite(credits) || credits < 1 || credits > MAX_ORDER_CREDITS) {
    throw httpError(400, `Informe uma quantidade entre 1 e ${MAX_ORDER_CREDITS} créditos`);
  }
  const pending = store.orders.filter((order) => order.panelId === panel.id && order.status === 'pending').length;
  if (pending >= MAX_PENDING_ORDERS) {
    throw httpError(
      429,
      `Você já tem ${MAX_PENDING_ORDERS} pedidos aguardando pagamento. Cancele um pedido antigo antes de criar outro.`
    );
  }
  const now = nowIso();
  const order = {
    id: newId('ord'),
    code: generateOrderCode(),
    panelId: panel.id,
    panelEmail: panel.email,
    credits,
    unitCents: CREDIT_PRICE_CENTS,
    totalCents: credits * CREDIT_PRICE_CENTS,
    status: 'pending',
    createdAt: now,
    updatedAt: now,
    paidAt: null,
    paidBy: null,
    closedAt: null
  };
  store.orders.push(order);
  await persist();
  return { order: orderView(order) };
}

export async function cancelCreditOrder(session, id) {
  await ensureStore();
  if (session.role === 'panel') requirePanelAccount(session);
  const order = store.orders.find((entry) => entry.id === id);
  if (!order) throw httpError(404, 'Pedido não encontrado');
  if (session.role !== 'admin' && order.panelId !== session.id) {
    throw httpError(403, 'Este pedido não pertence ao seu painel');
  }
  if (order.status !== 'pending') throw httpError(409, 'Este pedido não está mais aguardando pagamento');
  order.status = 'cancelled';
  order.updatedAt = nowIso();
  order.closedAt = order.updatedAt;
  await persist();
  return { order: orderView(order, { admin: session.role === 'admin' }) };
}

function validatePixKey(raw) {
  const value = normalizePixKey(raw);
  if (!value) return '';
  if (value.length > 77) throw httpError(400, 'Chave Pix muito longa');
  const valid =
    EMAIL_RE.test(value) ||
    PIX_UUID_RE.test(value) ||
    /^\+\d{10,14}$/.test(value) ||
    /^\d{11}$/.test(value) ||
    /^\d{14}$/.test(value) ||
    /^[0-9a-f]{32}$/i.test(value);
  if (!valid) throw httpError(400, 'Chave Pix inválida. Use CPF/CNPJ, email, telefone ou chave aleatória.');
  return value;
}

export async function updateCreditSettings(session, input = {}) {
  await ensureStore();
  if (session.role !== 'admin') throw httpError(403, 'Somente o administrador');
  const pixKey = validatePixKey(input.pixKey);
  const pixName = normalizePixText(input.pixName, 25) || 'ULTRAVISION';
  const pixCity = normalizePixText(input.pixCity, 15) || 'SAO PAULO';
  store.settings = { pixKey, pixName, pixCity };
  await persist();
  return creditStore(session);
}

export async function confirmCreditOrder(session, id) {
  await ensureStore();
  if (session.role !== 'admin') throw httpError(403, 'Somente o administrador');
  const order = store.orders.find((entry) => entry.id === id);
  if (!order) throw httpError(404, 'Pedido não encontrado');
  if (order.status === 'paid') throw httpError(409, 'Este pedido já foi confirmado');
  if (order.status !== 'pending') throw httpError(409, 'Este pedido foi encerrado e não pode ser confirmado');
  const panel = store.panels.find((entry) => entry.id === order.panelId);
  if (!panel) throw httpError(404, 'O painel deste pedido não existe mais');
  panel.credits = Math.max(0, Math.round(Number(panel.credits) || 0)) + order.credits;
  order.status = 'paid';
  order.paidAt = nowIso();
  order.updatedAt = order.paidAt;
  order.paidBy = session.id;
  await persist();
  return { order: orderView(order, { admin: true }), panel: panelView(panel, Date.now()) };
}

export async function rejectCreditOrder(session, id) {
  await ensureStore();
  if (session.role !== 'admin') throw httpError(403, 'Somente o administrador');
  const order = store.orders.find((entry) => entry.id === id);
  if (!order) throw httpError(404, 'Pedido não encontrado');
  if (order.status !== 'pending') throw httpError(409, 'Este pedido não está mais aguardando pagamento');
  order.status = 'rejected';
  order.updatedAt = nowIso();
  order.closedAt = order.updatedAt;
  order.paidBy = null;
  await persist();
  return { order: orderView(order, { admin: true }) };
}

export function isAdultAllowed(session) {
  if (!session) return false;
  if (session.role === 'admin') return true;
  return session.role === 'client' && session.account?.adult === true;
}
