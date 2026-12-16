/**
 * Unificação de catálogo: transforma linhas de fornecedor (uma por idioma,
 * resolução, dublagem ou categoria) em registros únicos de conteúdo + lista
 * de fontes de reprodução.
 *
 * Regras:
 *  - TMDB/IMDb são identidade autoritativa quando conhecidos.
 *  - Pôster do TMDB é a segunda identidade forte (o hash do arquivo é único
 *    por título), com limite de segurança para não unir placeholders.
 *  - Título normalizado + ano só une quando não há TMDB conflitante.
 *  - Nunca descarta fonte: toda linha vira uma fonte do registro principal.
 */
import { detectYear, hashId } from './classify.js';

const COUNTRY_LANG = new Map(
  Object.entries({
    ALB: 'sq',
    AR: 'ar',
    BR: 'pt-BR',
    PT: 'pt-PT',
    EN: 'en',
    US: 'en',
    UK: 'en',
    FR: 'fr',
    DE: 'de',
    IT: 'it',
    ES: 'es',
    MX: 'es',
    LAT: 'es',
    LATAM: 'es',
    LATINO: 'es',
    PL: 'pl',
    RO: 'ro',
    TR: 'tr',
    RU: 'ru',
    NL: 'nl',
    GR: 'el',
    SE: 'sv',
    SV: 'sv',
    NO: 'no',
    DK: 'da',
    FI: 'fi',
    HU: 'hu',
    CZ: 'cs',
    SK: 'sk',
    BG: 'bg',
    HR: 'hr',
    SR: 'sr',
    SI: 'sl',
    BA: 'bs',
    MK: 'mk',
    UA: 'uk',
    IL: 'he',
    IN: 'hi',
    PK: 'ur',
    KR: 'ko',
    JP: 'ja',
    CN: 'zh',
    TW: 'zh-TW',
    HK: 'zh',
    TH: 'th',
    ID: 'id',
    PH: 'tl',
    VN: 'vi',
    MY: 'ms',
    IR: 'fa',
    MULTI: 'multi',
    'MULTI-LANG': 'multi',
    MULTISUB: 'multi',
    EXYU: 'hr',
    NORDIC: 'sv'
  })
);

export const LANGUAGES = {
  'pt-BR': { label: 'Português (BR)', short: 'PT-BR', flag: '🇧🇷' },
  'pt-PT': { label: 'Português (PT)', short: 'PT-PT', flag: '🇵🇹' },
  en: { label: 'Inglês', short: 'EN', flag: '🇺🇸' },
  es: { label: 'Espanhol', short: 'ES', flag: '🇪🇸' },
  fr: { label: 'Francês', short: 'FR', flag: '🇫🇷' },
  it: { label: 'Italiano', short: 'IT', flag: '🇮🇹' },
  de: { label: 'Alemão', short: 'DE', flag: '🇩🇪' },
  pl: { label: 'Polonês', short: 'PL', flag: '🇵🇱' },
  ro: { label: 'Romeno', short: 'RO', flag: '🇷🇴' },
  sq: { label: 'Albanês', short: 'SQ', flag: '🇦🇱' },
  el: { label: 'Grego', short: 'EL', flag: '🇬🇷' },
  nl: { label: 'Holandês', short: 'NL', flag: '🇳🇱' },
  sv: { label: 'Sueco', short: 'SV', flag: '🇸🇪' },
  no: { label: 'Norueguês', short: 'NO', flag: '🇳🇴' },
  da: { label: 'Dinamarquês', short: 'DA', flag: '🇩🇰' },
  fi: { label: 'Finlandês', short: 'FI', flag: '🇫🇮' },
  hu: { label: 'Húngaro', short: 'HU', flag: '🇭🇺' },
  cs: { label: 'Tcheco', short: 'CS', flag: '🇨🇿' },
  sk: { label: 'Eslovaco', short: 'SK', flag: '🇸🇰' },
  bg: { label: 'Búlgaro', short: 'BG', flag: '🇧🇬' },
  hr: { label: 'Croata', short: 'HR', flag: '🇭🇷' },
  sr: { label: 'Sérvio', short: 'SR', flag: '🇷🇸' },
  sl: { label: 'Esloveno', short: 'SL', flag: '🇸🇮' },
  bs: { label: 'Bósnio', short: 'BS', flag: '🇧🇦' },
  mk: { label: 'Macedônio', short: 'MK', flag: '🇲🇰' },
  uk: { label: 'Ucraniano', short: 'UK', flag: '🇺🇦' },
  ru: { label: 'Russo', short: 'RU', flag: '🇷🇺' },
  tr: { label: 'Turco', short: 'TR', flag: '🇹🇷' },
  ar: { label: 'Árabe', short: 'AR', flag: '🇸🇦' },
  he: { label: 'Hebraico', short: 'HE', flag: '🇮🇱' },
  fa: { label: 'Persa', short: 'FA', flag: '🇮🇷' },
  hi: { label: 'Hindi', short: 'HI', flag: '🇮🇳' },
  ur: { label: 'Urdu', short: 'UR', flag: '🇵🇰' },
  ja: { label: 'Japonês', short: 'JA', flag: '🇯🇵' },
  ko: { label: 'Coreano', short: 'KO', flag: '🇰🇷' },
  zh: { label: 'Chinês', short: 'ZH', flag: '🇨🇳' },
  'zh-TW': { label: 'Chinês (TW)', short: 'ZH-TW', flag: '🇹🇼' },
  th: { label: 'Tailandês', short: 'TH', flag: '🇹🇭' },
  id: { label: 'Indonésio', short: 'ID', flag: '🇮🇩' },
  ms: { label: 'Malaio', short: 'MS', flag: '🇲🇾' },
  tl: { label: 'Filipino', short: 'TL', flag: '🇵🇭' },
  vi: { label: 'Vietnamita', short: 'VI', flag: '🇻🇳' },
  multi: { label: 'Multi-idioma', short: 'MULTI', flag: '🌐' },
  und: { label: 'Original', short: 'ORIG', flag: '🌐' }
};

