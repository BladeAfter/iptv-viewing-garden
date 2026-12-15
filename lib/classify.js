import { createHash } from 'node:crypto';

export function hashId(...parts) {
  return createHash('sha1').update(parts.join('|')).digest('hex').slice(0, 16);
}

const SMALL_WORDS = new Set([
  'de', 'da', 'do', 'das', 'dos', 'e', 'a', 'o', 'as', 'os', 'no', 'na',
  'nos', 'nas', 'em', 'por', 'para', 'com', 'ao', 'aos',
  'of', 'the', 'and', 'to', 'in', 'on', 'for', 'an'
]);

export function smartTitle(text) {
  const t = String(text || '').trim();
  if (!t) return t;
  const letters = t.replace(/[^A-Za-zÀ-ÿ]/g, '');
  if (!letters || letters !== letters.toUpperCase()) return t;
  return t
    .toLowerCase()
    .split(/\s+/)
    .map((word, i) => {
      if (i > 0 && SMALL_WORDS.has(word)) return word;
      if (/^\d+$/.test(word)) return word;
      return word.charAt(0).toUpperCase() + word.slice(1);
    })
    .join(' ');
}

export function cleanTitle(raw) {
  let t = String(raw ?? '').replace(/\u00a0/g, ' ').replace(/\s+/g, ' ').trim();
  t = t.replace(/^\[[^\]]{1,26}\]\s*/, '');
  t = t.replace(/^[A-Z]{2,4}\s*[|:]\s*/, '');
  t = t.replace(
    /[\[(]\s*(?:4K|UHD|FHD|HD|SD|[1-9]\d{2,3}P|DUBLADO|DUBLADA|DUBLAGEM|DUB|LEGENDADO|LEGENDADA|LEGENDADOS|LEGENDAS?|LEG|NACIONAL|DUAL|WEB[- ]?DL|WEBRIP|BLU[- ]?RAY|BLURAY|BRRIP|BDRIP|DVDRIP|HDTV|REMUX|HDR|X264|X265|HEVC|AAC\d?|L|D)\s*[\])]/gi,
    ' '
  );
  t = t.replace(/\b(?:4K|UHD|FHD|HD|SD|[1-9]\d{2,3}P)\b/gi, ' ');
  t = t.replace(
    /\b(?:X264|X265|H\.?264|H\.?265|HEVC|AVC|AAC\d?(?:\.\d)?|AC3|DDP?\d?(?:\.\d)?|WEB[- ]?DL|WEBRIP|BLU[- ]?RAY|BLURAY|BRRIP|BDRIP|DVDRIP|HDTV|REMUX|HDR)\b/gi,
    ' '
  );
  t = t.replace(/\b(?:DUBLADO|DUBLADA|DUBLAGEM|LEGENDADO|LEGENDADA|LEGENDADOS|LEGENDAS?|DUB|LEG)\b/gi, ' ');
  t = t.replace(/\s*[-–—|:/]\s*(?:ANIMES?|FILMES?|S[EÉ]RIES?|DORAMAS?)\s*$/gi, ' ');
  t = t.replace(/\s+(?:COMPLETO|COMPLETA)\s*$/gi, ' ');
  t = t.replace(/\(\s*\)|\[\s*\]/g, ' ');
  t = t.replace(/\s*\((?:19[2-9]\d|20[0-3]\d)\)\s*$/, '');
  t = t.replace(/\s*[-–—|]\s*$/, '').replace(/^\s*[-–—|]\s*/, '');
  t = t.replace(/\s{2,}/g, ' ').trim();
  return t || String(raw ?? '').trim();
}

export function detectYear(text) {
  const matches = String(text || '').match(/\b(19[2-9]\d|20[0-3]\d)\b/g);
  if (!matches) return null;
  const year = Number(matches[matches.length - 1]);
  const max = new Date().getFullYear() + 1;
  return year >= 1920 && year <= max ? year : null;
}

export function detectAudio(text) {
  const t = String(text || '').toLowerCase();
  if (/\[\s*(?:d|dub)\s*\]/.test(t)) return 'dublado';
  if (/\[\s*(?:l|leg)\s*\]/.test(t)) return 'legendado';
  if (/(?:^|[^a-z])(dublado|dublada|dublados|dublagem|dub)(?![a-z])/.test(t)) return 'dublado';
  if (/(?:^|[^a-z])(legendado|legendada|legendados|legendas?|leg|sub)(?![a-z])/.test(t)) return 'legendado';
  return null;
}

export function parseEpisode(name) {
  const s = String(name || '');
  let m;
  if ((m = s.match(/\bS(?:eason)?\s*0*(\d{1,2})\s*[ ._-]*E(?:p|pisode)?\s*0*(\d{1,4})\b/i))) {
    return { season: Number(m[1]), episode: Number(m[2]) };
  }
  if ((m = s.match(/\bT\s*0*(\d{1,2})\s*[ ._-]*E(?:p)?\s*0*(\d{1,4})\b/i))) {
    return { season: Number(m[1]), episode: Number(m[2]) };
  }
  if ((m = s.match(/\b0*(\d{1,2})\s*x\s*0*(\d{1,4})\b/))) {
    return { season: Number(m[1]), episode: Number(m[2]) };
  }
  if ((m = s.match(/\b(?:EP|EPIS[OÓ]DIO|EPISODE)\.?\s*0*(\d{1,4})\b/i))) {
    return { season: 1, episode: Number(m[1]) };
  }
  return null;
}

