import { promises as fs } from 'node:fs';
import fsSync from 'node:fs';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { hashId } from './classify.js';
import { normalizeM3U } from './m3u.js';
import { fetchXtream, fetchXtreamSeries, testXtream, xtreamBase } from './xtream.js';
import {
  fetchAnimeFireCatalog,
  fetchAnimeFireDetail,
  resolveAnimeFireEpisode,
  searchAnimeFire
} from './animefire.js';
import {
  fetchHentaiLandiaCatalog,
  fetchHentaiLandiaDetail,
  resolveHentaiLandiaEpisode
} from './hentailandia.js';
import {
  catalogCounts,
  catalogStats,
  compact,
  getMediaRow,
  getSources,
  openCatalog,
  queryCatalog
} from './catalog-db.js';
import { SERVICES, serviceName, serviceOf, ADULT_GENRES } from './taxonomy.js';
import { pickSource, mediaTitle } from './media.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const DATA_DIR = path.join(ROOT, 'data');
const CACHE_DIR = path.join(DATA_DIR, 'cache');
const LISTS_DIR = path.join(DATA_DIR, 'lists');
const SOURCES_FILE = path.join(DATA_DIR, 'sources.json');
const DB_FILE = path.join(DATA_DIR, 'catalog.db');
const BUILD_SCRIPT = path.join(ROOT, 'scripts', 'catalog-build.mjs');
const BUILD_STATUS = path.join(DATA_DIR, 'catalog-build.json');

const TTL = {
  m3u: 6 * 60 * 60 * 1000,
  xtream: 2 * 60 * 60 * 1000,
  animefire: 6 * 60 * 60 * 1000,
  hentailandia: 6 * 60 * 60 * 1000
};

const DEFAULT_SOURCES = [
  {
    id: 'animefire',
    type: 'animefire',
    name: 'AnimeFire · lançamentos e filmes',
    builtin: true
  },
  {
    id: 'iptv-org-br',
    type: 'm3u',
    name: 'Canais Brasil · iptv-org',
    url: 'https://iptv-org.github.io/iptv/countries/br.m3u',
    liveOnly: true,
    builtin: true
  },
  {
    id: 'hentailandia',
    type: 'hentailandia',
    name: 'Hentai Lândia · hentai legendado',
    builtin: true
  }
];

let state = {
  sources: [],
  status: {},
  stats: null,
  version: 0,
  builtAt: 0
};
let dbHandle = null;
let dbStamp = 0;
let job = null;

export { SERVICES, serviceName, serviceOf, compact };

const ADULT_GENRE_NAMES = new Map(ADULT_GENRES.map((genre) => [genre.id, genre.name]));

/* ── diretórios e json ───────────────────────────────────── */

async function ensureDirs() {
  await fs.mkdir(DATA_DIR, { recursive: true });
  await fs.mkdir(CACHE_DIR, { recursive: true });
  await fs.mkdir(LISTS_DIR, { recursive: true });
}

async function readJson(file, fallback) {
  try {
    return JSON.parse(await fs.readFile(file, 'utf8'));
  } catch {
    return fallback;
  }
}

async function writeJson(file, value) {
  const tmp = `${file}.${process.pid}.tmp`;
  await fs.writeFile(tmp, JSON.stringify(value));
  await fs.rename(tmp, file);
}

export async function loadSources() {
  await ensureDirs();
  let list = await readJson(SOURCES_FILE, null);
  if (!Array.isArray(list)) {
    list = DEFAULT_SOURCES.map((s) => ({ ...s }));
    await writeJson(SOURCES_FILE, list);
  } else if (!list.some((source) => source && source.type === 'animefire')) {
    list.push({ ...DEFAULT_SOURCES[0] });
    await writeJson(SOURCES_FILE, list);
  }
  if (!list.some((source) => source && source.type === 'hentailandia')) {
    const source = DEFAULT_SOURCES.find((entry) => entry.type === 'hentailandia');
    if (source) {
      list.push({ ...source });
      await writeJson(SOURCES_FILE, list);
    }
  }
  return list;
}

async function saveSources(list) {
  await writeJson(SOURCES_FILE, list);
  state.sources = list;
}

