import {
  cleanTitle,
  containerOf,
  detectAudio,
  detectKind,
  detectYear,
  groupEpisodes,
  hashId,
  smartTitle
} from './classify.js';

export function parseM3U(text) {
  const entries = [];
  let current = null;

  for (const raw of String(text || '').split(/\r?\n/)) {
    const line = raw.trim();
    if (!line) continue;

    if (line.startsWith('#EXTINF')) {
      current = { attrs: {}, name: '' };
      const payload = line.slice(line.indexOf(':') + 1);
      const attrRe = /([\w-]+)="([^"]*)"/g;
      let m;
      while ((m = attrRe.exec(payload))) current.attrs[m[1].toLowerCase()] = m[2];
      const quotedComma = payload.lastIndexOf('",');
      const comma = quotedComma >= 0 ? quotedComma + 1 : payload.lastIndexOf(',');
      current.name = comma >= 0 ? payload.slice(comma + 1).trim() : '';
      continue;
    }

    if (line.startsWith('#EXTGRP:')) {
      if (current) current.attrs['group-title'] = line.slice(8).trim();
      continue;
    }

    if (line.startsWith('#')) continue;

    if (current) {
      current.url = line;
      entries.push(current);
      current = null;
    }
  }

  return entries;
}

export function normalizeM3U(text, source) {
  const entries = parseM3U(text);
  const seen = new Set();
  const items = [];

  for (const entry of entries) {
    const url = String(entry.url || '').trim();
    if (!url) continue;
    if (!/^https?:\/\//i.test(url)) continue;

    const name = (entry.name || entry.attrs['tvg-name'] || '').trim();
    if (!name) continue;

    const groupRaw = (entry.attrs['group-title'] || '').trim();
    const firstGroup =
      groupRaw
        .split(';')
        .map((part) => part.trim())
        .find((part) => part && part.toLowerCase() !== 'undefined') || '';
    const group = firstGroup
      .replace(/『』/g, ' · ')
      .replace(/\s*\|\s*/g, ' · ')
      .replace(/\s*·\s*/g, ' · ')
      .trim();
    const kind = detectKind({ name, group: groupRaw, url, liveOnly: !!source.liveOnly });
    const audio = kind === 'canal' ? null : detectAudio(name) || detectAudio(group);
    const year = detectYear(name) || detectYear(group);

    const id = hashId(source.id, url);
    if (seen.has(id)) continue;
    seen.add(id);

    items.push({
      id,
      title: smartTitle(cleanTitle(name)) || name,
      kind,
      audio,
      year,
      group: group || null,
      poster: entry.attrs['tvg-logo'] || null,
      plot: null,
      sourceId: source.id,
      sourceName: source.name,
      container: containerOf(url),
      stream: { type: 'auto', url }
    });
  }

  return groupEpisodes(items);
}
