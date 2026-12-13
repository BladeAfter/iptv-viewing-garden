import fs from 'node:fs';
import path from 'node:path';
import { networkInterfaces } from 'node:os';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { fetchAnimeFireDetail } from './lib/animefire.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)));
const DATA_DIR = path.join(ROOT, 'data');
const PORTAL_DIR = [
  process.env.PORTAL_DIR,
  path.resolve(ROOT, '..', 'iptv-premium'),
  path.resolve(ROOT, '..')
].find((dir) => dir && fs.existsSync(path.join(dir, 'lib', 'sources.js')));
if (!PORTAL_DIR) {
  throw new Error('Portal do Lunyx Play nao encontrado. Defina PORTAL_DIR apontando para a pasta do portal.');
}
const CATALOG_FILE = path.join(DATA_DIR, 'catalog.json');
const SETTINGS_FILE = path.join(DATA_DIR, 'settings.json');

const settings = (() => {
  try {
    return JSON.parse(fs.readFileSync(SETTINGS_FILE, 'utf8'));
  } catch {
    return {};
  }
})();

const selfPort = String(settings.port || 8081);
const selfHosts = new Set(['localhost', '127.0.0.1', '0.0.0.0']);
for (const list of Object.values(networkInterfaces())) {
  for (const entry of list || []) {
    if (entry.family === 'IPv4' && !entry.internal) selfHosts.add(entry.address);
  }
}
let selfDomain = '';
try {
  selfDomain = settings.publicUrl ? new URL(settings.publicUrl).hostname : '';
} catch {
  selfDomain = '';
}

function isSelf(raw) {
  if (!raw) return false;
  try {
    const { hostname, port } = new URL(raw);
    if (selfDomain && hostname === selfDomain) return true;
    return selfHosts.has(hostname) && (port || '80') === selfPort;
  } catch {
    return false;
  }
}

const { ensureCatalog } = await import(pathToFileURL(path.join(PORTAL_DIR, 'lib', 'sources.js')).href);

async function mapLimit(list, limit, worker) {
  const out = new Array(list.length);
  let cursor = 0;
  const runners = Array.from({ length: Math.min(limit, list.length) }, async () => {
    while (cursor < list.length) {
      const index = cursor++;
      out[index] = await worker(list[index], index);
    }
  });
  await Promise.all(runners);
  return out;
}

const state = await ensureCatalog();

const origins = {};
for (const source of state.sources) {
  if (source.type !== 'xtream' || !source.host) continue;
  const host = String(source.host)
    .trim()
    .replace(/\/+$/, '')
    .replace(/^(?!https?:\/\/)/i, 'https://');
  origins[source.id] = { host, username: source.username, password: source.password };
}

const categories = { live: [], vod: [], series: [] };
const categoryIds = { live: new Map(), vod: new Map(), series: new Map() };
let categorySeq = 1;
let streamSeq = 1;

function category(section, name) {
  const clean = String(name || '').trim() || (section === 'live' ? 'Canais' : section === 'vod' ? 'Filmes' : 'Séries');
  let id = categoryIds[section].get(clean);
  if (!id) {
    id = categorySeq++;
    categoryIds[section].set(clean, id);
    categories[section].push({ id, name: clean });
  }
  return id;
}

function containerOf(url, fallback = 'mp4') {
  try {
    const ext = new URL(url).pathname.toLowerCase().match(/\.([a-z0-9]{2,4})$/)?.[1];
    if (ext && !['ts', 'm3u8'].includes(ext)) return ext;
    if (ext === 'ts') return 'ts';
    if (ext === 'm3u8') return 'm3u8';
  } catch {
    /* url inválida */
  }
  return fallback;
}

const animefire = state.items.filter((item) => item.sourceId === 'animefire' && item.providerId);
const animeDetails = new Map();
let fetched = 0;

console.log(`buscando detalhes de ${animefire.length} titulos do AnimeFire...`);
await mapLimit(animefire, 6, async (item) => {
  try {
    const detail = await fetchAnimeFireDetail(item.providerId);
    animeDetails.set(item.providerId, detail);
  } catch {
    animeDetails.set(item.providerId, null);
  }
  fetched += 1;
  if (fetched % 40 === 0 || fetched === animefire.length) {
    console.log(`  ${fetched}/${animefire.length}`);
  }
});

const items = [];
const seenTitles = new Set();