function cacheFile(id) {
  return path.join(CACHE_DIR, `${String(id).replace(/[^\w.-]/g, '_')}.json`);
}

async function readCache(id) {
  return readJson(cacheFile(id), null);
}

async function writeCache(id, cache) {
  await writeJson(cacheFile(id), cache);
}

/* ── banco do catálogo ───────────────────────────────────── */

function dbFileStamp() {
  try {
    return fsSync.statSync(DB_FILE).mtimeMs;
  } catch {
    return 0;
  }
}

function catalogDb() {
  const stamp = dbFileStamp();
  if (!stamp) throw new Error('Catálogo ainda não foi construído');
  if (dbHandle && stamp === dbStamp) return dbHandle;
  if (dbHandle) {
    try {
      dbHandle.close();
    } catch {
      /* handle antigo já pode estar fechado */
    }
  }
  dbHandle = openCatalog(DB_FILE);
  dbStamp = stamp;
  return dbHandle;
}

function buildStatusFile() {
  try {
    const raw = JSON.parse(fsSync.readFileSync(BUILD_STATUS, 'utf8'));
    return raw;
  } catch {
    return null;
  }
}

function loadStatusStore() {
  try {
    return JSON.parse(fsSync.readFileSync(path.join(DATA_DIR, 'source-status.json'), 'utf8'));
  } catch {
    return {};
  }
}

function saveStatusStore(status) {
  try {
    fsSync.writeFileSync(path.join(DATA_DIR, 'source-status.json'), JSON.stringify(status));
  } catch {
    /* status é informativo */
  }
}

function sourceStatusEntries() {
  const saved = loadStatusStore();
  const out = {};
  for (const source of state.sources) {
    out[source.id] = saved[source.id] || { count: 0, at: null, error: null };
  }
  return out;
}

function spawnBuild() {
  return new Promise((resolve, reject) => {
    const child = spawn(process.execPath, [BUILD_SCRIPT], {
      cwd: ROOT,
      env: { ...process.env, NODE_OPTIONS: '--max-old-space-size=700' },
      stdio: ['ignore', 'ignore', 'pipe']
    });
    let stderr = '';
    child.stderr?.on('data', (chunk) => {
      stderr += String(chunk);
      if (stderr.length > 8000) stderr = stderr.slice(-8000);
    });
    child.on('error', reject);
    child.on('exit', (code) => {
      if (code === 0) resolve(true);
      else reject(new Error(stderr.trim().split('\n').slice(-3).join(' ') || `build saiu com código ${code}`));
    });
  });
}

async function refreshSourceCaches({ force = false } = {}) {
  const sources = await loadSources();
  state.sources = sources;
  const status = sourceStatusEntries();
  const now = Date.now();

  for (const source of sources) {
    const cache = await readCache(source.id);
    const ttl = TTL[source.type] || TTL.m3u;
    if (!force && cache?.items?.length && now - (cache.at || 0) < ttl) {
      status[source.id] = { count: cache.count || cache.items.length, at: cache.at || null, error: null };
      continue;
    }
    try {
      const items = await fetchSourceItems(source);
      await writeCache(source.id, { at: Date.now(), count: items.length, items });
      status[source.id] = { count: items.length, at: Date.now(), error: null };
    } catch (err) {
      status[source.id] = {
        count: cache?.count || cache?.items?.length || 0,
        at: cache?.at || null,
        error: err.message,
        stale: !!cache
      };
    }
  }
  state.status = status;
  saveStatusStore(status);
}

/**
 * Garante que existe banco para responder. Constrói na primeira vez e quando
 * o administrador pede atualização.
 */
export async function ensureCatalog({ force = false } = {}) {
  await ensureDirs();
  if (!state.sources.length) state.sources = await loadSources();
  if (!dbFileStamp()) {
    await refreshSourceCaches();
    await spawnBuild();
  } else if (force) {
    await refreshSourceCaches();
    await spawnBuild();
  }
  const db = catalogDb();
  const meta = readMetaSafe(db);
  state.stats = meta.stats || null;
  state.version = meta.version || dbStamp;
  state.builtAt = meta.builtAt || dbStamp;
  if (!Object.keys(state.status).length) {
    state.status =
      meta.sourcesStatus && typeof meta.sourcesStatus === 'object' ? meta.sourcesStatus : sourceStatusEntries();
  }
  return state;
}