export const PREFERRED_LANGS = [
  'pt-BR',
  'pt-PT',
  'en',
  'es',
  'fr',
  'it',
  'de',
  'ja',
  'ko',
  'zh',
  'ar',
  'tr',
  'ru',
  'pl',
  'ro'
];

const LANG_RANK = new Map(PREFERRED_LANGS.map((code, index) => [code, index]));

export function langMeta(code) {
  return LANGUAGES[code] || { label: code || 'Original', short: String(code || 'ORIG').toUpperCase(), flag: '🌐' };
}

export function langFromTags(text) {
  const value = String(text || '');
  let match = /^\s*\[([A-Za-z][A-Za-z-]{1,10})\]/.exec(value);
  if (match) {
    const code = COUNTRY_LANG.get(match[1].toUpperCase());
    if (code) return code;
  }
  match = /^\s*([A-Z]{2,4})\s*[|:]/.exec(value);
  if (match) {
    const code = COUNTRY_LANG.get(match[1].toUpperCase());
    if (code) return code;
  }
  return null;
}

export function qualityFrom(text) {
  const value = String(text || '');
  if (/\b(?:2160p?|4k|uhd)\b/i.test(value)) return '2160p';
  if (/\b(?:1080p?|fhd|fullhd|full\s*hd)\b/i.test(value)) return '1080p';
  if (/\b(?:720p?|hd)\b/i.test(value)) return '720p';
  if (/\b(?:480p?|360p?|sd)\b/i.test(value)) return '480p';
  return null;
}

export function codecFrom(text) {
  const value = String(text || '');
  if (/\b(?:h\.?265|hevc|x265)\b/i.test(value)) return 'h265';
  if (/\b(?:h\.?264|x264|avc)\b/i.test(value)) return 'h264';
  if (/\bav1\b/i.test(value)) return 'av1';
  return null;
}

function modeFrom(text) {
  const value = String(text || '');
  if (/\b(?:dual\s*[aá]udio|dual)\b/i.test(value)) return 'dublado';
  if (/\b(?:dublado|dublada|dublados|dublagem|dub)\b/i.test(value)) return 'dublado';
  if (/\b(?:legendado|legendada|legendados|legendas?|vostfr|multi-?sub|sub)\b/i.test(value)) return 'legendado';
  return null;
}

function subsFrom(text, lang) {
  const value = String(text || '');
  if (/\bvostfr\b/i.test(value)) return ['fr'];
  if (/\bmulti-?sub\b/i.test(value)) return ['multi'];
  if (/\b(?:legendado|legendada|legendados|legendas?|leg)\b/i.test(value)) {
    return [lang && lang !== 'und' && lang !== 'en' ? lang : 'pt-BR'];
  }
  return [];
}