for (const item of state.items) {
  if (!item.title) continue;

  const isAnimeFire = item.sourceId === 'animefire';
  const detail = isAnimeFire ? animeDetails.get(item.providerId) : null;
  if (isAnimeFire && (!detail || !detail.episodes.length)) continue;

  const group = isAnimeFire
    ? item.kind === 'filme'
      ? 'Anime'
      : 'Animes'
    : item.group || (item.kind === 'canal' ? 'Canais' : item.kind === 'filme' ? 'Filmes' : 'Séries');

  const base = {
    name: (isAnimeFire ? detail.title || item.title : item.title) || item.title,
    year: (isAnimeFire ? detail.year || item.year : item.year) || null,
    group,
    logo: (isAnimeFire ? detail.poster || item.poster : item.poster) || null,
    plot: (isAnimeFire ? detail.plot || item.plot : item.plot) || null,
    rating: (isAnimeFire ? detail.rating || item.rating : item.rating) || null,
    audio: item.audio || null,
    audios: isAnimeFire ? [...new Set([...(item.audios || []), ...(detail.audios || [])])] : item.audios || null
  };

  if (item.kind === 'canal' && !isAnimeFire) {
    const url = item.stream?.url;
    if (!url || isSelf(url)) continue;
    items.push({
      ...base,
      num: streamSeq++,
      kind: 'canal',
      category: category('live', group),
      container: item.container || containerOf(url, 'ts'),
      url
    });
    continue;
  }

  if (isAnimeFire && (item.kind === 'filme' || detail.format === 'movie')) {
    const episode = detail.episodes[0];
    items.push({
      ...base,
      num: streamSeq++,
      kind: 'filme',
      category: category('vod', 'Anime'),
      container: 'm3u8',
      url: null,
      provider: 'animefire',
      providerId: item.providerId,
      streamId: episode.streamId
    });
    continue;
  }

  if (item.kind === 'filme' && !isAnimeFire) {
    const url = item.stream?.url || item.episodes?.[0]?.url;
    if (!url || isSelf(url)) continue;
    items.push({
      ...base,
      num: streamSeq++,
      kind: 'filme',
      category: category('vod', group.replace(/^filmes?\s*[·|:-]\s*/i, '')),
      container: item.container || containerOf(url, 'mp4'),
      url
    });
    continue;
  }

  if (!['anime', 'serie', 'dorama'].includes(item.kind)) continue;

  const sourceEpisodes = isAnimeFire
    ? detail.episodes
    : item.episodes?.length > 0
      ? item.episodes
      : item.stream?.url
        ? [{ season: 1, episode: 1, title: item.title, url: item.stream.url, container: item.container }]
        : [];

  const episodes = sourceEpisodes
    .filter((episode) => episode && (episode.url || episode.streamId) && !(episode.url && isSelf(episode.url)))
    .map((episode, index) => ({
      num: streamSeq++,
      season: Number(episode.season) || 1,
      episode: Number(episode.episode) || index + 1,
      title: episode.title || `Episódio ${index + 1}`,
      container: isAnimeFire ? 'm3u8' : episode.container || containerOf(episode.url, 'mp4'),
      url: episode.url || null,
      ...(episode.streamId
        ? { provider: 'animefire', providerId: item.providerId, streamId: episode.streamId }
        : {})
    }));

  const remote =
    !episodes.length && origins[item.sourceId] && item.seriesId
      ? { originId: item.sourceId, seriesId: item.seriesId }
      : null;

  if (!episodes.length && !remote) continue;
  const key = `${item.sourceId}|${item.kind}|${item.title.toLowerCase()}`;
  if (seenTitles.has(key)) continue;
  seenTitles.add(key);

  items.push({
    ...base,
    num: streamSeq++,
    kind: 'serie',
    category: category('series', isAnimeFire ? 'Animes' : group.replace(/^s[eé]ries?\s*[·|:-]\s*/i, '')),
    episodes,
    ...(remote || {})
  });
}

const catalog = {
  generatedAt: new Date().toISOString(),
  portalVersion: state.version,
  origins,
  counts: {
    live: items.filter((item) => item.kind === 'canal').length,
    vod: items.filter((item) => item.kind === 'filme').length,
    series: items.filter((item) => item.kind === 'serie').length,
    episodes: items.reduce((total, item) => total + (item.episodes?.length || 0), 0),
    anime: items.filter((item) => item.category === categoryIds.series.get('Animes')).length
  },
  categories,
  items
};

fs.mkdirSync(DATA_DIR, { recursive: true });
const tmp = `${CATALOG_FILE}.${process.pid}.tmp`;
fs.writeFileSync(tmp, JSON.stringify(catalog));
fs.renameSync(tmp, CATALOG_FILE);

console.log('catalogo do provedor gerado');
console.log(' ao vivo:', catalog.counts.live);
console.log(' filmes:', catalog.counts.vod);
console.log(' series:', catalog.counts.series, '(', catalog.counts.episodes, 'episodios )');
console.log(' animes:', catalog.counts.anime);
console.log(' arquivo:', CATALOG_FILE, `${(fs.statSync(CATALOG_FILE).size / 1048576).toFixed(1)} MB`);