function readMetaSafe(db) {
  try {
    const rows = db.prepare('SELECT key, value FROM meta').all();
    const out = {};
    for (const row of rows) {
      try {
        out[row.key] = JSON.parse(row.value);
      } catch {
        out[row.key] = row.value;
      }
    }
    return out;
  } catch {
    return {};
  }
}

export function getState() {
  return state;
}

/* ── consultas ───────────────────────────────────────────── */

function db() {
  return catalogDb();
}

export function counts(allowAdult = true) {
  return catalogCounts(db(), allowAdult);
}

export function query(filters = {}) {
  const result = queryCatalog(db(), filters);
  return {
    ...result,
    services: result.services.map((entry) => ({ ...entry, name: serviceName(entry.id) || entry.id })),
    genres: result.genres.map((entry) => ({
      ...entry,
      name: ADULT_GENRE_NAMES.get(entry.id) || entry.id
    }))
  };
}

function serviceCounts(list) {
  const seen = new Map();
  for (const item of list) {
    if (!item.service) continue;
    seen.set(item.service, (seen.get(item.service) || 0) + 1);
  }
  return SERVICES.filter((service) => seen.has(service.id)).map((service) => ({
    id: service.id,
    name: service.name,
    count: seen.get(service.id)
  }));
}

function selectHome(dbHandle, where, params, limit = 18) {
  return dbHandle
    .prepare(
      `SELECT id, title, kind, year, poster, backdrop, genres, rating, audio_mode, audios, audio_langs, subtitles, qualities, versions, service, service_name, anime, adult, adult_genre, group_name, plot, container, episode_count, series_id, added_at, tmdb_id, imdb_id, original_title, titles, duration, provider, provider_id, series_ids, episodes, adult_blocked
       FROM media WHERE ${where}
       ORDER BY year DESC, added_at DESC, title COLLATE NOCASE ASC
       LIMIT ?`
    )
    .all(...params, limit)
    .map((row) => compact(rowFromRow(row)));
}

function rowFromRow(row) {
  return {
    id: row.id,
    title: row.title,
    kind: row.kind,
    year: row.year || null,
    poster: row.poster || null,
    backdrop: row.backdrop || null,
    genres: parseJsonSafe(row.genres, []),
    rating: row.rating || null,
    audio: row.audio_mode || null,
    audios: parseJsonSafe(row.audios, []),
    audioLangs: parseJsonSafe(row.audio_langs, []),
    subtitles: parseJsonSafe(row.subtitles, []),
    qualities: parseJsonSafe(row.qualities, []),
    versions: row.versions || 1,
    service: row.service || null,
    serviceName: row.service_name || null,
    anime: !!row.anime,
    adult: !!row.adult,
    adultGenre: row.adult_genre || null,
    adultBlocked: !!row.adult_blocked,
    group: row.group_name || null,
    plot: row.plot || '',
    sourceId: row.source_id || null,
    sourceName: row.source_name || null,
    container: row.container || null,
    episodeCount: row.episode_count || 0,
    seriesId: row.series_id || null,
    addedAt: row.added_at || null,
    tmdbId: row.tmdb_id || null,
    imdbId: row.imdb_id || null,
    originalTitle: row.original_title || null,
    titles: parseJsonSafe(row.titles, []),
    duration: row.duration || null,
    provider: row.provider || null,
    providerId: row.provider_id || null,
    seriesIds: parseJsonSafe(row.series_ids, []),
    episodes: parseJsonSafe(row.episodes, null)
  };
}

function parseJsonSafe(value, fallback) {
  if (value == null) return fallback;
  try {
    return JSON.parse(value);
  } catch {
    return fallback;
  }
}

