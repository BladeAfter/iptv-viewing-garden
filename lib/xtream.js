import { cleanTitle, detectAudio, detectKind, detectYear, hashId, smartTitle } from './classify.js';

const TIMEOUT = 25_000;

export function xtreamBase(host) {
  let base = String(host || '').trim().replace(/\/+$/, '');
  if (!/^https?:\/\//i.test(base)) base = 'https://' + base;
  return base;
}

async function fetchJson(url) {
  const res = await fetch(url, {
    signal: AbortSignal.timeout(TIMEOUT),
    headers: { 'user-agent': 'Mozilla/5.0 LunyxPlay/1.0' }
  });
  const text = await res.text();
  if (!res.ok) throw new Error(`Painel respondeu ${res.status}`);
  try {
    return JSON.parse(text);
  } catch {
    throw new Error('Resposta não é JSON — confira o host e as credenciais');
  }
}

function categoryMap(list) {
  const map = new Map();
  for (const cat of Array.isArray(list) ? list : []) {
    map.set(String(cat.category_id), cat.category_name || '');
  }
  return map;
}

function credentials(source) {
  return `${encodeURIComponent(source.username)}/${encodeURIComponent(source.password)}`;
}

export async function testXtream(source) {
  const base = xtreamBase(source.host);
  const q = new URLSearchParams({ username: source.username, password: source.password });
  const info = await fetchJson(`${base}/player_api.php?${q}`);
  if (!info || !info.user_info) throw new Error('Credenciais recusadas pelo painel');
  if (String(info.user_info.auth) === '0') throw new Error('Credenciais recusadas pelo painel');
  return info.user_info;
}

const ADULT_RE = /\b(?:adult|adultos?|porn|xxx|er[oó]tic|\+18|18\+)\b/i;

export async function fetchXtream(source) {
  const base = xtreamBase(source.host);
  const q = new URLSearchParams({ username: source.username, password: source.password });
  const cred = credentials(source);
  const get = (action) => fetchJson(`${base}/player_api.php?${q}&action=${action}`);
  const skipVod = !!source.skipVod;

  const [liveCats, vodCats, seriesCats, liveStreams, vodStreams, seriesList] = await Promise.all([
    get('get_live_categories').catch(() => []),
    skipVod ? [] : get('get_vod_categories').catch(() => []),
    skipVod ? [] : get('get_series_categories').catch(() => []),
    get('get_live_streams').catch(() => []),
    skipVod ? [] : get('get_vod_streams').catch(() => []),
    skipVod ? [] : get('get_series').catch(() => [])
  ]);

  const liveMap = categoryMap(liveCats);
  const vodMap = categoryMap(vodCats);
  const seriesMap = categoryMap(seriesCats);
  const items = [];
  const adultGroup = (name) => source.skipAdult === true && ADULT_RE.test(String(name || ''));

  const liveRows = source.skipLive ? [] : Array.isArray(liveStreams) ? liveStreams : [];
  for (const ch of liveRows) {
    if (!ch || ch.stream_id == null) continue;
    const name = smartTitle(cleanTitle(ch.name || '')) || String(ch.name || 'Canal');
    const group = liveMap.get(String(ch.category_id)) || 'Canais';
    items.push({
      id: hashId(source.id, 'live', ch.stream_id),
      title: name,
      kind: 'canal',
      audio: null,
      year: null,
      group,
      poster: ch.stream_icon || null,
      plot: null,
      sourceId: source.id,
      sourceName: source.name,
      providerId: String(ch.stream_id),
      container: 'm3u8',
      stream: { type: 'auto', url: `${base}/live/${cred}/${ch.stream_id}.m3u8` }
    });
  }

  for (const movie of Array.isArray(vodStreams) ? vodStreams : []) {
    if (!movie || movie.stream_id == null) continue;
    const name = String(movie.name || '');
    if (!name) continue;
    const group = vodMap.get(String(movie.category_id)) || 'Filmes';
    if (adultGroup(group)) continue;
    const container = movie.container_extension || 'mp4';
    const kind = detectKind({ name, group, url: `${base}/movie/${cred}/${movie.stream_id}.${container}` });
    items.push({
      id: hashId(source.id, 'vod', movie.stream_id),
      title: smartTitle(cleanTitle(name)) || name,
      kind: kind === 'canal' ? 'filme' : kind,
      audio: detectAudio(name) || detectAudio(group) || (movie.language ? detectAudio(String(movie.language)) : null),
      year: detectYear(name) || (movie.year ? Number(movie.year) || null : null),
      group,
      poster: movie.stream_icon || null,
      plot: movie.plot || null,
      rating: movie.rating ? Number(movie.rating) || null : null,
      sourceId: source.id,
      sourceName: source.name,
      providerId: String(movie.stream_id),
      container,
      stream: { type: 'auto', url: `${base}/movie/${cred}/${movie.stream_id}.${container}` }
    });
  }

  for (const show of Array.isArray(seriesList) ? seriesList : []) {
    if (!show || show.series_id == null) continue;
    const name = String(show.name || '');
    if (!name) continue;
    const group = seriesMap.get(String(show.category_id)) || 'Séries';
    if (adultGroup(group)) continue;
    const kind = detectKind({ name, group, url: '' });
    items.push({
      id: `${source.id}:series:${show.series_id}`,
      title: smartTitle(cleanTitle(name)) || name,
      kind: kind === 'canal' || kind === 'filme' ? 'serie' : kind,
      audio: detectAudio(name) || detectAudio(group),
      year: detectYear(name) || (show.releaseDate ? detectYear(show.releaseDate) : null),
      group,
      poster: show.cover || null,
      plot: show.plot || null,
      rating: show.rating ? Number(show.rating) || null : null,
      sourceId: source.id,
      sourceName: source.name,
      providerId: String(show.series_id),
      container: 'mp4',
      seriesId: show.series_id,
      episodes: null,
      stream: null
    });
  }

  return items;
}

const episodeCache = new Map();
const EPISODE_TTL = 30 * 60 * 1000;

export async function fetchXtreamSeries(source, seriesId) {
  const key = `${source.id}:${seriesId}`;
  const cached = episodeCache.get(key);
  if (cached && Date.now() - cached.at < EPISODE_TTL) return cached.episodes;

  const base = xtreamBase(source.host);
  const q = new URLSearchParams({ username: source.username, password: source.password });
  const cred = credentials(source);
  const data = await fetchJson(`${base}/player_api.php?${q}&action=get_series_info&series_id=${encodeURIComponent(seriesId)}`);

  const episodes = [];
  const seasons = data?.episodes || {};
  for (const season of Object.keys(seasons)) {
    for (const ep of seasons[season] || []) {
      const container = ep.container_extension || 'mp4';
      episodes.push({
        season: Number(season) || 1,
        episode: Number(ep.episode_num) || episodes.length + 1,
        title: ep.title || `Episódio ${ep.episode_num}`,
        container,
        poster: ep.info?.movie_image || null,
        url: `${base}/series/${cred}/${ep.id}.${container}`
      });
    }
  }
  episodes.sort((a, b) => a.season - b.season || a.episode - b.episode);

  if (episodes.length) episodeCache.set(key, { at: Date.now(), episodes });
  return episodes;
}