const TECH_TAG_RE =
  /[\[(]\s*(?:4k|uhd|fhd|full\s*hd|hdts|hdcam|cam|ts|hdrip|web[- ]?dl|webrip|blu[- ]?ray|bluray|brrip|bdrip|dvdrip|hdtv|remux|hdr|hevc|h\.?265|h\.?264|x265|x264|avc|av1|aac\d?|ac3|ddp?\d?(?:\.\d)?|dual(?:\s*audio)?|dublado|dublada|legendado|legendada|legendas?|leg|dub|vostfr|multi-?sub|sub|nacional|sd|hd|2160p?|1080p?|720p?|480p?|360p?)\s*[\])]/gi;

/**
 * Título de exibição: remove prefixos de fornecedor, tags técnicas e o ano
 * duplicado, preservando o nome real (inclusive palavras como "Filme").
 */
export function mediaTitle(raw) {
  let title = String(raw ?? '')
    .replace(/\u00a0/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  title = title.replace(/^\[[^\]]{1,26}\]\s*/, '');
  title = title.replace(/^[A-Z]{2,4}\s*[|:]\s*/, '');
  title = title.replace(TECH_TAG_RE, ' ');
  title = title.replace(/\s*[-–—]\s*(?:19|20)\d{2}\s*$/, '');
  title = title.replace(/\s*\((?:19|20)\d{2}\)\s*$/, '');
  title = title.replace(/\s*[\[(]\s*(?:19|20)\d{2}\s*[\])]\s*$/, '');
  title = title.replace(/\s*[\[(]\s*(?:multi-?sub|vostfr|4k|uhd|hdts|hdcam)\s*[\])]\s*$/gi, '');
  title = title.replace(/\b(?:2160p|1080p|720p|480p|360p)\b/gi, ' ');
  title = title.replace(/\s{2,}/g, ' ').trim();
  title = title.replace(/[\s\-–—_|:]+$/, '').trim();
  return title || String(raw ?? '').trim();
}

const EPISODE_SUFFIX_RE = /(?:\s*[-–—:|·]\s*)?\bS\d{1,2}\s*E\d{1,4}\s*$/i;

/**
 * Título de exibição sem marcador de episódio solto no fim ("… S01E01").
 * Marcadores seguidos do nome do episódio são preservados.
 */
export function displayTitleOf(title) {
  const value = String(title || '');
  const clean = value.replace(EPISODE_SUFFIX_RE, '').replace(/\s{2,}/g, ' ').trim();
  return clean.length >= 2 ? clean : value;
}

/**
 * Fonte aceita no catálogo PT-BR: áudio em português do Brasil, legenda
 * PT-BR (mesmo com áudio original em outro idioma) ou item sem idioma
 * declarado vindo de uma fonte marcada como portuguesa (lista brasileira,
 * AnimeFire, Hentai Lândia). Demais idiomas, inclusive pt-PT, ficam de fora.
 */
export function isPortugueseSource(source, ptSources = null) {
  if (!source) return false;
  const lang = source.lang || 'und';
  if (lang === 'pt-BR') return true;
  const subs = Array.isArray(source.subs) ? source.subs : [];
  if (subs.includes('pt-BR')) return true;
  if (ptSources && source.sourceId && ptSources.has(source.sourceId) && lang === 'und') return true;
  return false;
}

/**
 * Metadados de uma versão de reprodução extraídos do título e da categoria.
 */
export function versionOf(item) {
  const title = String(item.title || '');
  const group = String(item.group || '');
  const haystack = `${title} ${group}`;
  let lang = langFromTags(title) || langFromTags(group);
  let mode = modeFrom(haystack) || (item.audio === 'dublado' ? 'dublado' : item.audio === 'legendado' ? 'legendado' : null);
  if (!lang) {
    if (item.audio === 'dublado' || /\b(?:dublado|dublada|nacional)\b/i.test(haystack)) lang = 'pt-BR';
    else if (/\b(?:latino|castellano|espanhol)\b/i.test(haystack)) lang = 'es';
  }
  if (!lang) lang = 'und';
  let subs = subsFrom(haystack, lang);
  if (!subs.length && item.audio === 'legendado') subs = ['pt-BR'];
  return {
    lang,
    mode: mode || (subs.length ? 'legendado' : 'original'),
    quality: qualityFrom(haystack),
    codec: codecFrom(haystack),
    subs,
    title: mediaTitle(title),
    raw: title
  };
}