export function home(allowAdult = true) {
  const handle = db();
  const canAdult = allowAdult !== false;
  const base = `adult = 0 AND adult_blocked = 0`;
  const anime = `(${base} AND anime = 1)`;
  const rows = [];
  const push = (id, title, subtitle, where, params, wide = false) => {
    const items = selectHome(handle, where, params);
    if (items.length) rows.push({ id, title, subtitle, wide, items });
  };

  const hasServices = !!handle.prepare('SELECT 1 AS found FROM media WHERE service IS NOT NULL LIMIT 1').get();
  let serviceCountMap = new Map();
  let services = [];
  if (hasServices) {
    const serviceRows = handle
      .prepare(`SELECT service, COUNT(*) AS count FROM media WHERE service IS NOT NULL AND adult = 0 GROUP BY service`)
      .all();
    serviceCountMap = new Map(serviceRows.map((row) => [row.service, row.count]));
    services = SERVICES.filter((service) => serviceCountMap.has(service.id)).map((service) => ({
      id: service.id,
      name: service.name,
      count: serviceCountMap.get(service.id)
    }));
  }

  push('animes-2026', 'Animes de 2026', 'Temporada atual, legendado e dublado', `${anime} AND year >= 2026`, []);
  push('animes-leg', 'Animes legendados', 'Áudio original com legenda em PT', `${anime} AND audios LIKE ?`, ['%"legendado"%']);
  push('animes-dub', 'Animes dublados', 'Para maratonar sem legenda', `${anime} AND audios LIKE ?`, ['%"dublado"%']);
  push('animes-novo', 'Animes', 'Tudo o que chegou', anime, []);

  push('filmes-novos', 'Filmes recentes', 'Lançamentos do catálogo', `${base} AND kind = 'filme' AND year >= 2024`, []);
  push('filmes-dub', 'Filmes dublados', 'Áudio em português', `${base} AND kind = 'filme' AND audios LIKE ?`, ['%"dublado"%']);

  const serviceRow = (id, serviceId, title, subtitle) => {
    if (!serviceCountMap.has(serviceId)) return;
    push(id, title, subtitle, `${base} AND service = ?`, [serviceId]);
  };
  serviceRow('svc-netflix', 'netflix', 'Netflix', 'Filmes e séries do catálogo Netflix');
  serviceRow('svc-prime', 'prime', 'Prime Video', 'Amazon Prime Video em um só lugar');
  serviceRow('svc-disney', 'disney', 'Disney+', 'Disney, Pixar, Marvel e Star Wars');
  serviceRow('svc-max', 'max', 'MAX', 'HBO Max e originais');
  serviceRow('svc-globoplay', 'globoplay', 'Globoplay', 'Novelas, séries e originais');
  serviceRow('svc-apple', 'apple', 'Apple TV+', 'Originais Apple');
  serviceRow('svc-star', 'star', 'Star+', 'Séries e filmes Star');
  serviceRow('svc-viki', 'viki', 'Viki', 'Doramas asiáticos legendados');
  serviceRow('svc-paramount', 'paramount', 'Paramount+', 'Paramount, MTV e Showtime');
  serviceRow('svc-telecine', 'telecine', 'Telecine', 'Filmes Telecine');

  push('filmes', 'Filmes', 'Catálogo completo', `${base} AND kind = 'filme'`, []);
  push('doramas', 'Doramas', 'Coreanos, japoneses e chineses', `${base} AND kind = 'dorama'`, []);
  push('series', 'Séries', 'Temporadas completas', `${base} AND kind = 'serie'`, []);
  push('canais', 'Canais ao vivo', 'Aberto agora', `${base} AND kind = 'canal'`, [], true);

  const featuredWhere = `${base} AND poster IS NOT NULL AND kind <> 'canal'`;
  let featured =
    selectHome(handle, `${featuredWhere} AND anime = 1 AND year >= 2025`, [], 1)[0] ||
    selectHome(handle, `${featuredWhere} AND anime = 1`, [], 1)[0] ||
    selectHome(handle, featuredWhere, [], 1)[0] ||
    null;

  const stats = state.stats || {};

  const languageRows = handle
    .prepare(
      `SELECT lang AS id, COUNT(*) AS count FROM sources
       WHERE lang IS NOT NULL AND lang <> '' AND lang <> 'und'
       GROUP BY lang ORDER BY count DESC LIMIT 40`
    )
    .all();

  return {
    version: state.version,
    builtAt: state.builtAt,
    adult: canAdult,
    counts: counts(canAdult),
    services,
    languages: languageRows.map((row) => ({ id: row.lang || row.id, count: row.count })),
    rows,
    featured: featured || null,
    sources: state.sources.map((source) => ({
      id: source.id,
      name: source.name,
      type: source.type,
      builtin: !!source.builtin,
      liveOnly: !!source.liveOnly,
      portuguese: !!source.portuguese,
      ...(state.status[source.id] || {})
    })),
    catalog: stats
  };
}

