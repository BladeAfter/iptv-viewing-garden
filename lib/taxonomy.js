/**
 * Taxonomia compartilhada entre o portal e o build do catálogo.
 */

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

const ADULT_GROUP_RE = /\b(?:xxx|adultos?|adult|\+18|18\+|onlyfans|porn)\b/i;
const MINOR_CODED_RE = /\b(?:teen|teens|young|little|loli|shota|schoolgirl|school|student|child|kid|kids|underage|preteen)\b/i;

export const ADULT_GENRES = [
  { id: 'hentai', name: 'Hentai', match: /\bhentai\b|\bdoujin\b|\becchi\b/i },
  { id: 'ia', name: 'IA', match: /\bia\b|\bai\b|intelig[eê]ncia artificial|gerad[oa] por ia/i },
  { id: 'asiatico', name: 'Asiático', match: /asi[aá]tic|asian|jap|korean|corean|thai|jav|uncensored/i },
  { id: 'onlyfans', name: 'Onlyfans', match: /onlyfans/i },
  { id: 'brasileiro', name: 'Brasileiro', match: /brasileir|brasil|nacional/i }
];

export function adultInfo(item) {
  const group = String(item.group || '');
  const haystack = `${item.title || ''} ${group}`;
  const genreEntry = ADULT_GENRES.find((entry) => entry.match.test(haystack));

  if (genreEntry && genreEntry.id === 'hentai') {
    return {
      adult: true,
      adultGenre: /\bhentai\b/i.test(group) ? 'hentai' : null,
      adultBlocked: MINOR_CODED_RE.test(haystack)
    };
  }

  if (!ADULT_GROUP_RE.test(group)) return { adult: false, adultGenre: null, adultBlocked: false };

  return {
    adult: true,
    adultGenre: genreEntry ? genreEntry.id : null,
    adultBlocked: MINOR_CODED_RE.test(haystack)
  };
}
