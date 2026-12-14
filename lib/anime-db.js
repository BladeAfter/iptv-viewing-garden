import { promises as fs } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

/**
 * Base de titulos de anime (manami-project/anime-offline-database).
 * Serve para marcar como anime os titulos que aparecem em grupos de servico
 * (Netflix, Disney+, Prime Video, MAX...) mesmo quando o grupo nao fala "anime".
 */

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const DATA_DIR = path.join(ROOT, 'data');
const CACHE_DIR = path.join(DATA_DIR, 'cache');
const REGISTRY_FILE = path.join(DATA_DIR, 'anime-registry.json');
const RAW_FILE = path.join(CACHE_DIR, 'anime-db-raw.json');
const DB_URL =
  'https://github.com/manami-project/anime-offline-database/releases/latest/download/anime-offline-database-minified.json';
const MAX_AGE = 60 * 24 * 60 * 60 * 1000;

let cached = null;

export function animeKey(text) {
  return String(text || '')
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/&/g, ' and ')
    .replace(/\[[^\]]*\]|\([^)]*\)|\{[^}]*\}/g, ' ')
    .replace(
      /\b(?:dublado|dublada|dublados|dublagem|dub|legendado|legendada|legendados|legendas?|leg|sub|dual|nacional|multi[- ]?sub|vostfr|vostf|vf)\b/g,
      ' '
    )
    .replace(
      /\b(?:s\d{1,2}\s*e\d{1,4}|s\d{1,2}|temporada\s*\d+|season\s*\d+|parte\s*\d+|part\s*\d+|episodio\s*\d+|ep\s*\d+)\b/g,
      ' '
    )
    .replace(/(?:^|\s)(?:19[2-9]\d|20[0-3]\d)(?=\s|$)/g, ' ')
    .replace(/[^a-z0-9]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

export function animeKeys(title) {
  const raw = String(title || '');
  const keys = [];
  const full = animeKey(raw);
  if (full && full.length >= 3) keys.push(full);

  for (const key of [...keys]) {
    const stripped = key.replace(/^(?:the|a|an)\s+/, '');
    if (stripped && stripped !== key && stripped.length >= 3) keys.push(stripped);
  }
  return [...new Set(keys)];
}

export function buildRegistry(entries) {
  const titles = new Map();
  const add = (text, year) => {
    for (const key of animeKeys(text)) {
      let years = titles.get(key);
      if (!years) {
        years = [];
        titles.set(key, years);
      }
      if (year && !years.includes(year)) years.push(year);
    }
  };
  for (const entry of entries) {
    if (!entry) continue;
    const year = Number(entry.animeSeason?.year) || null;
    if (entry.title) add(entry.title, year);
    for (const synonym of entry.synonyms || []) add(synonym, year);
  }
  return titles;
}

async function readRegistryFile(file) {
  const raw = JSON.parse(await fs.readFile(file, 'utf8'));
  const titles = new Map();
  for (const [key, value] of Object.entries(raw.titles || {})) {
    titles.set(key, Array.isArray(value) ? value : [value]);
  }
  return { at: raw.at || 0, count: raw.count || titles.size, titles };
}

async function writeRegistryFile(file, registry) {
  const obj = {};
  for (const [key, years] of registry.titles) obj[key] = years.length <= 1 ? years[0] ?? 0 : years;
  await fs.mkdir(path.dirname(file), { recursive: true });
  const tmp = `${file}.${process.pid}.tmp`;
  await fs.writeFile(tmp, JSON.stringify({ at: registry.at, count: registry.count, titles: obj }));
  await fs.rename(tmp, file);
}

async function downloadRaw() {
  await fs.mkdir(CACHE_DIR, { recursive: true });
  const res = await fetch(DB_URL, { redirect: 'follow', signal: AbortSignal.timeout(300_000) });
  if (!res.ok) throw new Error(`Base de animes respondeu ${res.status}`);
  const buf = Buffer.from(await res.arrayBuffer());
  await fs.writeFile(RAW_FILE, buf);
  return JSON.parse(buf.toString('utf8'));
}

export async function ensureAnimeRegistry({ force = false } = {}) {
  if (cached && !force) return cached;

  if (!force) {
    try {
      const stat = await fs.stat(REGISTRY_FILE);
      if (Date.now() - stat.mtimeMs < MAX_AGE) {
        cached = await readRegistryFile(REGISTRY_FILE);
        if (cached.titles.size) return cached;
      }
    } catch {
      /* sem registro ainda */
    }
  }

  let raw;
  try {
    const stat = await fs.stat(RAW_FILE);
    if (!force && Date.now() - stat.mtimeMs < 7 * 24 * 60 * 60 * 1000) {
      raw = JSON.parse(await fs.readFile(RAW_FILE, 'utf8'));
    }
  } catch {
    /* precisa baixar */
  }
  if (!raw) raw = await downloadRaw();

  const entries = Array.isArray(raw) ? raw : raw.data || [];
  const titles = buildRegistry(entries);
  cached = { at: Date.now(), count: entries.length, titles };
  await writeRegistryFile(REGISTRY_FILE, cached);
  await fs.rm(RAW_FILE, { force: true }).catch(() => {});
  return cached;
}

export function isAnimeTitle(title, year) {
  if (!cached) return false;
  const keys = animeKeys(title);
  if (!keys.length) return false;
  const wanted = Number(year) || null;
  for (const key of keys) {
    const years = cached.titles.get(key);
    if (!years) continue;
    if (!wanted || !years.length) return true;
    if (years.some((value) => Math.abs(value - wanted) <= 1)) return true;
  }
  return false;
}

// Titulos que colidem com animes homonimos mas sao filmes/series ocidentais ou live-action.
const NOT_ANIME = new Set([
  'trouble',
  'wonderland',
  'dragon rider',
  'now and then',
  'the sound of your heart',
  'lego one piece',
  'love is blind'
]);

/**
 * Decide se um item de grupo de servico (Netflix, Disney+...) e anime.
 * `verified` contem as chaves de titulos que o provedor ja lista em categorias de anime.
 * Regras:
 *  - ano conhecido: cruza com a base de animes; titulos curtos/genéricos exigem
 *    tambem estar nas categorias de anime do provedor;
 *  - sem ano: exige estar nas categorias de anime do provedor e ser um titulo
 *    distintivo (2+ palavras e 11+ caracteres) ou uma palavra inequivoca.
 */
export function matchServiceAnime(title, year, verified) {
  if (!cached || !verified) return false;
  const wanted = Number(year) || null;
  for (const key of animeKeys(title)) {
    if (NOT_ANIME.has(key)) continue;
    const years = cached.titles.get(key);
    if (!years) continue;
    const distinctive = key.includes(' ') && key.length >= 11;
    if (wanted) {
      if (!years.length) {
        if (verified.has(key)) return true;
        continue;
      }
      if (!verified.has(key) && !distinctive) continue;
      const tolerance = distinctive ? 1 : 0;
      if (years.some((value) => Math.abs(value - wanted) <= tolerance)) return true;
      continue;
    }
    if (!verified.has(key)) continue;
    if (distinctive) return true;
    if (!key.includes(' ') && key.length >= 5 && years.length <= 3) return true;
  }
  return false;
}