const TAG_RE = /\[[^\]]*\]|\([^)]*\)/g;
const NOISE_RE =
  /\b(?:dublado|dublada|dublados|dublagem|dub|legendado|legendada|legendados|legendas?|leg|vostfr|multi-?sub|nacional|dual(?:\s*audio)?|4k|uhd|fhd|fullhd|hd|sd|2160p?|1080p?|720p?|480p?|360p?|hevc|h265|h264|x265|x264|avc|av1|web-?dl|webrip|blu-?ray|bluray|brrip|bdrip|dvdrip|hdtv|remux|hdr|aac\d?|ac3|ddp?\d?)\b/g;

/**
 * Chave de comparação de título: sem acento, sem tags técnicas, sem ano.
 */
export function titleKey(title) {
  return String(title || '')
    .normalize('NFD')
    .replace(/\p{M}+/gu, '')
    .toLowerCase()
    .replace(TAG_RE, ' ')
    .replace(NOISE_RE, ' ')
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

export function posterKeyOf(poster) {
  const match = /image\.tmdb\.org\/t\/p\/[^/]+\/([^/?]+)/.exec(String(poster || ''));
  if (!match) return null;
  return match[1].replace(/\.(?:jpe?g|png|webp)$/i, '').toLowerCase();
}

const MAX_POSTER_BUCKET = 60;

function betterPoster(candidate, current) {
  if (!candidate) return current;
  if (!current) return candidate;
  const score = (url) => (/w780|original|w1280/i.test(url) ? 2 : /w600|w500/i.test(url) ? 1 : 0);
  return score(candidate) > score(current) ? candidate : current;
}

function kindRank(kind) {
  return kind === 'serie' ? 3 : kind === 'anime' ? 2 : kind === 'dorama' ? 1 : 0;
}

function medianRating(list) {
  const values = list.filter((value) => typeof value === 'number' && value > 0).sort((a, b) => a - b);
  if (!values.length) return null;
  return values[Math.floor(values.length / 2)];
}

function pickTitle(members) {
  const votes = new Map();
  for (const member of members) {
    const title = member.version.title;
    if (!title) continue;
    const key = titleKey(title);
    if (!key) continue;
    const entry = votes.get(key) || { titles: new Map(), count: 0, langs: new Set() };
    entry.count += 1;
    entry.titles.set(title, (entry.titles.get(title) || 0) + 1);
    entry.langs.add(member.version.lang);
    votes.set(key, entry);
  }
  if (!votes.size) return members[0].item.title || '';

  const candidates = [...votes.values()].map((entry) => {
    const best = [...entry.titles.entries()].sort((a, b) => b[1] - a[1] || a[0].length - b[0].length)[0][0];
    const pt = entry.langs.has('pt-BR') ? 2 : entry.langs.has('pt-PT') ? 1 : 0;
    return { title: best, count: entry.count, pt };
  });
  candidates.sort((a, b) => b.pt - a.pt || b.count - a.count || a.title.length - b.title.length);
  return candidates[0].title;
}

function serviceOfMember(row) {
  // `ranked` guarda linhas { item, version, ... }; o serviço vem do item cru.
  return row?.item?.service || row?.service || null;
}

/**
 * Constrói o índice unificado a partir das linhas cruas dos fornecedores.
 * @param {Array<object>} rawItems
 * @param {{ meta?: Map<string, {tmdb?: string, imdb?: string, originalTitle?: string}>, limitPosterBucket?: number }} options
 */
export function buildUnified(
  rawItems,
  { meta = new Map(), limitPosterBucket = MAX_POSTER_BUCKET, emit = null, requirePortuguese = false, ptSources = null } = {}
) {
  const startedAt = Date.now();
  const channels = [];
  const screen = [];

  for (const item of rawItems) {
    if (!item || !item.id) continue;
    if (item.kind === 'canal') channels.push(item);
    else screen.push(item);
  }

  const parent = new Int32Array(screen.length);
  const rank = new Uint8Array(screen.length);
  for (let index = 0; index < screen.length; index++) parent[index] = index;

  const find = (index) => {
    let root = index;
    while (parent[root] !== root) {
      parent[root] = parent[parent[root]];
      root = parent[root];
    }
    return root;
  };
  const union = (left, right) => {
    let a = find(left);
    let b = find(right);
    if (a === b) return false;
    if (rank[a] < rank[b]) [a, b] = [b, a];
    parent[b] = a;
    if (rank[a] === rank[b]) rank[a]++;
    return true;
  };

  const rows = screen.map((item) => {
    const version = versionOf(item);
    // Só filmes VOD têm metadados no meta-provider (get_vod_info). Séries usam
    // series_id, que vive em outro espaço numérico e colide com stream_id de
    // filmes — consultar meta para séries colava títulos errados no mesmo TMDB.
    const key = item.providerId != null && !item.seriesId ? `${item.sourceId}:${item.providerId}` : null;
    const extra = key ? meta.get(key) || null : null;
    return {
      item,
      version,
      poster: posterKeyOf(item.poster),
      titleKey: titleKey(version.title),
      year: item.year || detectYear(item.title) || null,
      tmdb: extra?.tmdb || item.tmdbId || null,
      imdb: extra?.imdb || item.imdbId || null,
      originalTitle: extra?.originalTitle || null,
      duration: extra?.duration || null,
      backdrop: extra?.backdrop || item.backdrop || null,
      genres: extra?.genres || item.genres || []
    };
  });

  const posterCount = new Map();
  const posterTitles = new Map();
  const posterYears = new Map();
  for (const row of rows) {
    if (!row.poster) continue;
    posterCount.set(row.poster, (posterCount.get(row.poster) || 0) + 1);
    const titles = posterTitles.get(row.poster) || new Set();
    titles.add(row.titleKey);
    posterTitles.set(row.poster, titles);
    const years = posterYears.get(row.poster) || new Set();
    if (row.year) years.add(row.year);
    posterYears.set(row.poster, years);
  }

  // Um pôster do TMDB identifica o título, mas alguns fornecedores repetem
  // pôster genérico. Buckets grandes ou com muitos títulos diferentes são
  // tratados como placeholder e não unem nada.
  const posterTrusted = (poster) => {
    const count = posterCount.get(poster) || 0;
    if (!count || count > limitPosterBucket) return false;
    if (count === 1) return false;
    const titles = posterTitles.get(poster)?.size || 0;
    const years = posterYears.get(poster)?.size || 0;
    return years.size === 1 || titles <= 12;
  };

  const indexByPoster = new Map();
  const indexByTmdb = new Map();
  const indexByImdb = new Map();
  let posterEdges = 0;
  let tmdbEdges = 0;

  for (let index = 0; index < rows.length; index++) {
    const row = rows[index];
    if (row.tmdb) {
      const key = `tmdb:${row.tmdb}`;
      const other = indexByTmdb.get(key);
      if (other == null) indexByTmdb.set(key, index);
      else if (union(other, index)) tmdbEdges++;
    }
    if (row.imdb) {
      const key = `imdb:${row.imdb}`;
      const other = indexByImdb.get(key);
      if (other == null) indexByImdb.set(key, index);
      else if (union(other, index)) tmdbEdges++;
    }
  }

  for (let index = 0; index < rows.length; index++) {
    const row = rows[index];
    if (!row.poster || !posterTrusted(row.poster)) continue;
    const other = indexByPoster.get(row.poster);
    if (other == null) indexByPoster.set(row.poster, index);
    else if (union(other, index)) posterEdges++;
  }

  // Título + ano: só quando não existem TMDB diferentes na mesma chave.
  const titleBuckets = new Map();
  for (let index = 0; index < rows.length; index++) {
    const row = rows[index];
    if (!row.titleKey || !row.year || row.titleKey.length < 2) continue;
    const key = `${row.titleKey}|${row.year}`;
    const list = titleBuckets.get(key);
    if (list) list.push(index);
    else titleBuckets.set(key, [index]);
  }

  let titleEdges = 0;
  let conflicts = 0;
  for (const list of titleBuckets.values()) {
    if (list.length < 2) continue;
    const roots = new Map();
    const tmdbIds = new Set();
    for (const index of list) {
      if (rows[index].tmdb) tmdbIds.add(String(rows[index].tmdb));
      roots.set(find(index), index);
    }
    if (tmdbIds.size > 1) {
      conflicts++;
      continue;
    }
    const anchor = [...roots.values()][0];
    for (const index of list) {
      if (index !== anchor && union(anchor, index)) titleEdges++;
    }
  }

  const groups = new Map();
  for (let index = 0; index < rows.length; index++) {
    const root = find(index);
    const list = groups.get(root);
    if (list) list.push(rows[index]);
    else groups.set(root, [rows[index]]);
  }

  const media = [];
  const byId = new Map();
  const rawToMedia = new Map();
  const channelRecords = [];
  const kindCount = { filme: 0, serie: 0, anime: 0, dorama: 0, canal: 0 };
  let totalSources = 0;
  let withTmdb = 0;
  let multiVersion = 0;
  let removed = 0;
  let removedRows = 0;
  let droppedSources = 0;
  const tally = (record) => {
    kindCount[record.kind] = (kindCount[record.kind] || 0) + 1;
    totalSources += record.sources.length;
    if (record.tmdbId) withTmdb++;
    if (record.sources.length > 1) multiVersion++;
  };

  for (const members of groups.values()) {
    const ranked = members.slice().sort((a, b) => {
      const la = (a.version.lang === 'pt-BR' ? 0 : a.version.lang === 'pt-PT' ? 1 : 3) + (a.item.poster ? 0 : 2);
      const lb = (b.version.lang === 'pt-BR' ? 0 : b.version.lang === 'pt-PT' ? 1 : 3) + (b.item.poster ? 0 : 2);
      if (la !== lb) return la - lb;
      if (!!b.item.plot !== !!a.item.plot) return (b.item.plot ? 1 : 0) - (a.item.plot ? 1 : 0);
      return String(a.item.id).localeCompare(String(b.item.id));
    });

    const primary = ranked[0];
    const tmdb = ranked.find((row) => row.tmdb)?.tmdb || null;
    const imdb = ranked.find((row) => row.imdb)?.imdb || null;
    const poster = ranked.reduce((current, row) => betterPoster(row.item.poster, current), null);
    const rawDisplayTitle = pickTitle(ranked) || primary.version.title || primary.item.title;
    const displayTitle = displayTitleOf(rawDisplayTitle);
    const titles = [...new Set(ranked.map((row) => row.version.title).filter(Boolean))];
    if (primary.originalTitle && !titles.includes(primary.originalTitle)) titles.unshift(primary.originalTitle);

    const yearVotes = new Map();
    for (const row of ranked) {
      if (!row.year) continue;
      yearVotes.set(row.year, (yearVotes.get(row.year) || 0) + 1);
    }
    const year =
      [...yearVotes.entries()].sort((a, b) => b[1] - a[1] || b[0] - a[0])[0]?.[0] || primary.year || null;

    const identity = tmdb
      ? `tmdb:${tmdb}`
      : imdb
        ? `imdb:${imdb}`
        : primary.poster
          ? `poster:${primary.poster}|${titleKey(rawDisplayTitle)}|${year || ''}`
          : `title:${primary.titleKey}|${year || ''}|${primary.item.kind}`;
    const mediaId = `m_${hashId(identity)}`;

    const kindCounts = new Map();
    for (const row of ranked) {
      const kind = row.item.anime && row.item.kind !== 'serie' ? 'anime' : row.item.kind;
      kindCounts.set(kind, (kindCounts.get(kind) || 0) + 1);
    }
    const kind = [...kindCounts.entries()].sort((a, b) => b[1] - a[1] || kindRank(b[0]) - kindRank(a[0]))[0][0];

    const sources = [];
    const seenSource = new Set();
    for (const row of ranked) {
      const url = row.item.stream?.url || null;
      const dedupe = `${row.item.sourceId}|${row.item.providerId || url || row.item.id}`;
      if (seenSource.has(dedupe)) continue;
      seenSource.add(dedupe);
      sources.push({
        id: `s_${hashId(mediaId, dedupe)}`,
        rawId: row.item.id,
        sourceId: row.item.sourceId,
        sourceName: row.item.sourceName || null,
        provider: row.item.provider || null,
        providerId: row.item.providerId || null,
        seriesId: row.item.seriesId || null,
        lang: row.version.lang,
        langLabel: langMeta(row.version.lang).label,
        flag: langMeta(row.version.lang).flag,
        mode: row.version.mode,
        subs: row.version.subs,
        quality: row.version.quality,
        codec: row.version.codec,
        container: row.item.container || null,
        url,
        group: row.item.group || null,
        adult: !!row.item.adult,
        adultBlocked: !!row.item.adultBlocked,
        addedAt: row.item.addedAt || null
      });
    }

    const playable = sources.filter((source) => source.url);
    const cleanSources = playable.length ? playable : sources;
    // No catálogo PT-BR só ficam as versões em português do Brasil; se o
    // título não tiver nenhuma, ele sai do catálogo.
    let keptSources = cleanSources;
    if (requirePortuguese) {
      keptSources = cleanSources.filter((source) => isPortugueseSource(source, ptSources));
      if (!keptSources.length) {
        removed++;
        removedRows += members.length;
        continue;
      }
      droppedSources += cleanSources.length - keptSources.length;
      // Itens sem idioma declarado de fonte marcada como portuguesa são
      // conteúdo PT-BR do catálogo — recebem o rótulo para o player e a UI.
      for (const source of keptSources) {
        if (source.lang !== 'und') continue;
        source.lang = 'pt-BR';
        source.langLabel = langMeta('pt-BR').label;
        source.flag = langMeta('pt-BR').flag;
      }
    }
    const audios = new Set(keptSources.map((source) => source.lang));
    const modes = new Set(keptSources.map((source) => source.mode).filter(Boolean));
    const qualities = new Set(keptSources.map((source) => source.quality).filter(Boolean));
    const subtitles = new Set();
    for (const source of keptSources) for (const sub of source.subs) subtitles.add(sub);

    const adult = keptSources.some((source) => source.adult);
    const adultBlocked = keptSources.every((source) => source.adultBlocked);

    const record = {
      id: mediaId,
      title: displayTitle,
      originalTitle: primary.originalTitle || null,
      titles,
      titleKey: titleKey(displayTitle),
      year,
      kind,
      poster,
      backdrop: ranked.map((row) => row.backdrop).find(Boolean) || null,
      plot: ranked.reduce((current, row) => {
        const plot = row.item.plot ? String(row.item.plot) : '';
        return plot.length > current.length ? plot : current;
      }, ''),
      rating: medianRating(ranked.map((row) => row.item.rating)),
      genres: [...new Set(ranked.flatMap((row) => (Array.isArray(row.genres) ? row.genres : [])))],
      duration: primary.duration || null,
      tmdbId: tmdb,
      imdbId: imdb,
      service: ranked.map(serviceOfMember).find(Boolean) || null,
      anime: kind === 'anime' || ranked.some((row) => row.item.anime),
      adult,
      adultGenre: keptSources.map((source) => source.adultGenre).find(Boolean) || primary.item.adultGenre || null,
      adultBlocked,
      group: primary.item.group || null,
      container: primary.item.container || null,
      stream: primary.item.stream || null,
      sourceId: primary.item.sourceId,
      sourceName: primary.item.sourceName || null,
      provider: primary.item.provider || null,
      providerId: primary.item.providerId || null,
      seriesId: primary.item.seriesId || null,
      seriesIds: [...new Set(keptSources.map((source) => source.seriesId).filter(Boolean))],
      episodeCount: primary.item.episodeCount || primary.item.episodes?.length || 0,
      episodes: primary.item.episodes || null,
      audios: [...modes],
      audioLangs: [...audios].sort(
        (a, b) => (LANG_RANK.get(a) ?? 99) - (LANG_RANK.get(b) ?? 99) || a.localeCompare(b)
      ),
      subtitles: [...subtitles],
      qualities: [...qualities].sort((a, b) => Number(b.replace(/\D/g, '')) - Number(a.replace(/\D/g, ''))),
      sources: keptSources,
      versions: keptSources.length,
      addedAt: keptSources.reduce((max, source) => Math.max(max, Number(source.addedAt) || 0), 0) || null
    };

    const modesSet = new Set(record.audios);
    record.audio = modesSet.has('dublado') ? 'dublado' : modesSet.has('legendado') ? 'legendado' : null;

    // Clusteres diferentes podem gerar a mesma identidade quando o fornecedor
    // repete pôster e título sem ano. Nesse caso as fontes se somam ao registro.
    const collision = emit ? null : byId.get(record.id);
    if (collision) {
      for (const source of record.sources) {
        if (!collision.sources.some((entry) => entry.id === source.id)) collision.sources.push(source);
      }
      collision.versions = collision.sources.length;
      collision.audioLangs = [...new Set([...collision.audioLangs, ...record.audioLangs])];
      const modes = new Set(collision.sources.map((source) => source.mode).filter(Boolean));
      collision.audios = [...modes];
      collision.audio = modes.has('dublado') ? 'dublado' : modes.has('legendado') ? 'legendado' : null;
      for (const row of members) rawToMedia.set(row.item.id, record.id);
      continue;
    }

    tally(record);
    if (emit) emit(record, members);
    else {
      media.push(record);
      byId.set(record.id, record);
    }
    for (const row of members) rawToMedia.set(row.item.id, record.id);
  }  const channelMap = new Map();
  for (const item of channels) {
    const key = titleKey(item.title) || item.id;
    const existing = channelMap.get(key);
    if (!existing) {
      const version = versionOf(item);
      const record = {
        id: `c_${hashId('canal', key)}`,
        title: item.title,
        originalTitle: null,
        titles: [item.title],
        titleKey: key,
        year: null,
        kind: 'canal',
        poster: item.poster || null,
        backdrop: null,
        plot: item.plot || '',
        rating: null,
        genres: [],
        duration: null,
        tmdbId: null,
        imdbId: null,
        service: null,
        anime: false,
        adult: !!item.adult,
        adultGenre: item.adultGenre || null,
        adultBlocked: !!item.adultBlocked,
        group: item.group || null,
        container: item.container || 'm3u8',
        stream: item.stream || null,
        sourceId: item.sourceId,
        sourceName: item.sourceName || null,
        provider: item.provider || null,
        providerId: item.providerId || null,
        seriesId: null,
        seriesIds: [],
        episodeCount: 0,
        episodes: null,
        audios: [],
        audioLangs: [],
        subtitles: [],
        qualities: [],
        audio: null,
        sources: [
          {
            id: `s_${hashId(key, item.id)}`,
            rawId: item.id,
            sourceId: item.sourceId,
            sourceName: item.sourceName || null,
            provider: item.provider || null,
            providerId: item.providerId || null,
            seriesId: null,
            lang: version.lang,
            langLabel: langMeta(version.lang).label,
            flag: langMeta(version.lang).flag,
            mode: 'original',
            subs: [],
            quality: version.quality,
            codec: version.codec,
            container: item.container || 'm3u8',
            url: item.stream?.url || null,
            group: item.group || null,
            adult: !!item.adult,
            adultBlocked: !!item.adultBlocked,
            addedAt: item.addedAt || null
          }
        ],
        versions: 1,
        addedAt: item.addedAt || null
      };
      channelMap.set(key, record);
      channelRecords.push(record);
    } else {
      existing.sources.push({
        id: `s_${hashId(key, item.id)}`,
        rawId: item.id,
        sourceId: item.sourceId,
        sourceName: item.sourceName || null,
        provider: item.provider || null,
        providerId: item.providerId || null,
        seriesId: null,
        lang: 'und',
        langLabel: langMeta('und').label,
        flag: langMeta('und').flag,
        mode: 'original',
        subs: [],
        quality: qualityFrom(item.title),
        codec: null,
        container: item.container || 'm3u8',
        url: item.stream?.url || null,
        group: item.group || null,
        adult: !!item.adult,
        adultBlocked: !!item.adultBlocked,
        addedAt: item.addedAt || null
      });
      existing.versions += 1;
    }
    const target = channelMap.get(key);
    rawToMedia.set(item.id, target.id);
  }

  for (const record of channelRecords) {
    tally(record);
    if (emit) emit(record, []);
    else {
      media.push(record);
      byId.set(record.id, record);
    }
  }

  const stats = {
    raw: rawItems.length,
    screen: screen.length,
    channels: channels.length,
    media: media.length,
    ...kindCount,
    sources: totalSources,
    duplicates: rawItems.length - media.length - removedRows,
    removed,
    removedRows,
    droppedSources,
    multiVersion,
    withTmdb,
    pendingIdentity: media.length - withTmdb,
    posterEdges,
    titleEdges,
    tmdbEdges,
    conflicts,
    buildMs: Date.now() - startedAt
  };

  return { media, byId, rawToMedia, stats };
}

/**
 * Escolhe a melhor fonte para as preferências do usuário.
 */
export function pickSource(sources, prefs = {}) {
  if (!Array.isArray(sources) || !sources.length) return null;
  const playable = sources.filter((source) => source.url);
  const pool = playable.length ? playable : sources;
  if (!pool.length) return null;

  const rank = (source) => {
    let score = 0;
    const preferred = prefs.audio || 'pt-BR';
    if (source.lang === preferred) score += 100;
    else if (source.lang === 'pt-BR') score += 80;
    else if (source.lang === 'pt-PT') score += 60;
    else if (source.lang === 'en') score += 40;
    else if (source.lang === 'und') score += 20;
    if (prefs.mode && source.mode === prefs.mode) score += 25;
    if (prefs.subtitle && source.subs?.includes(prefs.subtitle)) score += 15;
    if (prefs.quality && prefs.quality !== 'auto' && source.quality === prefs.quality) score += 10;
    if (source.quality) score += Number(String(source.quality).replace(/\D/g, '')) / 5000;
    return score;
  };

  return pool.slice().sort((a, b) => rank(b) - rank(a))[0];
}
