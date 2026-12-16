/**
 * Camada de leitura do catálogo unificado em SQLite (node:sqlite).
 *
 * O portal nunca carrega os 200k registros do fornecedor em memória: as
 * consultas são paginadas no banco. O arquivo é escrito pelo script de build
 * (scripts/catalog-build.mjs) e trocado de forma atômica.
 */
import { DatabaseSync } from 'node:sqlite';

export const SCHEMA = `
CREATE TABLE IF NOT EXISTS media (
  id TEXT PRIMARY KEY,
  title TEXT NOT NULL,
  original_title TEXT,
  titles TEXT NOT NULL,
  search TEXT NOT NULL,
  year INTEGER,
  kind TEXT NOT NULL,
  poster TEXT,
  backdrop TEXT,
  plot TEXT,
  genres TEXT,
  rating REAL,
  duration INTEGER,
  tmdb_id TEXT,
  imdb_id TEXT,
  service TEXT,
  service_name TEXT,
  anime INTEGER NOT NULL DEFAULT 0,
  adult INTEGER NOT NULL DEFAULT 0,
  adult_genre TEXT,
  adult_blocked INTEGER NOT NULL DEFAULT 0,
  group_name TEXT,
  container TEXT,
  provider TEXT,
  provider_id TEXT,
  series_id TEXT,
  series_ids TEXT,
  episode_count INTEGER NOT NULL DEFAULT 0,
  episodes TEXT,
  audio_mode TEXT,
  audios TEXT,
  audio_langs TEXT,
  subtitles TEXT,
  qualities TEXT,
  versions INTEGER NOT NULL DEFAULT 1,
  added_at INTEGER
);

CREATE TABLE IF NOT EXISTS sources (
  id TEXT PRIMARY KEY,
  media_id TEXT NOT NULL,
  raw_id TEXT NOT NULL,
  source_id TEXT,
  source_name TEXT,
  provider TEXT,
  provider_id TEXT,
  series_id TEXT,
  lang TEXT,
  mode TEXT,
  subs TEXT,
  quality TEXT,
  codec TEXT,
  container TEXT,
  url TEXT,
  group_name TEXT,
  adult INTEGER NOT NULL DEFAULT 0,
  adult_blocked INTEGER NOT NULL DEFAULT 0,
  added_at INTEGER
);

CREATE TABLE IF NOT EXISTS aliases (
  raw_id TEXT PRIMARY KEY,
  media_id TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS meta (
  key TEXT PRIMARY KEY,
  value TEXT
);

CREATE INDEX IF NOT EXISTS idx_media_kind ON media(kind, adult, adult_blocked);
CREATE INDEX IF NOT EXISTS idx_media_year ON media(year);
CREATE INDEX IF NOT EXISTS idx_media_added ON media(added_at);
CREATE INDEX IF NOT EXISTS idx_media_rating ON media(rating);
CREATE INDEX IF NOT EXISTS idx_media_service ON media(service);
CREATE INDEX IF NOT EXISTS idx_media_adult ON media(adult, adult_genre);
CREATE INDEX IF NOT EXISTS idx_media_list ON media(adult, adult_blocked, kind, year DESC, added_at DESC);
CREATE INDEX IF NOT EXISTS idx_media_anime ON media(adult, adult_blocked, anime, year DESC);
CREATE INDEX IF NOT EXISTS idx_media_adult_list ON media(adult, adult_blocked, adult_genre, year DESC);
CREATE INDEX IF NOT EXISTS idx_sources_media ON sources(media_id);
CREATE INDEX IF NOT EXISTS idx_sources_raw ON sources(raw_id);
CREATE INDEX IF NOT EXISTS idx_sources_lang ON sources(lang);
CREATE INDEX IF NOT EXISTS idx_aliases_media ON aliases(media_id);
`;

const COLUMNS =
  'id, title, original_title, titles, year, kind, poster, backdrop, plot, genres, rating, duration, tmdb_id, imdb_id, service, service_name, anime, adult, adult_genre, adult_blocked, group_name, container, provider, provider_id, series_id, series_ids, episode_count, episodes, audio_mode, audios, audio_langs, subtitles, qualities, versions, added_at';

function parseJson(value, fallback) {
  if (!value) return fallback;
  try {
    return JSON.parse(value);
  } catch {
    return fallback;
  }
}

export function openCatalog(file) {
  const db = new DatabaseSync(file);
  return db;
}