/* ── item e episódios ────────────────────────────────────── */

function sourceConfig(id) {
  return state.sources.find((source) => source.id === id) || null;
}

function episodeLabel(raw, episode) {
  const clean = mediaTitle(String(raw || ''));
  const match = /S\d{1,2}\s*E\d{1,4}\s*[-–—:.]?\s*(.+)$/i.exec(clean);
  if (match && match[1] && !/^epis[oó]dio\s*\d+$/i.test(match[1].trim())) return match[1].trim();
  return `Episódio ${episode}`;
}

function mergeEpisodeSources(versions) {
  const map = new Map();
  for (const entry of versions) {
    if (!entry || !Array.isArray(entry.list)) continue;
    for (const episode of entry.list) {
      const key = `${episode.season}:${episode.episode}`;
      let target = map.get(key);
      if (!target) {
        target = {
          season: episode.season,
          episode: episode.episode,
          title: episodeLabel(episode.title, episode.episode),
          poster: episode.poster || null,
          sources: []
        };
        map.set(key, target);
      }
      target.sources.push({
        url: episode.url,
        container: episode.container || 'mp4',
        lang: entry.version.lang,
        langLabel: entry.version.langLabel,
        flag: entry.version.flag,
        mode: entry.version.mode,
        quality: entry.version.quality,
        seriesId: entry.version.seriesId
      });
      if (!target.poster && episode.poster) target.poster = episode.poster;
      if (entry.version.lang === 'pt-BR' && episode.title) target.title = episodeLabel(episode.title, episode.episode);
    }
  }

  const episodes = [...map.values()].sort((a, b) => a.season - b.season || a.episode - b.episode);
  for (const episode of episodes) {
    const ranked = episode.sources.slice().sort((a, b) => {
      const rank = (source) =>
        (source.lang === 'pt-BR' ? 100 : source.lang === 'pt-PT' ? 80 : source.lang === 'und' ? 20 : 0) +
        (source.mode === 'dublado' ? 30 : 0);
      return rank(b) - rank(a);
    });
    const chosen = ranked[0] || null;
    episode.url = chosen?.url || null;
    episode.container = chosen?.container || null;
    episode.audio = chosen?.mode === 'dublado' ? 'dublado' : chosen?.mode === 'legendado' ? 'legendado' : null;
    episode.lang = chosen?.lang || null;
    episode.sources = ranked;
  }
  return episodes;
}

async function seriesEpisodes(media) {
  const sources = await Promise.resolve(media.sources || []);
  const versions = sources
    .filter((source) => source.seriesId)
    .sort((a, b) => {
      const rank = (source) => (source.lang === 'pt-BR' ? 0 : source.lang === 'pt-PT' ? 1 : source.lang === 'und' ? 3 : 2);
      return rank(a) - rank(b);
    })
    .slice(0, 4);

  const results = await Promise.all(
    versions.map(async (version) => {
      const config = sourceConfig(version.sourceId);
      if (!config) return null;
      try {
        const list = await fetchXtreamSeries(config, version.seriesId);
        return { version, list };
      } catch {
        return null;
      }
    })
  );

  return mergeEpisodeSources(results.filter(Boolean));
}