export function episodeBaseName(name) {
  return String(name || '')
    .replace(/\bS(?:eason)?\s*0*\d{1,2}\s*[ ._-]*E(?:p|pisode)?\s*0*\d{1,4}\b.*$/i, '')
    .replace(/\bT\s*0*\d{1,2}\s*[ ._-]*E(?:p)?\s*0*\d{1,4}\b.*$/i, '')
    .replace(/\b0*\d{1,2}\s*x\s*0*\d{1,4}\b.*$/i, '')
    .replace(/\b(?:EP|EPIS[OÓ]DIO|EPISODE)\.?\s*0*\d{1,4}\b.*$/i, '')
    .replace(/[\s._\-–—]+$/, '')
    .trim();
}

export function detectKind({ name = '', group = '', url = '', liveOnly = false }) {
  const g = String(group || '').toLowerCase();
  const t = `${group} ${name}`.toLowerCase();
  const u = String(url || '').toLowerCase();

  if (liveOnly) return 'canal';
  if (/\/(?:live)\//.test(u)) return 'canal';
  if (/\.ts(\?|$)/.test(u) && !parseEpisode(name)) return 'canal';
  if (/(?:^|[^a-z])(animes?|otaku|shounen|shonen|seinen|mang[aá])(?![a-z])/.test(t)) return 'anime';
  if (/(doramas?|k-?drama|j-?drama|c-?drama|novelas? (?:coreanas?|japonesas?|chinesas?)|as[ií]atic)/.test(t)) {
    return 'dorama';
  }
  if (/(?:^|[^a-z])(filmes?|movies?|cinema|vod)(?![a-z])/.test(t) || /\/movie\//.test(u)) return 'filme';
  if (/(?:^|[^a-z])(s[eé]ries?|sitcom|novelas?|temporadas?)(?![a-z])/.test(t) || /\/series\//.test(u)) {
    return 'serie';
  }
  if (parseEpisode(name)) return 'serie';
  if (/\.(mp4|mkv|avi|mov|wmv|webm|m4v|flv)(\?|$)/.test(u)) return 'filme';
  if (/\.m3u8(\?|$)/.test(u)) return 'canal';
  return 'canal';
}

/**
 * Agrupa episódios soltos (S01E02, 1x02, EP 12, "Anime - 12") em um item de série.
 * Itens que não formam grupo continuam soltos.
 */
export function groupEpisodes(items) {
  const groups = new Map();
  const singles = [];

  for (const item of items) {
    const parsed = parseEpisode(item.title);
    let base = null;
    let season = null;
    let episode = null;

    if (parsed) {
      base = episodeBaseName(item.title);
      season = parsed.season;
      episode = parsed.episode;
    } else if (item.kind === 'anime' || item.kind === 'dorama' || item.kind === 'serie') {
      const m = String(item.title || '').match(/^(.*?)[\s._\-]+[\[(]?0*(\d{1,4})[\])]?\s*$/);
      if (m) {
        const n = Number(m[2]);
        if (n > 0 && n < 1900) {
          base = m[1];
          season = 1;
          episode = n;
        }
      }
    }

    if (base == null) {
      singles.push(item);
      continue;
    }

    const cleanBase = cleanTitle(base);
    if (!cleanBase || cleanBase.length < 2) {
      singles.push(item);
      continue;
    }

    const key = `${item.sourceId}|${item.kind}|${cleanBase.toLowerCase()}`;
    let group = groups.get(key);
    if (!group) {
      group = {
        ...item,
        id: hashId('group', key),
        title: smartTitle(cleanBase),
        stream: null,
        episodes: [],
        isGroup: true
      };
      groups.set(key, group);
    }
    group.episodes.push({
      season: season || 1,
      episode: episode || group.episodes.length + 1,
      title: item.title,
      url: item.stream?.url || null,
      container: item.container || 'mp4',
      poster: item.poster || null
    });
    if (!group.poster && item.poster) group.poster = item.poster;
    if (!group.year && item.year) group.year = item.year;
    if (!group.audio && item.audio) group.audio = item.audio;
    if (!group.plot && item.plot) group.plot = item.plot;
  }

  const out = singles.slice();
  for (const group of groups.values()) {
    if (group.episodes.length < 2) {
      const only = group.episodes[0];
      out.push({
        ...group,
        id: hashId('ep', group.sourceId, only.url || only.title),
        title: only.title,
        episodes: undefined,
        isGroup: false,
        container: only.container,
        stream: { type: 'auto', url: only.url }
      });
      continue;
    }
    group.episodes.sort((a, b) => a.season - b.season || a.episode - b.episode);
    group.episodeCount = group.episodes.length;
    out.push(group);
  }
  return out;
}

export function containerOf(url) {
  try {
    const path = new URL(url).pathname.toLowerCase();
    const m = path.match(/\.([a-z0-9]{2,4})$/);
    if (m) return m[1];
  } catch {
    const m = String(url || '').toLowerCase().match(/\.([a-z0-9]{2,4})(?:\?|$)/);
    if (m) return m[1];
  }
  return /\.m3u8|mpegurl/i.test(String(url)) ? 'm3u8' : 'mp4';
}