export function readMeta(db) {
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
}

export function mediaFromRow(row) {
  if (!row) return null;
  return {
    id: row.id,
    title: row.title,
    originalTitle: row.original_title || null,
    titles: parseJson(row.titles, []),
    year: row.year || null,
    kind: row.kind,
    poster: row.poster || null,
    backdrop: row.backdrop || null,
    plot: row.plot || '',
    genres: parseJson(row.genres, []),
    rating: row.rating || null,
    duration: row.duration || null,
    tmdbId: row.tmdb_id || null,
    imdbId: row.imdb_id || null,
    service: row.service || null,
    serviceName: row.service_name || null,
    anime: !!row.anime,
    adult: !!row.adult,
    adultGenre: row.adult_genre || null,
    adultBlocked: !!row.adult_blocked,
    group: row.group_name || null,
    container: row.container || null,
    provider: row.provider || null,
    providerId: row.provider_id || null,
    seriesId: row.series_id || null,
    seriesIds: parseJson(row.series_ids, []),
    episodeCount: row.episode_count || 0,
    episodes: parseJson(row.episodes, null),
    audio: row.audio_mode || null,
    audios: parseJson(row.audios, []),
    audioLangs: parseJson(row.audio_langs, []),
    subtitles: parseJson(row.subtitles, []),
    qualities: parseJson(row.qualities, []),
    versions: row.versions || 1,
    addedAt: row.added_at || null
  };
}

export function sourceFromRow(row, mediaId) {
  return {
    id: row.id,
    mediaId,
    rawId: row.raw_id,
    sourceId: row.source_id,
    sourceName: row.source_name || null,
    provider: row.provider || null,
    providerId: row.provider_id || null,
    seriesId: row.series_id || null,
    lang: row.lang || 'und',
    mode: row.mode || 'original',
    subs: parseJson(row.subs, []),
    quality: row.quality || null,
    codec: row.codec || null,
    container: row.container || null,
    url: row.url || null,
    group: row.group_name || null,
    adult: !!row.adult,
    adultBlocked: !!row.adult_blocked,
    addedAt: row.added_at || null
  };
}

export function getMediaRow(db, id) {
  if (!id) return null;
  const direct = db.prepare(`SELECT ${COLUMNS} FROM media WHERE id = ?`).get(id);
  if (direct) return mediaFromRow(direct);
  const alias = db.prepare('SELECT media_id FROM aliases WHERE raw_id = ?').get(id);
  if (!alias) return null;
  const row = db.prepare(`SELECT ${COLUMNS} FROM media WHERE id = ?`).get(alias.media_id);
  return mediaFromRow(row);
}

export function getSources(db, mediaId) {
  const rows = db
    .prepare(
      'SELECT id, raw_id, source_id, source_name, provider, provider_id, series_id, lang, mode, subs, quality, codec, container, url, group_name, adult, adult_blocked, added_at FROM sources WHERE media_id = ?'
    )
    .all(mediaId);
  return rows.map((row) => sourceFromRow(row, mediaId));
}

export function compact(item) {
  return {
    id: item.id,
    title: item.title,
    kind: item.kind,
    audio: item.audio || null,
    audios: item.audios || null,
    audioLangs: item.audioLangs || null,
    subtitles: item.subtitles || null,
    qualities: item.qualities || null,
    versions: item.versions || 1,
    year: item.year || null,
    group: item.group || null,
    service: item.service || null,
    serviceName: item.serviceName || null,
    anime: item.kind === 'anime' || !!item.anime,
    adult: !!item.adult,
    adultGenre: item.adultGenre || null,
    poster: item.poster || null,
    backdrop: item.backdrop || null,
    genres: item.genres || null,
    plot: item.plot ? String(item.plot).slice(0, 320) : null,
    rating: item.rating || null,
    sourceId: item.sourceId || null,
    sourceName: item.sourceName || null,
    container: item.container || null,
    episodeCount: item.episodeCount || 0,
    seriesId: item.seriesId || null
  };
}

/* ── filtros ─────────────────────────────────────────────── */

export const KIND_CLAUSE = {
  anime: `anime = 1`,
  filme: `kind = 'filme'`,
  serie: `kind = 'serie'`,
  dorama: `kind = 'dorama'`,
  canal: `kind = 'canal'`
};

function normalizeTerm(term) {
  return String(term || '')
    .normalize('NFD')
    .replace(/\p{M}+/gu, '')
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim();
}

