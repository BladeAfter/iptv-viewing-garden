import { promises as fs } from 'node:fs';
import path from 'node:path';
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
import { animeKeys, ensureAnimeRegistry, matchServiceAnime } from './anime-db.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const DATA_DIR = path.join(ROOT, 'data');
const CACHE_DIR = path.join(DATA_DIR, 'cache');
const LISTS_DIR = path.join(DATA_DIR, 'lists');
const SOURCES_FILE = path.join(DATA_DIR, 'sources.json');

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
  items: [],
  demo: [],
  version: 0,
  builtAt: 0,
  status: {}
};
let building = null;
let dirty = true;
let homeCache = null;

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
  dirty = true;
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

async function fetchSourceItems(source) {
  if (source.type === 'animefire') {
    return fetchAnimeFireCatalog();
  }
  if (source.type === 'hentailandia') {
    return fetchHentaiLandiaCatalog();
  }
  if (source.type === 'xtream') {
    return fetchXtream(source);
  }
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

export async function ensureCatalog({ force = false } = {}) {
  if (building) return building;
  if (!force && !dirty && state.items.length && Date.now() - state.builtAt < 30 * 60_000) return state;
  building = (async () => {
    const sources = await loadSources();
    const items = [];
    const status = {};

    for (const source of sources) {
      let cache = await readCache(source.id);
      const ttl = TTL[source.type] || TTL.m3u;
      const fresh = cache && Date.now() - (cache.at || 0) < ttl;

      if (force || !fresh) {
        try {
          const fetched = await fetchSourceItems(source);
          cache = { at: Date.now(), count: fetched.length, items: fetched };
          await writeCache(source.id, cache);
          status[source.id] = { count: fetched.length, at: cache.at, error: null };
        } catch (err) {
          status[source.id] = {
            count: cache?.count || cache?.items?.length || 0,
            at: cache?.at || null,
            error: err.message,
            stale: !!cache
          };
        }
      } else {
        status[source.id] = { count: cache.count || cache.items?.length || 0, at: cache.at, error: null };
      }

      if (cache?.items?.length) {
        for (const item of cache.items) items.push(item);
      }
    }

    const seen = new Set();
    const unique = [];
    for (const item of items) {
      if (!item || !item.id || seen.has(item.id)) continue;
      seen.add(item.id);
      unique.push(item);
    }

    const signatures = new Set();
    const deduped = [];
    for (const item of unique) {
      const titleKey = String(item.title || '')
        .toLowerCase()
        .replace(/\s+/g, ' ')
        .trim();
      const signature = `${item.kind}|${item.year || ''}|${item.audio || ''}|${titleKey}`;
      if (signatures.has(signature)) continue;
      signatures.add(signature);
      deduped.push(item);
    }

    deduped.sort((a, b) => (b.year || 0) - (a.year || 0) || a.title.localeCompare(b.title, 'pt-BR'));
    for (const item of deduped) {
      item.service = serviceOf(item);
      Object.assign(item, adultInfo(item));
    }

    // Marca como anime os titulos de servicos (Netflix, Disney+, Prime...) que sao anime
    // de verdade, cruzando com a base de animes e com as categorias de anime do provedor.
    let animeFlagged = 0;
    try {
      const animeIndex = await ensureAnimeRegistry();
      if (animeIndex?.titles?.size) {
        const verified = new Set();
        for (const item of deduped) {
          if (item.kind !== 'anime' || item.adult || item.adultBlocked) continue;
          for (const key of animeKeys(item.title)) verified.add(key);
        }
        for (const item of deduped) {
          if (item.kind === 'anime' || item.kind === 'canal' || item.adult || item.adultBlocked) continue;
          if (matchServiceAnime(item.title, item.year, verified)) {
            item.anime = true;
            animeFlagged++;
          }
        }
      }
      status['anime-index'] = { count: animeIndex?.count || 0, flagged: animeFlagged, error: null };
    } catch (err) {
      status['anime-index'] = { count: 0, flagged: 0, error: err.message };
    }

    state = {
      sources,
      items: deduped,
      demo: [],
      version: Date.now(),
      builtAt: Date.now(),
      status
    };
    dirty = false;
    return state;
  })().finally(() => {
    building = null;
  });
  return building;
}

export function getState() {
  return state;
}

export function compact(item) {
  return {
    id: item.id,
    title: item.title,
    kind: item.kind,
    audio: item.audio || null,
    audios: item.audios || null,
    year: item.year || null,
    group: item.group || null,
    service: item.service || null,
    serviceName: serviceName(item.service),
    anime: item.kind === 'anime' || !!item.anime,
    adult: !!item.adult,
    adultGenre: item.adultGenre || null,
    poster: item.poster || null,
    plot: item.plot ? String(item.plot).slice(0, 320) : null,
    rating: item.rating || null,
    sourceId: item.sourceId,
    sourceName: item.sourceName,
    container: item.container || null,
    episodeCount: item.episodes?.length || item.episodeCount || 0,
    seriesId: item.seriesId || null
  };
}

export const SERVICES = [
  { id: 'netflix', name: 'Netflix', match: /netflix/i },
  { id: 'prime', name: 'Prime Video', match: /amazon|prime\s*video|prime video/i },
  { id: 'disney', name: 'Disney+', match: /disney/i },
  { id: 'max', name: 'MAX', match: /\bmax\b|hbo/i },
  { id: 'globoplay', name: 'Globoplay', match: /globoplay|globo\s*play/i },
  { id: 'apple', name: 'Apple TV+', match: /apple\s*tv|apple\+/i },
  { id: 'star', name: 'Star+', match: /star\+|star\s*plus/i },
  { id: 'viki', name: 'Viki', match: /viki|rakuten|dorama/i },
  { id: 'paramount', name: 'Paramount+', match: /paramount/i },
  { id: 'telecine', name: 'Telecine', match: /telecine/i },
  { id: 'animefire', name: 'AnimeFire', sourceId: 'animefire' }
];

const ADULT_GROUP_RE = /\b(?:xxx|adultos?|adult|\+18|18\+|onlyfans|porn)\b/i;
const MINOR_CODED_RE = /\b(?:teen|teens|young|little|loli|shota|schoolgirl|school|student|child|kid|kids|underage|preteen)\b/i;

export const ADULT_GENRES = [
  { id: 'hentai', name: 'Hentai', match: /\bhentai\b|\bdoujin\b|\becchi\b/i },
  { id: 'ia', name: 'IA', match: /\bia\b|\bai\b|intelig[eê]ncia artificial|gerad[oa] por ia/i },
  { id: 'asiatico', name: 'Asiático', match: /asi[aá]tic|asian|jap|korean|corean|thai|jav|uncensored/i },
  { id: 'onlyfans', name: 'Onlyfans', match: /onlyfans/i },
  { id: 'brasileiro', name: 'Brasileiro', match: /brasileir|brasil|nacional/i }
];

function adultInfo(item) {
  const group = String(item.group || '');
  const haystack = `${item.title || ''} ${group}`;
  const genreEntry = ADULT_GENRES.find((entry) => entry.match.test(haystack));

  // Hentai/ecchi/doujin é conteúdo adulto independentemente do grupo da fonte.
  // Só entra no gênero "Hentai" quando o grupo confirma (ex.: Hentai Lândia);
  // título isolado com a palavra hentai fica adulto, mas sem gênero.
  if (genreEntry && genreEntry.id === 'hentai') {
    return {
      adult: true,
      adultGenre: /\bhentai\b/i.test(group) ? 'hentai' : null,
      adultBlocked: MINOR_CODED_RE.test(haystack)
    };
  }

  // Outros conteúdos adultos vêm do grupo da fonte (XXX, Adultos +18, Onlyfans, etc.)
  if (!ADULT_GROUP_RE.test(group)) return { adult: false, adultGenre: null, adultBlocked: false };

  return {
    adult: true,
    adultGenre: genreEntry ? genreEntry.id : null,
    adultBlocked: MINOR_CODED_RE.test(haystack)
  };
}

const SERVICE_NAMES = new Map(SERVICES.map((service) => [service.id, service.name]));

export function serviceName(id) {
  return id ? SERVICE_NAMES.get(id) || null : null;
}

export function serviceOf(item) {
  if (!item || item.kind === 'canal') return null;
  const group = `${item.group || ''} ${item.sourceName || ''}`;
  for (const service of SERVICES) {
    if (service.sourceId) {
      if (item.sourceId === service.sourceId || item.provider === service.sourceId) return service.id;
      continue;
    }
    if (service.match.test(group)) return service.id;
  }
  return null;
}

function serviceCounts(list) {
  const counts = new Map();
  for (const item of list) {
    if (!item.service) continue;
    counts.set(item.service, (counts.get(item.service) || 0) + 1);
  }
  return SERVICES.filter((service) => counts.has(service.id)).map((service) => ({
    id: service.id,
    name: service.name,
    count: counts.get(service.id)
  }));
}

function kindCounts(list) {
  const out = { filme: 0, serie: 0, anime: 0, dorama: 0, canal: 0 };
  for (const item of list) {
    const kind = item.kind === 'anime' || item.anime ? 'anime' : item.kind;
    if (out[kind] != null) out[kind]++;
  }
  return out;
}

function adultGenreCounts(list) {
  const counts = new Map();
  for (const item of list) {
    if (!item.adult || !item.adultGenre) continue;
    counts.set(item.adultGenre, (counts.get(item.adultGenre) || 0) + 1);
  }
  return ADULT_GENRES.filter((genre) => counts.has(genre.id)).map((genre) => ({
    id: genre.id,
    name: genre.name,
    count: counts.get(genre.id)
  }));
}

function audioSet(item) {
  if (Array.isArray(item.audios) && item.audios.length) return item.audios;
  return item.audio ? [item.audio] : [];
}

function matches(item, filter) {
  if (!filter) return true;
  if (filter.kind === 'anime') {
    if (item.kind !== 'anime' && !item.anime) return false;
  } else if (filter.kind && item.kind !== filter.kind) return false;
  if (filter.audio && !audioSet(item).includes(filter.audio)) return false;
  if (filter.noAudio && item.audio) return false;
  if (filter.demo && item.sourceId !== 'demo') return false;
  if (filter.nonDemo && item.sourceId === 'demo') return false;
  if (filter.noChannels && item.kind === 'canal') return false;
  if (filter.adult && (!item.adult || item.adultBlocked)) return false;
  if (filter.noAdult && item.adult) return false;
  if (filter.year && item.year !== filter.year) return false;
  if (filter.q) {
    const hay = `${item.title} ${item.group || ''} ${serviceName(item.service) || ''}`.toLowerCase();
    if (!hay.includes(filter.q.toLowerCase())) return false;
  }
  return true;
}

export function query({
  section,
  kind,
  service,
  genre,
  adult,
  audio,
  q,
  year,
  sort = 'recent',
  limit = 60,
  offset = 0,
  allowAdult = true
} = {}) {
  const canAdult = allowAdult !== false;
  const filter = { q: q || null };
  if (canAdult && section === 'adulto') filter.adult = true;
  else if (section === 'demo') filter.demo = true;
  else if (section && ['anime', 'filme', 'dorama', 'serie', 'canal'].includes(section)) {
    filter.kind = section;
    filter.noAdult = true;
  } else if (canAdult && adult === 'only') filter.adult = true;
  else filter.noAdult = true;
  if (kind && ['anime', 'filme', 'dorama', 'serie', 'canal'].includes(kind)) filter.kind = kind;
  if (audio && audio !== 'all') filter.audio = audio;

  const pool = state.items.filter((item) => matches(item, filter));
  const yearValue = year && year !== 'all' ? Number(year) : null;
  const activeService = service && service !== 'all' ? service : null;
  const servicePool = activeService ? pool.filter((item) => item.service === activeService) : pool;
  const yearPool = yearValue ? pool.filter((item) => item.year === yearValue) : pool;
  const services = serviceCounts(yearPool);
  const base = yearValue ? servicePool.filter((item) => item.year === yearValue) : servicePool;
  const genres = adultGenreCounts(base);
  const selected = genre && genre !== 'all' ? base.filter((item) => item.adultGenre === genre) : base;

  const years = new Map();
  for (const item of servicePool) {
    if (item.year) years.set(item.year, (years.get(item.year) || 0) + 1);
  }

  return {
    total: selected.length,
    adultAllowed: canAdult,
    years: [...years.entries()]
      .sort((a, b) => b[0] - a[0])
      .slice(0, 10)
      .map(([value, count]) => ({ year: value, count })),
    services,
    genres,
    kinds: kindCounts(selected),
    items: sortList(selected, sort).slice(offset, offset + Math.min(Number(limit) || 60, 120)).map(compact)
  };
}

function sortList(list, sort) {
  const arr = list.slice();
  if (sort === 'az') arr.sort((a, b) => a.title.localeCompare(b.title, 'pt-BR'));
  else if (sort === 'rating') arr.sort((a, b) => (b.rating || 0) - (a.rating || 0) || (b.year || 0) - (a.year || 0));
  else arr.sort((a, b) => (b.year || 0) - (a.year || 0) || (b.addedAt || 0) - (a.addedAt || 0) || a.title.localeCompare(b.title, 'pt-BR'));
  return arr;
}

export function counts(allowAdult = true) {
  const out = { all: state.items.length, anime: 0, filme: 0, dorama: 0, serie: 0, canal: 0, adulto: 0, demo: 0 };
  for (const item of state.items) {
    if (item.adult) {
      if (!item.adultBlocked && allowAdult !== false) out.adulto++;
      continue;
    }
    if (out[item.kind] != null) out[item.kind]++;
    if (item.anime && item.kind !== 'anime') out.anime++;
    if (item.sourceId === 'demo') out.demo++;
  }
  return out;
}

function pick(list, n) {
  return list.slice(0, n).map(compact);
}

export function home(allowAdult = true) {
  const canAdult = allowAdult !== false;
  const cacheKey = `${state.version}:${canAdult ? 1 : 0}`;
  if (homeCache && homeCache.key === cacheKey) return homeCache.value;
  const all = state.items;
  const by = (fn) => all.filter((item) => !item.adult && !item.adultBlocked && fn(item));

  const rows = [];
  const push = (id, title, subtitle, items, wide = false) => {
    if (items.length) rows.push({ id, title, subtitle, wide, items: pick(items, 18) });
  };

  const animes = by((i) => i.kind === 'anime' || i.anime);
  push('animes-2026', 'Animes de 2026', 'Temporada atual, legendado e dublado', animes.filter((i) => (i.year || 0) >= 2026));
  push('animes-leg', 'Animes legendados', 'Áudio original com legenda em PT', animes.filter((i) => audioSet(i).includes('legendado')));
  push('animes-dub', 'Animes dublados', 'Para maratonar sem legenda', animes.filter((i) => audioSet(i).includes('dublado')));
  push('animes-novo', 'Animes', 'Tudo o que chegou', animes);

  const filmes = by((i) => i.kind === 'filme');
  push('filmes-novos', 'Filmes recentes', 'Lançamentos do catálogo', filmes.filter((i) => (i.year || 0) >= 2024));
  push('filmes-dub', 'Filmes dublados', 'Áudio em português', filmes.filter((i) => audioSet(i).includes('dublado')));

  const serviceRow = (id, serviceId, title, subtitle) => {
    push(
      id,
      title,
      subtitle,
      all.filter((i) => i.service === serviceId && !i.adult && !i.adultBlocked)
    );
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

  push('filmes', 'Filmes', 'Catálogo completo', filmes);

  push('doramas', 'Doramas', 'Coreanos, japoneses e chineses', by((i) => i.kind === 'dorama'));
  push('series', 'Séries', 'Temporadas completas', by((i) => i.kind === 'serie'));
  push('canais', 'Canais ao vivo', 'Aberto agora', by((i) => i.kind === 'canal'), true);

  const featuredPool = all.filter((i) => i.poster && i.kind !== 'canal' && !i.adult);
  const featured =
    featuredPool.find((i) => (i.kind === 'anime' || i.anime) && (i.year || 0) >= 2025) ||
    featuredPool.find((i) => i.kind === 'anime' || i.anime) ||
    featuredPool[0] ||
    all.find((i) => i.kind !== 'canal') ||
    null;

  const result = {
    version: state.version,
    builtAt: state.builtAt,
    adult: canAdult,
    counts: counts(canAdult),
    services: serviceCounts(all),
    rows,
    featured: featured ? compact(featured) : null,
    sources: state.sources.map((s) => ({
      id: s.id,
      name: s.name,
      type: s.type,
      builtin: !!s.builtin,
      liveOnly: !!s.liveOnly,
      ...(state.status[s.id] || {})
    }))
  };
  homeCache = { key: cacheKey, value: result };
  return result;
}

export async function getItem(id) {
  let item = state.items.find((i) => i.id === id);
  if (!item) return null;

  if (item.provider === 'hentailandia' && item.providerId) {
    try {
      const detail = await fetchHentaiLandiaDetail(item.providerId);
      item = {
        ...item,
        title: detail.title || item.title,
        plot: detail.plot || item.plot || null,
        poster: detail.poster || item.poster,
        rating: detail.rating || item.rating || null,
        audios: detail.audios.length ? [...new Set([...audioSet(item), ...detail.audios])] : item.audios,
        format: detail.format || item.format,
        genres: detail.genres,
        uncensored: !!detail.uncensored,
        episodes: detail.episodes
      };
    } catch (err) {
      item = { ...item, episodes: item.episodes || [], episodesError: err.message };
    }
    return item;
  }

  if (item.provider === 'animefire' && item.providerId) {
    try {
      const detail = await fetchAnimeFireDetail(item.providerId);
      item = {
        ...item,
        title: detail.title || item.title,
        plot: detail.plot || item.plot || null,
        poster: detail.poster || item.poster,
        rating: detail.rating || item.rating || null,
        year: item.year || detail.year || null,
        audios: detail.audios.length ? [...new Set([...audioSet(item), ...detail.audios])] : item.audios,
        format: detail.format || item.format,
        status: detail.status || item.status,
        episodes: detail.episodes
      };
    } catch (err) {
      item = { ...item, episodes: [], episodesError: err.message };
    }
    return item;
  }

  if (item.seriesId && (!item.episodes || !item.episodes.length)) {
    const source = state.sources.find((s) => s.id === item.sourceId);
    if (source) {
      try {
        const episodes = await fetchXtreamSeries(source, item.seriesId);
        item = { ...item, episodes };
      } catch (err) {
        item = { ...item, episodes: [], episodesError: err.message };
      }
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
  const local = query({ q: term, limit: 120, allowAdult });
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

  state = { ...state, sources };
  await ensureCatalog({ force: false });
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
  await ensureCatalog({ force: false });
  return { ok: true };
}

export async function refreshSource(id) {
  await ensureCatalog({ force: true });
  return state.status[id] || { error: 'Fonte não encontrada' };
}

export async function refreshAll() {
  await ensureCatalog({ force: true });
  return { version: state.version, counts: counts() };
}