export async function getItem(id) {
  const handle = db();
  const media = getMediaRow(handle, id);
  if (!media) return null;

  const sources = getSources(handle, media.id);
  const item = { ...media, sources };
  const playable = sources.find((source) => source.url) || null;
  item.stream = playable ? { type: 'auto', url: playable.url } : null;
  item.sourceId = playable?.sourceId || null;
  item.sourceName = playable?.sourceName || null;
  item.container = playable?.container || item.container;

  if (item.provider === 'hentailandia' && item.providerId) {
    try {
      const detail = await fetchHentaiLandiaDetail(item.providerId);
      item.title = detail.title || item.title;
      item.plot = detail.plot || item.plot || null;
      item.poster = detail.poster || item.poster;
      item.rating = detail.rating || item.rating || null;
      item.audios = detail.audios.length ? [...new Set([...item.audios, ...detail.audios])] : item.audios;
      item.format = detail.format || item.format;
      item.genres = detail.genres;
      item.uncensored = !!detail.uncensored;
      item.episodes = detail.episodes;
    } catch (err) {
      item.episodes = item.episodes || [];
      item.episodesError = err.message;
    }
    return item;
  }

  if (item.provider === 'animefire' && item.providerId) {
    try {
      const detail = await fetchAnimeFireDetail(item.providerId);
      item.title = detail.title || item.title;
      item.plot = detail.plot || item.plot || null;
      item.poster = detail.poster || item.poster;
      item.rating = detail.rating || item.rating || null;
      item.year = item.year || detail.year || null;
      item.audios = detail.audios.length ? [...new Set([...item.audios, ...detail.audios])] : item.audios;
      item.format = detail.format || item.format;
      item.status = detail.status || item.status;
      item.episodes = detail.episodes;
    } catch (err) {
      item.episodes = [];
      item.episodesError = err.message;
    }
    return item;
  }

  if (item.episodes?.length) return item;

  if (item.seriesIds?.length || item.seriesId) {
    try {
      const episodes = await seriesEpisodes(item);
      item.episodes = episodes;
      if (episodes.length) item.episodeCount = episodes.length;
    } catch (err) {
      item.episodes = [];
      item.episodesError = err.message;
    }
  }

  return item;
}

export async function resolveStream(episodeId) {
  if (String(episodeId || '').startsWith('hl:')) {
    return resolveHentaiLandiaEpisode(episodeId);
  }
  return resolveAnimeFireEpisode(episodeId);
}

export async function searchCatalog(term, { allowAdult = true } = {}) {
  const handle = db();
  const local = queryCatalog(handle, { q: term, limit: 120, allowAdult, lite: true });
  if (local.total >= 10) return local;

  let remote = [];
  try {
    remote = await searchAnimeFire(term);
  } catch {
    /* busca remota opcional */
  }
  if (!remote.length) return local;

  const seen = new Set(local.items.map((item) => item.id));
  const extra = remote.filter((item) => !seen.has(item.id)).map(compact);
  return {
    ...local,
    total: local.total + extra.length,
    items: [...local.items, ...extra].slice(0, 120)
  };
}

/* ── fontes ──────────────────────────────────────────────── */

async function fetchSourceItems(source) {
  if (source.type === 'animefire') return fetchAnimeFireCatalog();
  if (source.type === 'hentailandia') return fetchHentaiLandiaCatalog();
  if (source.type === 'xtream') return fetchXtream(source);
  let text = source.content;
  const readMirror = async () => {
    if (!source.file) return '';
    try {
      return await fs.readFile(path.join(DATA_DIR, source.file), 'utf8');
    } catch {
      return '';
    }
  };
  if (!text && source.url) {
    try {
      const res = await fetch(source.url, {
        signal: AbortSignal.timeout(120_000),
        headers: { 'user-agent': 'Mozilla/5.0 LunyxPlay/1.0', accept: '*/*' }
      });
      if (!res.ok) throw new Error(`Lista respondeu ${res.status}`);
      text = await res.text();
    } catch (err) {
      text = await readMirror();
      if (!text) throw err;
    }
  }
  if (!text) text = await readMirror();
  if (!text) throw new Error('Lista vazia');
  const items = normalizeM3U(text, source);
  if (!items.length) throw new Error('Nenhum item válido encontrado na lista');
  return items;
}