/**
 * Monta WHERE + params a partir dos filtros da API.
 * skip permite omitir uma faceta do próprio filtro (para calcular contagens).
 */
export function buildFilter(filters = {}, skip = null) {
  const clauses = [];
  const params = [];
  const allowAdult = filters.allowAdult !== false;
  const section = filters.section || '';
  const kind = filters.kind || '';
  const adultOnly = allowAdult && (section === 'adulto' || filters.adult === 'only');

  if (skip !== 'adult') {
    clauses.push('adult = ?');
    params.push(adultOnly ? 1 : 0);
    clauses.push('adult_blocked = 0');
  }

  const kindFilter = kind && KIND_CLAUSE[kind] ? kind : section && KIND_CLAUSE[section] ? section : '';
  if (skip !== 'kind' && kindFilter) {
    clauses.push(KIND_CLAUSE[kindFilter]);
  }

  if (skip !== 'service' && filters.service && filters.service !== 'all') {
    clauses.push('service = ?');
    params.push(filters.service);
  }

  if (skip !== 'year' && filters.year && filters.year !== 'all') {
    clauses.push('year = ?');
    params.push(Number(filters.year));
  }

  if (skip !== 'audio' && filters.audio && filters.audio !== 'all') {
    clauses.push(`audios LIKE ?`);
    params.push(`%"${filters.audio}"%`);
  }

  if (skip !== 'genre' && filters.genre && filters.genre !== 'all') {
    clauses.push('adult_genre = ?');
    params.push(filters.genre);
  }

  if (skip !== 'q' && filters.q) {
    const tokens = normalizeTerm(filters.q).split(' ').filter(Boolean).slice(0, 6);
    for (const token of tokens) {
      clauses.push('search LIKE ?');
      params.push(`%${token}%`);
    }
  }

  return { sql: clauses.length ? `WHERE ${clauses.join(' AND ')}` : '', params };
}

function orderFor(sort) {
  if (sort === 'az') return 'ORDER BY title COLLATE NOCASE ASC';
  if (sort === 'rating') return 'ORDER BY (rating IS NULL), rating DESC, year DESC';
  return 'ORDER BY year DESC, added_at DESC, title COLLATE NOCASE ASC';
}

function andClause(sql, clause) {
  return sql ? `${sql} AND ${clause}` : `WHERE ${clause}`;
}

export function queryCatalog(db, filters = {}) {
  const limit = Math.min(Number(filters.limit) || 60, 120);
  const offset = Math.max(Number(filters.offset) || 0, 0);
  const full = buildFilter(filters);
  const rows = db.prepare(`SELECT ${COLUMNS} FROM media ${full.sql} ${orderFor(filters.sort)} LIMIT ? OFFSET ?`).all(...full.params, limit, offset);
  const total = db.prepare(`SELECT COUNT(*) AS total FROM media ${full.sql}`).get(...full.params).total;

  if (filters.lite) {
    return {
      total,
      adultAllowed: filters.allowAdult !== false,
      years: [],
      services: [],
      genres: [],
      kinds: { filme: 0, serie: 0, anime: 0, dorama: 0, canal: 0 },
      items: rows.map((row) => compact(mediaFromRow(row)))
    };
  }

  const yearsFilter = buildFilter(filters, 'year');
  const years = db
    .prepare(
      `SELECT year, COUNT(*) AS count FROM media ${andClause(yearsFilter.sql, 'year IS NOT NULL')} GROUP BY year ORDER BY year DESC LIMIT 10`
    )
    .all(...yearsFilter.params);

  const serviceFilter = buildFilter(filters, 'service');
  const services = db
    .prepare(
      `SELECT service, COUNT(*) AS count FROM media ${andClause(serviceFilter.sql, 'service IS NOT NULL')} GROUP BY service ORDER BY count DESC`
    )
    .all(...serviceFilter.params);

  const genreFilter = buildFilter(filters, 'genre');
  const genres = db
    .prepare(
      `SELECT adult_genre AS id, COUNT(*) AS count FROM media ${andClause(genreFilter.sql, 'adult_genre IS NOT NULL')} GROUP BY adult_genre ORDER BY count DESC`
    )
    .all(...genreFilter.params);

  const selectedFilter = buildFilter(filters);
  const kindRows = db
    .prepare(`SELECT kind, COUNT(*) AS count, SUM(anime) AS anime FROM media ${selectedFilter.sql} GROUP BY kind`)
    .all(...selectedFilter.params);
  const kinds = { filme: 0, serie: 0, anime: 0, dorama: 0, canal: 0 };
  for (const row of kindRows) {
    if (row.kind !== 'anime') kinds[row.kind] = (kinds[row.kind] || 0) + row.count;
    kinds.anime += row.kind === 'anime' ? row.count : row.anime || 0;
  }

  return {
    total,
    adultAllowed: filters.allowAdult !== false,
    years: years.map((row) => ({ year: row.year, count: row.count })),
    services: services.map((row) => ({ id: row.service, count: row.count })),
    genres: genres.map((row) => ({ id: row.id, count: row.count })),
    kinds,
    items: rows.map((row) => compact(mediaFromRow(row)))
  };
}

