#!/usr/bin/env node
/**
 * Enriquecimento de identidade via Xtream get_vod_info.
 *
 * A listagem get_vod_streams não traz TMDB/IMDb. Este script consulta cada
 * filme com concorrência limitada, grava data/cache/meta-provider.json de
 * forma incremental (retomável) e depois o build usa esses IDs para unificar
 * títulos traduzidos entre idiomas e provedores.
 *
 * Uso:
 *   node scripts/enrich-catalog.mjs [--limit N] [--source ID] [--concurrency 6] [--force]
 *
 * Sem --limit, percorre todos os filmes ainda não consultados.
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const DATA_DIR = path.join(ROOT, 'data');
const CACHE_DIR = path.join(DATA_DIR, 'cache');
const SOURCES_FILE = path.join(DATA_DIR, 'sources.json');
const META_FILE = path.join(CACHE_DIR, 'meta-provider.json');

const args = process.argv.slice(2);
function argValue(name, fallback) {
  const index = args.indexOf(name);
  if (index >= 0 && index + 1 < args.length) return args[index + 1];
  return fallback;
}
const LIMIT = Math.max(0, Number(argValue('--limit', '0')) || 0);
const ONLY_SOURCE = argValue('--source', '');
const CONCURRENCY = Math.min(12, Math.max(1, Number(argValue('--concurrency', '6')) || 6));
const FORCE = args.includes('--force');
const TIMEOUT = 20_000;
const SAVE_EVERY = 200;

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

function readJson(file, fallback) {
  try {
    return JSON.parse(fs.readFileSync(file, 'utf8'));
  } catch {
    return fallback;
  }
}

function writeJsonAtomic(file, value) {
  const tmp = `${file}.${process.pid}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(value));
  fs.renameSync(tmp, file);
}

function xtreamBase(host) {
  let base = String(host || '').trim().replace(/\/+$/, '');
  if (!/^https?:\/\//i.test(base)) base = 'https://' + base;
  return base;
}

function parseDuration(value, seconds) {
  const direct = Number(seconds);
  if (Number.isFinite(direct) && direct > 0) return Math.round(direct);
  const text = String(value || '').trim();
  if (!text) return null;
  if (/^\d+$/.test(text)) {
    const minutes = Number(text);
    return minutes > 0 && minutes < 1000 ? minutes * 60 : null;
  }
  const parts = text.split(':').map((part) => Number(part));
  if (parts.some((part) => !Number.isFinite(part))) return null;
  if (parts.length === 3) return Math.round(parts[0] * 3600 + parts[1] * 60 + parts[2]);
  if (parts.length === 2) return Math.round(parts[0] * 60 + parts[1]);
  return null;
}

function cleanBackdrop(value) {
  const list = Array.isArray(value) ? value : [value];
  for (const entry of list) {
    const url = String(entry || '').trim();
    if (!url) continue;
    if (/^https?:\/\//i.test(url)) return url;
    if (url.startsWith('/')) return `https://image.tmdb.org/t/p/w1280${url}`;
  }
  return null;
}

function parseGenres(value) {
  const list = Array.isArray(value) ? value : String(value || '').split(/[,/|]/);
  const out = [];
  for (const entry of list) {
    const name = String(entry || '').trim();
    if (name && name.length <= 40 && !out.some((item) => item.toLowerCase() === name.toLowerCase())) out.push(name);
    if (out.length >= 8) break;
  }
  return out;
}

function parseInfo(data) {
  const info = data?.info || {};
  let tmdb = info.tmdb_id != null ? String(info.tmdb_id).trim() : '';
  if (!/^\d+$/.test(tmdb) || tmdb === '0') tmdb = '';
  let imdb = String(info.imdb_id || '').trim();
  if (!/^tt\d{5,}$/i.test(imdb)) imdb = '';
  const duration = parseDuration(info.duration, info.duration_secs);
  const backdrop = cleanBackdrop(info.backdrop_path || info.backdrop);
  const genres = parseGenres(info.genre);
  const entry = {};
  if (tmdb) entry.t = tmdb;
  if (imdb) entry.i = imdb;
  if (duration) entry.d = duration;
  if (backdrop) entry.b = backdrop;
  if (genres.length) entry.g = genres;
  return entry;
}

async function fetchInfo(source, providerId) {
  const base = xtreamBase(source.host);
  const query = new URLSearchParams({
    username: source.username,
    password: source.password,
    action: 'get_vod_info',
    vod_id: String(providerId)
  });
  const url = `${base}/player_api.php?${query}`;
  let lastError = null;
  for (let attempt = 0; attempt < 3; attempt++) {
    try {
      const res = await fetch(url, {
        signal: AbortSignal.timeout(TIMEOUT),
        headers: { 'user-agent': 'Mozilla/5.0 LunyxPlay/1.0' }
      });
      if (res.status === 404) return {};
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const text = await res.text();
      if (!text.trim()) return {};
      let data;
      try {
        data = JSON.parse(text);
      } catch {
        throw new Error('resposta não é JSON');
      }
      return parseInfo(data);
    } catch (err) {
      lastError = err;
      await sleep(400 * (attempt + 1));
    }
  }
  throw lastError || new Error('falha ao consultar');
}

async function main() {
  if (!fs.existsSync(SOURCES_FILE)) throw new Error('data/sources.json não encontrado');
  const sources = readJson(SOURCES_FILE, []).filter(
    (source) =>
      source &&
      source.type === 'xtream' &&
      !source.skipVod &&
      (!ONLY_SOURCE || source.id === ONLY_SOURCE)
  );
  if (!sources.length) throw new Error('Nenhuma fonte Xtream com VOD encontrada');

  const meta = readJson(META_FILE, null) || { updatedAt: null, sources: {} };
  if (!meta.sources || typeof meta.sources !== 'object') meta.sources = {};

  const tasks = [];
  for (const source of sources) {
    const cacheFile = path.join(CACHE_DIR, `${String(source.id).replace(/[^\w.-]/g, '_')}.json`);
    const cache = readJson(cacheFile, null);
    const items = Array.isArray(cache?.items) ? cache.items : [];
    const store = meta.sources[source.id] || (meta.sources[source.id] = {});
    let pending = 0;
    for (const item of items) {
      if (!item) continue;
      let providerId = item.providerId;
      if (!providerId) {
        const match = String(item.stream?.url || '').match(/\/(\d+)\.(?:mp4|mkv|avi|ts|m3u8)(?:\?|$)/i);
        if (match) providerId = match[1];
        else if (item.seriesId) providerId = String(item.seriesId);
      }
      if (!providerId) continue;
      if (item.kind === 'canal' || item.seriesId) continue;
      const key = String(providerId);
      if (!FORCE && Object.prototype.hasOwnProperty.call(store, key)) continue;
      tasks.push({ source, store, key });
      pending++;
      if (LIMIT && tasks.length >= LIMIT) break;
    }
    console.log(`fonte ${source.name || source.id}: ${items.length} itens, ${pending} filmes pendentes`);
    if (LIMIT && tasks.length >= LIMIT) break;
  }

  if (!tasks.length) {
    console.log('nada a fazer: todos os filmes já foram consultados');
    return;
  }

  const startedAt = Date.now();
  let cursor = 0;
  let processed = 0;
  let saved = 0;
  let hits = 0;
  let failures = 0;
  let dirty = 0;
  let lastLog = Date.now();

  const save = () => {
    meta.updatedAt = new Date().toISOString();
    writeJsonAtomic(META_FILE, meta);
    dirty = 0;
    saved++;
  };

  const workers = Array.from({ length: CONCURRENCY }, async () => {
    while (cursor < tasks.length) {
      const task = tasks[cursor++];
      try {
        const entry = await fetchInfo(task.source, task.key);
        task.store[task.key] = entry;
        if (entry.t || entry.i) hits++;
      } catch (err) {
        failures++;
        console.warn(`falha ${task.key}: ${err.message}`);
      }
      processed++;
      dirty++;
      if (dirty >= SAVE_EVERY) save();
      const now = Date.now();
      if (now - lastLog >= 10_000) {
        lastLog = now;
        const elapsed = (now - startedAt) / 1000;
        const rate = processed / elapsed;
        const remaining = tasks.length - processed;
        const eta = rate > 0 ? remaining / rate : 0;
        console.log(
          `progresso ${processed}/${tasks.length} (${((processed / tasks.length) * 100).toFixed(1)}%) · ${rate.toFixed(1)} req/s · ${hits} com TMDB/IMDb · ~${Math.ceil(eta / 60)} min restantes`
        );
      }
    }
  });

  const onSignal = () => {
    try {
      save();
    } catch {
      /* tenta novamente no próximo ciclo */
    }
    process.exit(130);
  };
  process.on('SIGINT', onSignal);
  process.on('SIGTERM', onSignal);

  await Promise.all(workers);
  save();
  const elapsed = ((Date.now() - startedAt) / 1000).toFixed(1);
  console.log(
    `enriquecimento concluído: ${processed} filmes em ${elapsed}s · ${hits} identificados · ${failures} falhas · ${saved} gravações`
  );
}

main().catch((err) => {
  console.error('enriquecimento falhou:', err.message);
  process.exitCode = 1;
});
