import { hashId } from './classify.js';

const BASE = 'https://hentailandia.com';
const UA =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36';
const HEADERS = {
  'user-agent': UA,
  accept: 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
  'accept-language': 'pt-BR,pt;q=0.9,en;q=0.8'
};
const LIST_PATH = '/lista-de-hentai/';
const UNCENSORED_PATH = '/genero/sem-censura/';
const DETAIL_TTL = 6 * 60 * 60 * 1000;
const STREAM_TTL = 15 * 60 * 1000;
const MINOR_GENRE_RE = /colegia|escolar|shouta|shota|loli|infantil|crian[cç]a|menor(?:es)?\b|teen/i;
const detailCache = new Map();
const streamCache = new Map();

async function getHtml(url, referer) {
  const headers = { ...HEADERS };
  if (referer) headers.referer = referer;
  const res = await fetch(url, { headers, signal: AbortSignal.timeout(30_000) });
  if (!res.ok) throw new Error(`Hentai Lândia respondeu ${res.status}`);
  return res.text();
}

function decodeEntities(text) {
  return String(text || '')
    .replace(/&#(\d+);/g, (_, code) => String.fromCodePoint(Number(code)))
    .replace(/&#x([0-9a-f]+);/gi, (_, code) => String.fromCodePoint(parseInt(code, 16)))
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&quot;/gi, '"')
    .replace(/&#0?39;|&apos;/gi, "'")
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>');
}

function cleanText(text) {
  return decodeEntities(String(text || '').replace(/<[^>]+>/g, ' '))
    .replace(/\s+/g, ' ')
    .trim();
}

function absolute(url) {
  if (!url) return null;
  if (/^https?:\/\//i.test(url)) return url;
  return BASE + (url.startsWith('/') ? url : `/${url}`);
}

function pageUrl(basePath, page) {
  return page <= 1 ? `${BASE}${basePath}` : `${BASE}${basePath}${page}/`;
}

function parseCards(html) {
  const out = [];
  const articles = html.match(/<article class="item tvshows">[\s\S]*?<\/article>/g) || [];
  for (const article of articles) {
    const slug = (article.match(/href="\/info\/([^"/]+)\/"/) || [])[1];
    const title = cleanText(
      (article.match(/<h3><a[^>]*title="([^"]*)"/) || article.match(/<img[^>]*alt="([^"]*)"/) || [])[1]
    );
    const poster = absolute((article.match(/<img[^>]*src="([^"]+)"/) || [])[1]);
    if (!slug || !title) continue;
    out.push({ slug, title, poster });
  }
  return out;
}

function lastPage(html, basePath) {
  const pattern = new RegExp(`${basePath.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(\\d+)/`, 'g');
  const numbers = [...html.matchAll(pattern)]
    .map((match) => Number(match[1]))
    .filter((value) => Number.isFinite(value) && value > 0 && value < 500);
  return numbers.length ? Math.max(...numbers) : 1;
}

async function mapLimit(list, limit, fn) {
  const out = new Array(list.length);
  let index = 0;
  const workers = Array.from({ length: Math.min(limit, list.length) }, async () => {
    while (index < list.length) {
      const current = index++;
      out[current] = await fn(list[current], current);
    }
  });
  await Promise.all(workers);
  return out;
}

async function loadPageRange(basePath, concurrency = 5) {
  const first = await getHtml(`${BASE}${basePath}`);
  const total = lastPage(first, basePath);
  const pages = [parseCards(first)];
  const rest = [];
  for (let page = 2; page <= total; page += 1) rest.push(page);
  const extra = await mapLimit(rest, concurrency, async (page) => {
    try {
      return parseCards(await getHtml(pageUrl(basePath, page)));
    } catch {
      return [];
    }
  });
  for (const list of extra) pages.push(list);
  return pages;
}

function uncensoredSlugs() {
  return loadPageRange(UNCENSORED_PATH, 4).then((pages) => {
    const set = new Set();
    for (const page of pages) for (const card of page) set.add(card.slug);
    return set;
  });
}

export async function fetchHentaiLandiaCatalog() {
  const [listing, uncensored] = await Promise.all([
    loadPageRange(LIST_PATH, 5),
    uncensoredSlugs().catch(() => new Set())
  ]);

  const cards = [];
  const seen = new Set();
  for (const page of listing) {
    for (const card of page) {
      if (seen.has(card.slug)) continue;
      seen.add(card.slug);
      cards.push(card);
    }
  }

  // O detalhe traz gêneros e episódios; também é onde o filtro de conteúdo
  // minor-coded por gênero (colegiais, loli, shotacon...) é aplicado.
  const enriched = await mapLimit(cards, 4, async (card) => {
    for (let attempt = 0; attempt < 2; attempt += 1) {
      try {
        const detail = await fetchHentaiLandiaDetail(card.slug);
        if (detail.genres.some((genre) => MINOR_GENRE_RE.test(genre))) return null;
        return { card, detail };
      } catch {
        /* tenta de novo */
      }
    }
    return null;
  });

  const items = [];
  for (const entry of enriched) {
    if (!entry) continue;
    const { card, detail } = entry;
    items.push({
      id: hashId('hentailandia', card.slug),
      title: card.title || detail.title,
      kind: 'anime',
      audio: 'legendado',
      audios: ['legendado'],
      group: detail.uncensored ? 'Hentai · Sem Censura' : 'Hentai',
      poster: card.poster || detail.poster,
      plot: detail.plot || null,
      rating: detail.rating || null,
      year: null,
      addedAt: detail.addedAt || null,
      episodeCount: detail.episodes.length || null,
      episodes: detail.episodes,
      sourceId: 'hentailandia',
      sourceName: 'Hentai Lândia · hentai legendado',
      provider: 'hentailandia',
      providerId: card.slug
    });
  }

  if (!items.length) throw new Error('Hentai Lândia não retornou catálogo');
  return items;
}

function parseEpisodeArticles(html) {
  const episodes = [];
  const articles = html.match(/<article class="item se episodes">[\s\S]*?<\/article>/g) || [];
  for (const article of articles) {
    const slug = (article.match(/href="\/episodios\/([^"/]+)\/"/) || [])[1];
    if (!slug) continue;
    const number =
      Number((slug.match(/-episodio-(\d+)$/i) || [])[1]) ||
      Number((cleanText(article).match(/epis[oó]dio\s+(\d+)/i) || [])[1]) ||
      null;
    const poster = absolute((article.match(/<img[^>]*src="([^"]+)"/) || [])[1]);
    const label = cleanText((article.match(/<span class="c">([\s\S]*?)<\/span>/) || [])[1]);
    episodes.push({
      streamId: `hl:${slug}`,
      season: 1,
      episode: number || episodes.length + 1,
      title: label || (number ? `Episódio ${number}` : null),
      poster
    });
  }
  episodes.sort((a, b) => a.episode - b.episode);
  return episodes;
}

function parseGenres(html) {
  const block = (html.match(/<div class="sgeneros">([\s\S]*?)<\/div>/) || [])[1] || '';
  return [...block.matchAll(/<a[^>]*>([^<]+)<\/a>/g)].map((match) => cleanText(match[1])).filter(Boolean);
}

export async function fetchHentaiLandiaDetail(slug) {
  const key = String(slug || '');
  if (!/^[a-z0-9][a-z0-9-]{0,120}$/i.test(key)) throw new Error('Título inválido');

  const cached = detailCache.get(key);
  if (cached && Date.now() - cached.at < DETAIL_TTL) return cached.value;

  const html = await getHtml(`${BASE}/info/${key}/`);
  const jsonLd = html.match(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/);
  let ld = null;
  if (jsonLd) {
    try {
      const parsed = JSON.parse(jsonLd[1]);
      const graph = Array.isArray(parsed?.['@graph']) ? parsed['@graph'] : [parsed];
      ld = graph.find((node) => node && node['@type'] === 'TVSeries') || null;
    } catch {
      ld = null;
    }
  }

  const title = cleanText((html.match(/<h1[^>]*>([\s\S]*?)<\/h1>/) || [])[1]) || ld?.name || key;
  const poster =
    absolute((html.match(/<meta property="og:image" content="([^"]+)"/) || [])[1]) || ld?.image || null;
  const plot = cleanText(ld?.description || (html.match(/<meta property="og:description" content="([^"]*)"/) || [])[1]);
  const ratingValue = Number((html.match(/id="avgrat"[^>]*>([\d.,]+)</) || [])[1]?.replace(',', '.'));
  const genres = parseGenres(html);
  const episodes = parseEpisodeArticles(html);
  const published = Date.parse(ld?.datePublished || '');

  const value = {
    title,
    plot: plot || null,
    poster,
    rating: Number.isFinite(ratingValue) && ratingValue > 0 ? ratingValue : null,
    year: null,
    addedAt: Number.isFinite(published) ? published : null,
    audios: ['legendado'],
    format: 'serie',
    status: null,
    genres,
    uncensored: genres.some((genre) => /sem censura/i.test(genre)),
    episodes
  };

  if (detailCache.size > 300) detailCache.delete(detailCache.keys().next().value);
  detailCache.set(key, { at: Date.now(), value });
  return value;
}

async function resolvePlayer(episodeSlug) {
  const episodePage = `${BASE}/episodios/${episodeSlug}/`;
  const html = await getHtml(episodePage);
  const iframe = html.match(/src='\/players\/p2\/\?padrao=([^']+)'/i) || html.match(/src="\/players\/p2\/\?padrao=([^"]+)"/i);
  if (!iframe) throw new Error('Player não encontrado nesse episódio');

  const playerUrl = `${BASE}/players/p2/?padrao=${iframe[1]}`;
  const player = await getHtml(playerUrl, episodePage);
  const source = player.match(/<source src="([^"]+)"/i);
  if (!source) throw new Error('Episódio sem arquivo de vídeo');

  const phpUrl = absolute(source[1].replace(/&amp;/g, '&'));
  const res = await fetch(phpUrl, {
    headers: { ...HEADERS, referer: `${BASE}/players/p2/` },
    redirect: 'manual',
    signal: AbortSignal.timeout(30_000)
  });
  const location = res.headers.get('location');
  if (res.status < 300 || res.status >= 400 || !location) {
    throw new Error('Fonte do episódio expirou');
  }
  const media = absolute(location);
  if (!/^https?:\/\//i.test(media)) throw new Error('Fonte do episódio inválida');
  return media;
}

export async function resolveHentaiLandiaEpisode(streamId) {
  const slug = String(streamId || '').replace(/^hl:/, '');
  if (!/^[a-z0-9][a-z0-9-]{0,160}$/i.test(slug)) throw new Error('Episódio inválido');

  const cached = streamCache.get(slug);
  if (cached && Date.now() - cached.at < STREAM_TTL) return cached.value;

  let media;
  try {
    media = await resolvePlayer(slug);
  } catch (err) {
    streamCache.delete(slug);
    throw err;
  }

  const number = Number((slug.match(/-episodio-(\d+)$/i) || [])[1]) || null;
  const value = {
    title: null,
    season: 1,
    episode: number,
    streams: [{ audio: 'legendado', url: media, qualities: [], mtl: false }]
  };

  if (streamCache.size > 300) streamCache.delete(streamCache.keys().next().value);
  streamCache.set(slug, { at: Date.now(), value });
  return value;
}