const countsCache = new WeakMap();

export function catalogCounts(db, allowAdult = true) {
  let base = countsCache.get(db);
  if (!base) {
    const meta = readMeta(db);
    if (meta.counts && typeof meta.counts === 'object') {
      base = meta.counts;
    } else {
      base = { all: 0, anime: 0, filme: 0, dorama: 0, serie: 0, canal: 0, adulto: 0, demo: 0 };
      const rows = db
        .prepare(
          'SELECT kind, anime, COUNT(*) AS count FROM media WHERE adult = 0 AND adult_blocked = 0 GROUP BY kind, anime'
        )
        .all();
      for (const row of rows) {
        if (row.kind === 'anime') base.anime += row.count;
        else {
          base[row.kind] = (base[row.kind] || 0) + row.count;
          if (row.anime) base.anime += row.count;
        }
      }
      base.all = db.prepare('SELECT COUNT(*) AS total FROM media').get().total;
      base.adulto = db
        .prepare('SELECT COUNT(*) AS total FROM media WHERE adult = 1 AND adult_blocked = 0')
        .get().total;
    }
    countsCache.set(db, base);
  }
  const out = { ...base };
  if (allowAdult === false) out.adulto = 0;
  return out;
}

const statsCache = new WeakMap();

export function catalogStats(db) {
  if (statsCache.has(db)) return statsCache.get(db);
  const total = db.prepare('SELECT COUNT(*) AS total FROM media').get().total;
  const sources = db.prepare('SELECT COUNT(*) AS total FROM sources').get().total;
  const kinds = db.prepare('SELECT kind, COUNT(*) AS count FROM media GROUP BY kind').all();
  const pending = db.prepare('SELECT COUNT(*) AS total FROM media WHERE tmdb_id IS NULL').get().total;
  const multi = db.prepare('SELECT COUNT(*) AS total FROM media WHERE versions > 1').get().total;
  const meta = readMeta(db);
  const raw = Number(meta.raw || 0);
  const stored = meta.stats || {};
  let seasons = typeof stored.seasons === 'number' ? stored.seasons : null;
  let episodes = typeof stored.episodes === 'number' ? stored.episodes : null;
  if (seasons == null || episodes == null) {
    const seasonSet = new Set();
    const episodeSet = new Set();
    const episodeRows = db.prepare('SELECT id, episodes FROM media WHERE episodes IS NOT NULL').all();
    for (const row of episodeRows) {
      let list = [];
      try {
        list = JSON.parse(row.episodes) || [];
      } catch {
        list = [];
      }
      for (const ep of list) {
        const season = Number(ep?.season) || 1;
        const number = Number(ep?.episode) || 0;
        seasonSet.add(`${row.id}:${season}`);
        episodeSet.add(`${row.id}:${season}:${number}`);
      }
    }
    seasons = seasonSet.size;
    episodes = episodeSet.size;
  }
  const removed = Number(stored.removed || 0);
  const removedRows = Number(stored.removedRows || 0);
  const droppedSources = Number(stored.droppedSources || 0);
  const out = {
    media: total,
    sources,
    duplicates: raw ? Math.max(raw - total - removedRows, 0) : null,
    removed,
    removedRows,
    droppedSources,
    multiVersion: multi,
    withTmdb: total - pending,
    pendingIdentity: pending,
    seasons,
    episodes,
    kinds: {},
    raw,
    builtAt: meta.builtAt || null,
    version: meta.version || null
  };
  for (const row of kinds) out.kinds[row.kind] = row.count;
  statsCache.set(db, out);
  return out;
}

export function searchMedia(db, term, allowAdult = true) {
  return queryCatalog(db, { q: term, limit: 120, allowAdult });
}