export async function addSource(input) {
  await ensureDirs();
  const type = input.type === 'xtream' ? 'xtream' : 'm3u';
  const name = String(input.name || '').trim() || (type === 'xtream' ? 'Painel Xtream' : 'Minha lista');

  if (type === 'm3u' && !input.url && !input.content) {
    throw new Error('Informe a URL da lista M3U ou cole o conteúdo');
  }
  if (type === 'xtream' && (!input.host || !input.username || !input.password)) {
    throw new Error('Informe host, usuário e senha do painel');
  }

  const id = `src_${hashId(name, input.url || input.host || '', Date.now())}`;
  const source = {
    id,
    type,
    name,
    createdAt: new Date().toISOString()
  };

  if (input.skipLive) source.skipLive = true;
  if (input.skipVod) source.skipVod = true;
  if (input.skipAdult) source.skipAdult = true;
  if (input.portuguese) source.portuguese = true;

  if (type === 'm3u') {
    if (input.url) source.url = String(input.url).trim();
    if (input.liveOnly) source.liveOnly = true;
  } else {
    source.host = xtreamBase(input.host);
    source.username = String(input.username).trim();
    source.password = String(input.password);
    await testXtream(source);
  }

  if (type === 'm3u' && input.content) {
    const file = path.join('lists', `${id}.m3u`);
    await fs.writeFile(path.join(DATA_DIR, file), String(input.content));
    source.file = file;
  }

  const items = await fetchSourceItems(source);
  if (!items.length) throw new Error('Nenhum item encontrado nessa fonte');

  const sources = await loadSources();
  sources.push(source);
  await saveSources(sources);
  await writeCache(id, { at: Date.now(), count: items.length, items });
  state.sources = sources;
  startBuild();
  return { source, count: items.length };
}

export async function removeSource(id) {
  const sources = await loadSources();
  const next = sources.filter((s) => s.id !== id);
  if (next.length === sources.length) throw new Error('Fonte não encontrada');
  await saveSources(next);
  await fs.rm(cacheFile(id), { force: true });
  const src = sources.find((s) => s.id === id);
  if (src?.file) await fs.rm(path.join(DATA_DIR, src.file), { force: true });
  state.sources = next;
  startBuild();
  return { ok: true };
}

export function startBuild() {
  if (job && job.state === 'building') return job;
  job = { state: 'building', startedAt: Date.now(), message: 'Unificando catálogo' };
  spawnBuild()
    .then(() => {
      job = { ...job, state: 'done', finishedAt: Date.now(), message: 'Catálogo atualizado' };
      dbHandle = null;
    })
    .catch((err) => {
      job = { ...job, state: 'error', finishedAt: Date.now(), message: err.message };
    });
  return job;
}

export function startRefresh() {
  if (job && (job.state === 'refreshing' || job.state === 'building')) return job;
  job = { state: 'refreshing', startedAt: Date.now(), message: 'Sincronizando fontes' };
  (async () => {
    try {
      await refreshSourceCaches({ force: true });
      job = { ...job, state: 'building', message: 'Unificando catálogo' };
      await spawnBuild();
      job = { ...job, state: 'done', finishedAt: Date.now(), message: 'Catálogo atualizado' };
      dbHandle = null;
    } catch (err) {
      job = { ...job, state: 'error', finishedAt: Date.now(), message: err.message };
    }
  })();
  return job;
}

const ACTIVE_BUILD_STATES = new Set(['starting', 'loading', 'clustering']);

export function catalogJob() {
  const build = buildStatusFile();
  if (!job && build && ACTIVE_BUILD_STATES.has(build.state)) {
    job = { state: 'building', startedAt: build.startedAt, message: build.message };
  }
  return {
    job: job || { state: 'idle' },
    build,
    stats: (() => {
      try {
        return catalogStats(catalogDb());
      } catch {
        return null;
      }
    })(),
    sources: state.sources.map((source) => ({
      id: source.id,
      name: source.name,
      type: source.type,
      builtin: !!source.builtin,
      liveOnly: !!source.liveOnly,
      portuguese: !!source.portuguese,
      ...(state.status[source.id] || {})
    }))
  };
}

export async function refreshSource(id) {
  const sources = await loadSources();
  const source = sources.find((entry) => entry.id === id);
  if (!source) throw new Error('Fonte não encontrada');
  state.sources = sources;
  try {
    const items = await fetchSourceItems(source);
    await writeCache(id, { at: Date.now(), count: items.length, items });
    state.status[id] = { count: items.length, at: Date.now(), error: null };
  } catch (err) {
    const cache = await readCache(id);
    state.status[id] = {
      count: cache?.count || cache?.items?.length || 0,
      at: cache?.at || null,
      error: err.message,
      stale: !!cache
    };
  }
  startBuild();
  return state.status[id];
}

export async function refreshAll() {
  return startRefresh();
}

export function catalogSummary() {
  try {
    return catalogStats(catalogDb());
  } catch {
    return null;
  }
}

export { pickSource };
