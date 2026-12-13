import { promises as fs } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { networkInterfaces } from 'node:os';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)));
const DATA_DIR = path.join(ROOT, 'data');
const ACCOUNTS_FILE = path.join(DATA_DIR, 'accounts.json');
const SETTINGS_FILE = path.join(DATA_DIR, 'settings.json');

const [command = 'list', ...args] = process.argv.slice(2);

async function readJson(file, fallback) {
  try {
    return JSON.parse(await fs.readFile(file, 'utf8'));
  } catch {
    return fallback;
  }
}

async function writeJson(file, value) {
  const tmp = `${file}.${process.pid}.tmp`;
  await fs.writeFile(tmp, JSON.stringify(value, null, 2));
  await fs.rename(tmp, file);
}

function lanAddress() {
  for (const list of Object.values(networkInterfaces())) {
    for (const entry of list || []) {
      if (entry.family === 'IPv4' && !entry.internal) return entry.address;
    }
  }
  return '127.0.0.1';
}

function randomPassword() {
  const alphabet = 'abcdefghjkmnpqrstuvwxyz23456789';
  return Array.from({ length: 10 }, () => alphabet[Math.floor(Math.random() * alphabet.length)]).join('');
}

function expiryFromDays(days) {
  if (!Number.isFinite(days) || days <= 0) return new Date(Date.now() + 30 * 86400000).toISOString();
  const date = new Date(Date.now() + days * 86400000);
  date.setHours(23, 59, 59, 0);
  return date.toISOString();
}

const settings = await readJson(SETTINGS_FILE, { port: 8081 });
let accounts = await readJson(ACCOUNTS_FILE, []);
await fs.mkdir(DATA_DIR, { recursive: true });

const find = (username) => accounts.find((account) => account.username === username);
const fail = (message) => {
  console.error(message);
  process.exit(1);
};

const port = Number(process.env.PORT || settings.port || 8081);
const base = `http://${lanAddress()}:${port}`;

switch (command) {
  case 'list': {
    if (!accounts.length) {
      console.log('nenhuma conta. crie com: node manage.js add <usuario> <senha> <dias>');
      break;
    }
    console.log('usuario          status     expira               conexoes  criada');
    for (const account of accounts) {
      const expired = account.expires && Date.now() > Date.parse(account.expires);
      const status = account.enabled === false ? 'desativada' : expired ? 'expirada' : 'ativa';
      const expires = account.expires ? new Date(account.expires).toLocaleString('pt-BR') : 'nunca';
      const created = account.createdAt ? new Date(account.createdAt).toLocaleDateString('pt-BR') : '-';
      console.log(
        `${account.username.padEnd(16)} ${status.padEnd(10)} ${expires.padEnd(20)} ${String(
          account.maxConnections || 3
        ).padEnd(9)} ${created}`
      );
    }
    console.log('');
    console.log(`M3U:    ${base}/get.php?username=USUARIO&password=SENHA&type=m3u_plus`);
    console.log(`Xtream: ${base}`);
    break;
  }

  case 'add': {
    const username = String(args[0] || '').trim();
    if (!username) fail('informe o usuario: node manage.js add <usuario> <senha> <dias>');
    if (find(username)) fail(`usuario "${username}" ja existe`);
    const password = String(args[1] || '').trim() || randomPassword();
    const days = Number(args[2] || 30);
    const max = Number(args[3] || 3);
    const account = {
      username,
      password,
      enabled: true,
      expires: expiryFromDays(days),
      maxConnections: max,
      createdAt: new Date().toISOString()
    };
    accounts.push(account);
    await writeJson(ACCOUNTS_FILE, accounts);
    console.log('conta criada');
    console.log(' usuario:', username);
    console.log(' senha:  ', password);
    console.log(' expira: ', new Date(account.expires).toLocaleString('pt-BR'));
    console.log(' M3U:    ', `${base}/get.php?username=${encodeURIComponent(username)}&password=${encodeURIComponent(password)}&type=m3u_plus`);
    console.log(' Xtream: ', base, '| usuario', username, '| senha', password);
    break;
  }

  case 'remove': {
    const username = String(args[0] || '').trim();
    const account = find(username);
    if (!account) fail('conta nao encontrada');
    accounts = accounts.filter((entry) => entry !== account);
    await writeJson(ACCOUNTS_FILE, accounts);
    console.log('conta removida:', username);
    break;
  }

  case 'pass': {
    const username = String(args[0] || '').trim();
    const account = find(username);
    if (!account) fail('conta nao encontrada');
    account.password = String(args[1] || '').trim() || randomPassword();
    await writeJson(ACCOUNTS_FILE, accounts);
    console.log('nova senha de', username, ':', account.password);
    break;
  }

  case 'expire': {
    const username = String(args[0] || '').trim();
    const account = find(username);
    if (!account) fail('conta nao encontrada');
    if (String(args[1] || '').toLowerCase() === 'never' || String(args[1] || '') === '0') {
      account.expires = null;
      console.log('conta', username, 'sem expiracao');
    } else {
      account.expires = expiryFromDays(Number(args[1] || 30));
      console.log('conta', username, 'expira em', new Date(account.expires).toLocaleString('pt-BR'));
    }
    await writeJson(ACCOUNTS_FILE, accounts);
    break;
  }

  case 'max': {
    const username = String(args[0] || '').trim();
    const account = find(username);
    if (!account) fail('conta nao encontrada');
    account.maxConnections = Number(args[1] || 3);
    await writeJson(ACCOUNTS_FILE, accounts);
    console.log('conexoes de', username, ':', account.maxConnections);
    break;
  }

  case 'disable':
  case 'enable': {
    const username = String(args[0] || '').trim();
    const account = find(username);
    if (!account) fail('conta nao encontrada');
    account.enabled = command === 'enable';
    await writeJson(ACCOUNTS_FILE, accounts);
    console.log('conta', username, command === 'enable' ? 'ativada' : 'desativada');
    break;
  }

  default:
    console.log('comandos:');
    console.log('  node manage.js list');
    console.log('  node manage.js add <usuario> [senha] [dias] [conexoes]');
    console.log('  node manage.js pass <usuario> [nova-senha]');
    console.log('  node manage.js expire <usuario> <dias|never>');
    console.log('  node manage.js max <usuario> <conexoes>');
    console.log('  node manage.js disable|enable <usuario>');
    console.log('  node manage.js remove <usuario>');
}
