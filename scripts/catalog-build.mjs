#!/usr/bin/env node
/**
 * Build do catálogo unificado.
 *
 * Lê os caches das fontes, agrupa as versões (idioma/qualidade/fornecedor) em
 * um único registro de conteúdo e grava tudo em SQLite — media, sources e
 * aliases. O portal só lê o banco, então o processo dele fica leve.
 *
 * Por padrão mantém apenas versões em português do Brasil: áudio PT-BR,
 * legenda PT-BR ou item sem idioma declarado de fonte marcada com
 * "portuguese": true em data/sources.json (lista brasileira, AnimeFire,
 * Hentai Lândia). Títulos sem nenhuma versão PT-BR saem do catálogo.
 *
 * Uso: node scripts/catalog-build.mjs [--all-languages]
 *   --all-languages  publica o catálogo completo, sem o filtro de idioma
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { DatabaseSync } from 'node:sqlite';
import { buildUnified } from '../lib/media.js';
import { SCHEMA } from '../lib/catalog-db.js';
import { adultInfo, serviceName, serviceOf } from '../lib/taxonomy.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const PT_ONLY = !process.argv.slice(2).includes('--all-languages');
const DATA_DIR = path.join(ROOT, 'data');
const CACHE_DIR = path.join(DATA_DIR, 'cache');
const DB_FILE = path.join(DATA_DIR, 'catalog.db');
const BUILDING = path.join(DATA_DIR, 'catalog.db.building');
const STATUS_FILE = path.join(DATA_DIR, 'catalog-build.json');
const META_FILE = path.join(CACHE_DIR, 'meta-provider.json');

const startedAt = Date.now();
let status = {
  state: 'starting',
  pid: process.pid,
  startedAt,
  at: Date.now(),
  raw: 0,
  media: 0,
  sources: 0,
  message: 'Carregando caches'
};

function flush(patch = {}) {
  status = { ...status, ...patch, at: Date.now(), elapsed: Date.now() - startedAt };
  try {
    fs.writeFileSync(STATUS_FILE, JSON.stringify(status));
  } catch {
    /* status é informativo */
  }
}

function readJson(file, fallback) {
  try {
    return JSON.parse(fs.readFileSync(file, 'utf8'));
  } catch {
    return fallback;
  }
}

