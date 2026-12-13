const API = 'https://api.animefire.one';
const SITE = 'https://animefire.one';
const UA =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36';
const HEADERS = {
  'user-agent': UA,
  accept: 'application/json',
  origin: SITE,
  referer: `${SITE}/`
};
const EPISODE_TTL = 30 * 60 * 1000;
const episodeCache = new Map();

async function api(pathname) {
  const res = await fetch(API + pathname, {
    headers: HEADERS,
    signal: AbortSignal.timeout(25_000)
  });
  if (!res.ok) throw new Error(`AnimeFire respondeu ${res.status}`);
  return res.json();
}

function preferredTitle(titles) {
  if (!titles || typeof titles !== 'object') return '';
  return String(titles.BR || titles.US || titles.JP || '').trim();
}

function audioList(value) {
  const text = String(value || '').toLowerCase();
  const out = [];
  if (/dubl/.test(text)) out.push('dublado');
  if (/legend|sub/.test(text)) out.push('legendado');
  return out;
}

function yearFrom(entry) {
  const iso = entry?.published_at || entry?.premieres_at || entry?.last_episode_at;
  const match = String(iso || '').match(/(\d{4})/);
  return match ? Number(match[1]) : null;
}

function toItem(anime, kind) {
  const title = preferredTitle(anime.titles);
  if (!title) return null;

  const audios = audioList(anime.audio);
  if (!audios.length && kind === 'filme') audios.push('legendado');
  const primary = audios.includes('dublado') ? 'dublado' : audios[0] || null;

  return {
    id: `af_${anime.id}`,
    title,
    kind,
    audio: primary,
    audios,
    year: yearFrom(anime),
    poster: anime.poster_src || null,
    group: kind === 'filme' ? 'Filme · AnimeFire' : 'AnimeFire',
    sourceId: 'animefire',
    sourceName: 'AnimeFire',
    provider: 'animefire',
    providerId: anime.id,
    format: kind === 'filme' ? 'movie' : 'tv',
    status: anime.status || null,
    updatedAt: anime.last_episode_at || anime.published_at || null
  };
}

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

export async function fetchAnimeFireCatalog() {
  const paths = ['/animes/lancamentos'];
  for (let page = 1; page <= 8; page += 1) paths.push(`/animes?page=${page}`);
  for (let page = 1; page <= 4; page += 1) paths.push(`/animes/filmes?page=${page}`);

  const responses = await mapLimit(paths, 3, async (pathname) => {
    try {
      return { pathname, json: await api(pathname) };
    } catch {
      return { pathname, json: null };
    }
  });

  const found = new Map();
  let failures = 0;

  for (const { pathname, json } of responses) {
    if (!json) {
      failures += 1;
      continue;
    }
    const isMovie = pathname.startsWith('/animes/filmes');
    const kind = isMovie ? 'filme' : 'anime';
    const list = pathname === '/animes/lancamentos' ? json.data?.animes || [] : json.data || [];
    for (const anime of Array.isArray(list) ? list : []) {
      if (!anime?.id || !anime.titles) continue;
      const previous = found.get(anime.id);
      const stamp = String(anime.last_episode_at || anime.published_at || '');
      const previousStamp = previous ? String(previous.anime.last_episode_at || previous.anime.published_at || '') : '';
      if (!previous || stamp > previousStamp) found.set(anime.id, { anime, kind });
    }
  }

  if (!found.size) throw new Error('AnimeFire não retornou catálogo');
  if (failures === paths.length) throw new Error('AnimeFire indisponível');

  const items = [];
  for (const { anime, kind } of found.values()) {
    const item = toItem(anime, kind);
    if (item) items.push(item);
  }

  const series = items.filter((item) => item.kind !== 'filme');
  const films = items.filter((item) => item.kind === 'filme');

  const playableFilms = await mapLimit(films, 4, async (item) => {
    try {
      const detail = await fetchAnimeFireDetail(item.providerId);
      if (!detail.episodes.length) return null;
      const audios = detail.audios.length ? [...new Set([...item.audios, ...detail.audios])] : item.audios;
      return {
        ...item,
        plot: detail.plot || item.plot,
        poster: detail.poster || item.poster,
        rating: detail.rating || null,
        year: detail.year || item.year,
        audios,
        audio: audios.includes('dublado') ? 'dublado' : audios[0] || item.audio
      };
    } catch {
      return null;
    }
  });

  return [...series, ...playableFilms.filter(Boolean)];
}

export async function fetchAnimeFireDetail(providerId) {
  const json = await api(`/anime/${encodeURIComponent(providerId)}`);
  const data = json.data || {};
  const hero = data.hero || {};

  const episodes = (Array.isArray(data.episodes) ? data.episodes : [])
    .map((episode) => ({
      streamId: episode.id,
      season: Number(episode.season) || 1,
      episode: Number(episode.number) || 1,
      title: episode.title || null,
      poster: episode.still_src || null
    }))
    .filter((episode) => episode.streamId)
    .sort((a, b) => a.season - b.season || a.episode - b.episode);

  if (!episodes.length && hero.first_episode?.id) {
    episodes.push({
      streamId: hero.first_episode.id,
      season: Number(hero.first_episode.season) || 1,
      episode: Number(hero.first_episode.number) || 1,
      title: data.format === 'movie' ? 'Filme' : null,
      poster: null
    });
  }

  return {
    title: preferredTitle(hero.titles) || null,
    plot: hero.synopsis || null,
    poster: hero.poster_src || null,
    rating: hero.score || null,
    year: yearFrom(hero),
    audios: audioList(hero.audio),
    format: data.format || null,
    status: hero.status || null,
    episodes
  };
}

export async function resolveAnimeFireEpisode(episodeId) {
  if (!/^[\w-]{3,64}$/.test(String(episodeId || ''))) {
    throw new Error('Episódio inválido');
  }

  const cached = episodeCache.get(episodeId);
  if (cached && Date.now() - cached.at < EPISODE_TTL) return cached.value;

  const json = await api(`/episode/${encodeURIComponent(episodeId)}`);
  const data = json.data || {};
  const order = { dublado: 0, legendado: 1 };
  const streams = [];
  const seen = new Set();

  for (const stream of Array.isArray(data.streams) ? data.streams : []) {
    if (!stream?.url || stream.is_offline) continue;
    let parsed;
    try {
      parsed = new URL(stream.url);
    } catch {
      continue;
    }
    if (!/^https?:$/.test(parsed.protocol)) continue;

    const audio = /dub/i.test(stream.audio || '') ? 'dublado' : 'legendado';
    if (seen.has(audio)) continue;
    seen.add(audio);
    streams.push({
      audio,
      url: stream.url,
      qualities: Array.isArray(stream.qualities) ? stream.qualities : [],
      mtl: !!stream.is_mtl
    });
  }

  streams.sort((a, b) => order[a.audio] - order[b.audio]);

  const value = {
    title: data.title || null,
    season: Number(data.season) || null,
    episode: Number(data.number) || null,
    streams
  };

  if (episodeCache.size > 400) {
    episodeCache.delete(episodeCache.keys().next().value);
  }
  episodeCache.set(episodeId, { at: Date.now(), value });
  return value;
}

export async function searchAnimeFire(term) {
  const query = String(term || '').trim();
  if (query.length < 2) return [];
  const json = await api(`/animes/pesquisar?q=${encodeURIComponent(query)}`);
  return (Array.isArray(json.data) ? json.data : [])
    .map((anime) => toItem(anime, 'anime'))
    .filter(Boolean);
}