function normalizeSearch(text) {
  return String(text || '')
    .normalize('NFD')
    .replace(/\p{M}+/gu, '')
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function toJson(value, fallback = null) {
  if (value == null) return fallback;
  try {
    return JSON.stringify(value);
  } catch {
    return fallback;
  }
}

/**
 * Mantém favoritos e progresso antigos resolvíveis: IDs de mídia de builds
 * anteriores passam a apontar para o registro atual que herdou suas fontes.
 * A cadeia de aliases antigos também é preservada.
 */
function inheritLegacyAliases(db) {
  if (!fs.existsSync(DB_FILE)) return 0;
  const file = DB_FILE.replace(/'/g, "''");
  try {
    db.exec(`ATTACH DATABASE '${file}' AS old`);
    db.exec(`
      CREATE TEMP TABLE legacy_map AS
      SELECT DISTINCT sources.media_id AS old_id, aliases.media_id AS new_id
      FROM old.sources AS sources
      JOIN aliases ON aliases.raw_id = sources.raw_id
      WHERE sources.media_id <> aliases.media_id
    `);
    const mediaAliases = db
      .prepare('INSERT OR IGNORE INTO aliases (raw_id, media_id) SELECT old_id, new_id FROM legacy_map')
      .run();
    const kept = db
      .prepare(`
        INSERT OR IGNORE INTO aliases (raw_id, media_id)
        SELECT legacy.raw_id, COALESCE(legacy_map.new_id, legacy.media_id)
        FROM old.aliases AS legacy
        LEFT JOIN legacy_map ON legacy_map.old_id = legacy.media_id
        WHERE COALESCE(legacy_map.new_id, legacy.media_id) IN (SELECT id FROM media)
      `)
      .run();
    db.exec('DROP TABLE legacy_map');
    db.exec('DETACH DATABASE old');
    return Number(mediaAliases.changes || 0) + Number(kept.changes || 0);
  } catch (err) {
    try {
      db.exec('DROP TABLE IF EXISTS legacy_map');
      db.exec('DETACH DATABASE old');
    } catch {
      /* sem anexo pendente */
    }
    console.warn('aliases antigos ignorados:', err.message);
    return 0;
  }
}

function loadMeta() {
  const raw = readJson(META_FILE, null);
  const map = new Map();
  if (!raw || !raw.sources) return map;
  for (const [sourceId, entries] of Object.entries(raw.sources)) {
    for (const [providerId, value] of Object.entries(entries || {})) {
      if (!value) continue;
      map.set(`${sourceId}:${providerId}`, {
        tmdb: value.t ? String(value.t) : null,
        imdb: value.i || null,
        duration: value.d ? Number(value.d) : null,
        originalTitle: value.o || null,
        backdrop: value.b || null,
        genres: Array.isArray(value.g) ? value.g : null
      });
    }
  }
  return map;
}

async function main() {
  flush({ state: 'loading', message: 'Lendo fontes' });
  const sources = readJson(path.join(DATA_DIR, 'sources.json'), []);
  if (!Array.isArray(sources) || !sources.length) throw new Error('Nenhuma fonte configurada');

  const rows = [];
  const seen = new Set();
  const sourceStatus = {};

  for (const source of sources) {
    const cacheFile = path.join(CACHE_DIR, `${String(source.id).replace(/[^\w.-]/g, '_')}.json`);
    const cache = readJson(cacheFile, null);
    const items = Array.isArray(cache?.items) ? cache.items : [];
    sourceStatus[source.id] = { count: items.length, at: cache?.at || null };
    flush({ message: `Fonte ${source.name || source.id}: ${items.length} registros` });

    for (const item of items) {
      if (!item || !item.id || seen.has(item.id)) continue;
      seen.add(item.id);

      if (!item.providerId) {
        if (item.seriesId) item.providerId = String(item.seriesId);
        else {
          const match = String(item.stream?.url || '').match(/\/(\d+)\.(?:mp4|mkv|avi|ts|m3u8)$/);
          if (match) item.providerId = match[1];
        }
      }

      // Dorama de fonte brasileira sem marca de áudio é legendado em PT-BR:
      // o catálogo não guarda dorama com áudio original sem legenda.
      if (source.portuguese && item.kind === 'dorama' && !item.audio) item.audio = 'legendado';
      item.service = serviceOf(item);
      Object.assign(item, adultInfo(item));
      const maxYear = new Date().getFullYear() + 1;
      if (item.year && (item.year < 1900 || item.year > maxYear)) item.year = null;
      rows.push(item);
    }
  }

  flush({ state: 'clustering', raw: rows.length, message: 'Unificando versões' });
  const meta = loadMeta();
  const ptSources = new Set(sources.filter((source) => source && source.portuguese).map((source) => source.id));

  if (fs.existsSync(BUILDING)) fs.rmSync(BUILDING, { force: true });
  const db = new DatabaseSync(BUILDING);
  db.exec('PRAGMA journal_mode = OFF;');
  db.exec('PRAGMA synchronous = OFF;');
  db.exec('PRAGMA temp_store = MEMORY;');
  db.exec(SCHEMA);
  db.exec('BEGIN');

  const insertMedia = db.prepare(`
    INSERT INTO media (
      id, title, original_title, titles, search, year, kind, poster, backdrop, plot, genres, rating, duration,
      tmdb_id, imdb_id, service, service_name, anime, adult, adult_genre, adult_blocked,
      group_name, container, provider, provider_id, series_id, series_ids, episode_count, episodes,
      audio_mode, audios, audio_langs, subtitles, qualities, versions, added_at
    ) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)
  `);
  const insertSource = db.prepare(`
    INSERT OR IGNORE INTO sources (
      id, media_id, raw_id, source_id, source_name, provider, provider_id, series_id,
      lang, mode, subs, quality, codec, container, url, group_name, adult, adult_blocked, added_at
    ) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)
  `);
  const insertAlias = db.prepare('INSERT OR REPLACE INTO aliases (raw_id, media_id) VALUES (?,?)');
  const refreshVersions = db.prepare(
    'UPDATE media SET versions = (SELECT COUNT(*) FROM sources WHERE media_id = ?) WHERE id = ?'
  );

  const emitted = new Set();
  let written = 0;
  const emit = (record, members) => {
    const search = normalizeSearch(
      [record.title, record.originalTitle, ...(record.titles || []), record.year, record.group, record.serviceName || serviceName(record.service)]
        .filter(Boolean)
        .join(' ')
    );

    if (emitted.has(record.id)) {
      for (const source of record.sources || []) {
        insertSource.run(
          source.id,
          record.id,
          source.rawId || record.id,
          source.sourceId || null,
          source.sourceName || null,
          source.provider || null,
          source.providerId != null ? String(source.providerId) : null,
          source.seriesId != null ? String(source.seriesId) : null,
          source.lang || 'und',
          source.mode || 'original',
          toJson(source.subs || [], '[]'),
          source.quality || null,
          source.codec || null,
          source.container || null,
          source.url || null,
          source.group || null,
          source.adult ? 1 : 0,
          source.adultBlocked ? 1 : 0,
          source.addedAt ?? null
        );
      }
      refreshVersions.run(record.id, record.id);
      if (members && members.length) {
        for (const member of members) insertAlias.run(member.item.id, record.id);
      } else {
        for (const source of record.sources || []) insertAlias.run(source.rawId || record.id, record.id);
      }
      return;
    }
    emitted.add(record.id);

    insertMedia.run(
      record.id,
      record.title || '',
      record.originalTitle || null,
      toJson(record.titles || [], '[]'),
      search,
      record.year ?? null,
      record.kind || 'filme',
      record.poster || null,
      record.backdrop || null,
      record.plot || '',
      toJson(record.genres || [], '[]'),
      record.rating ?? null,
      record.duration ?? null,
      record.tmdbId ? String(record.tmdbId) : null,
      record.imdbId || null,
      record.service || null,
      serviceName(record.service) || null,
      record.anime ? 1 : 0,
      record.adult ? 1 : 0,
      record.adultGenre || null,
      record.adultBlocked ? 1 : 0,
      record.group || null,
      record.container || null,
      record.provider || null,
      record.providerId != null ? String(record.providerId) : null,
      record.seriesId != null ? String(record.seriesId) : null,
      toJson(record.seriesIds || [], '[]'),
      record.episodeCount || 0,
      record.episodes ? toJson(record.episodes, null) : null,
      record.audio || null,
      toJson(record.audios || [], '[]'),
      toJson(record.audioLangs || [], '[]'),
      toJson(record.subtitles || [], '[]'),
      toJson(record.qualities || [], '[]'),
      record.versions || (record.sources || []).length || 1,
      record.addedAt ?? null
    );

    for (const source of record.sources || []) {
      insertSource.run(
        source.id,
        record.id,
        source.rawId || record.id,
        source.sourceId || null,
        source.sourceName || null,
        source.provider || null,
        source.providerId != null ? String(source.providerId) : null,
        source.seriesId != null ? String(source.seriesId) : null,
        source.lang || 'und',
        source.mode || 'original',
        toJson(source.subs || [], '[]'),
        source.quality || null,
        source.codec || null,
        source.container || null,
        source.url || null,
        source.group || null,
        source.adult ? 1 : 0,
        source.adultBlocked ? 1 : 0,
        source.addedAt ?? null
      );
    }
    if (members && members.length) {
      for (const member of members) insertAlias.run(member.item.id, record.id);
    } else {
      for (const source of record.sources || []) insertAlias.run(source.rawId || record.id, record.id);
    }

    written++;
    if (written % 5000 === 0) flush({ media: written, message: `Gravando ${written} títulos` });
  };

  const result = buildUnified(rows, { meta, emit, requirePortuguese: PT_ONLY, ptSources });
  db.exec('COMMIT');

  const legacyAliases = inheritLegacyAliases(db);

  const mediaCount = db.prepare('SELECT COUNT(*) AS total FROM media').get().total;
  const sourceCount = db.prepare('SELECT COUNT(*) AS total FROM sources').get().total;
  const kindRows = db.prepare('SELECT kind, COUNT(*) AS count FROM media GROUP BY kind').all();
  const withTmdb = db.prepare('SELECT COUNT(*) AS total FROM media WHERE tmdb_id IS NOT NULL').get().total;
  const multiVersion = db.prepare('SELECT COUNT(*) AS total FROM media WHERE versions > 1').get().total;
  const stats = {
    ...result.stats,
    media: mediaCount,
    sources: sourceCount,
    duplicates: result.stats.raw - mediaCount - (result.stats.removedRows || 0),
    removed: result.stats.removed || 0,
    removedRows: result.stats.removedRows || 0,
    multiVersion,
    withTmdb,
    pendingIdentity: mediaCount - withTmdb,
    aliases: result.rawToMedia.size,
    legacyAliases
  };
  for (const key of ['filme', 'serie', 'anime', 'dorama', 'canal']) stats[key] = 0;
  for (const row of kindRows) stats[row.kind] = row.count;

  const seasonSet = new Set();
  const episodeSet = new Set();
  for (const row of db.prepare('SELECT id, episodes FROM media WHERE episodes IS NOT NULL').all()) {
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
  stats.seasons = seasonSet.size;
  stats.episodes = episodeSet.size;

  const putMeta = db.prepare('INSERT OR REPLACE INTO meta (key, value) VALUES (?,?)');
  const publicCounts = { all: mediaCount, anime: 0, filme: 0, dorama: 0, serie: 0, canal: 0, adulto: 0, demo: 0 };
  const countRows = db
    .prepare('SELECT kind, anime, COUNT(*) AS count FROM media WHERE adult = 0 AND adult_blocked = 0 GROUP BY kind, anime')
    .all();
  for (const row of countRows) {
    if (row.kind === 'anime') publicCounts.anime += row.count;
    else {
      publicCounts[row.kind] = (publicCounts[row.kind] || 0) + row.count;
      if (row.anime) publicCounts.anime += row.count;
    }
  }
  publicCounts.adulto = db
    .prepare('SELECT COUNT(*) AS total FROM media WHERE adult = 1 AND adult_blocked = 0')
    .get().total;
  putMeta.run('counts', JSON.stringify(publicCounts));
  putMeta.run('stats', JSON.stringify(stats));
  putMeta.run('raw', JSON.stringify(result.stats.raw));
  putMeta.run('builtAt', JSON.stringify(Date.now()));
  putMeta.run('version', JSON.stringify(Date.now()));
  putMeta.run('sourcesStatus', JSON.stringify(sourceStatus));

  db.exec('PRAGMA optimize;');
  db.close();

  for (let attempt = 0; attempt < 12; attempt++) {
    try {
      fs.renameSync(BUILDING, DB_FILE);
      break;
    } catch (err) {
      const retryable = err.code === 'EPERM' || err.code === 'EBUSY' || err.code === 'EACCES';
      if (!retryable || attempt === 11) throw err;
      Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 250);
    }
  }
  const size = fs.statSync(DB_FILE).size;
  flush({
    state: 'done',
    media: stats.media,
    sources: stats.sources,
    raw: stats.raw,
    duplicates: stats.duplicates,
    removed: stats.removed,
    removedRows: stats.removedRows,
    bytes: size,
    buildMs: Date.now() - startedAt,
    message: 'Catálogo publicado'
  });
  console.log(
    `catálogo: ${stats.raw} registros → ${stats.media} títulos (${stats.duplicates} duplicatas unificadas, ${stats.removed} removidos, ${stats.droppedSources || 0} fontes em outros idiomas descartadas), ${stats.sources} fontes PT-BR, ${(size / 1048576).toFixed(1)} MB em ${((Date.now() - startedAt) / 1000).toFixed(1)}s`
  );
}

main().catch((error) => {
  flush({ state: 'error', message: error.message });
  console.error('build falhou:', error);
  process.exitCode = 1;
});
