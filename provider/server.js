import { createServer } from 'node:http';
import { promises as fs } from 'node:fs';
import { createReadStream } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { networkInterfaces } from 'node:os';
import { Readable } from 'node:stream';
import { resolveAnimeFireEpisode } from './lib/animefire.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)));
const DATA_DIR = path.join(ROOT, 'data');
const CATALOG_FILE = path.join(DATA_DIR, 'catalog.json');
const SETTINGS_FILE = path.join(DATA_DIR, 'settings.json');
const ACCOUNTS_FILE = path.join(DATA_DIR, 'accounts.json');

const UA =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36';

const DEFAULT_SETTINGS = {
  name: 'Lunyx TV',
  port: 8081,
  publicUrl: '',
  timezone: 'America/Sao_Paulo',
  maxConnectionsDefault: 3
};

let settings = { ...DEFAULT_SETTINGS };
let catalog = null;
let byNum = new Map();
let seriesByNum = new Map();
let categoryName = { live: new Map(), vod: new Map(), series: new Map() };
let adultCategories = { live: new Set(), vod: new Set(), series: new Set() };
let accounts = [];
let accountsAt = 0;

const active = new Map();
const remoteSeries = new Map();
let remoteEpisodeSeq = 9_000_000;

await loadSettings();
await loadCatalog();
await loadAccounts(true);

const PORT = Number(process.env.PORT || settings.port || 8081);
const HOST = process.env.HOST || '0.0.0.0';

async function loadSettings() {
  await fs.mkdir(DATA_DIR, { recursive: true });
  try {
    const raw = JSON.parse(await fs.readFile(SETTINGS_FILE, 'utf8'));
    settings = { ...DEFAULT_SETTINGS, ...raw };
  } catch {
    settings = { ...DEFAULT_SETTINGS };
    await fs.writeFile(SETTINGS_FILE, JSON.stringify(settings, null, 2));
  }
}

async function loadCatalog() {
  let raw;
  try {
    raw = JSON.parse(await fs.readFile(CATALOG_FILE, 'utf8'));
  } catch {
    throw new Error('Catalogo nao encontrado. Rode "node sync.js" primeiro.');
  }
  catalog = raw;
  byNum = new Map();
  seriesByNum = new Map();
  categoryName = { live: new Map(), vod: new Map(), series: new Map() };
  adultCategories = { live: new Set(), vod: new Set(), series: new Set() };

  const ADULT_CATEGORY_RE = /\b(?:adult|adultos?|xxx|18\+|\+18|onlyfans|porn|hentai|erotic|sensual)\b/i;
  for (const section of ['live', 'vod', 'series']) {
    for (const category of catalog.categories?.[section] || []) {
      categoryName[section].set(category.id, category.name);
      if (ADULT_CATEGORY_RE.test(category.name)) adultCategories[section].add(String(category.id));
    }
  }

  for (const item of catalog.items || []) {
    if (item.kind === 'canal') {
      byNum.set(item.num, { type: 'live', item });
    } else if (item.kind === 'filme') {
      byNum.set(item.num, { type: 'vod', item });
    } else if (item.kind === 'serie') {
      seriesByNum.set(item.num, item);
      for (const episode of item.episodes || []) {
        byNum.set(episode.num, { type: 'episode', item, series: item, episode });
      }
    }
  }
}

async function loadAccounts(force = false) {
  if (!force && Date.now() - accountsAt < 3000) return accounts;
  try {
    const raw = JSON.parse(await fs.readFile(ACCOUNTS_FILE, 'utf8'));
    accounts = Array.isArray(raw) ? raw : raw.accounts || [];
  } catch {
    accounts = [];
    await fs.writeFile(ACCOUNTS_FILE, '[]');
  }
  accountsAt = Date.now();
  return accounts;
}

function accountValid(account) {
  if (!account || account.enabled === false) return false;
  if (account.expires && Date.now() > Date.parse(account.expires)) return false;
  return true;
}

async function auth(username, password) {
  if (!username || !password) return null;
  await loadAccounts();
  const account = accounts.find((entry) => entry.username === username && entry.password === password);
  return accountValid(account) ? account : null;
}

function maxConnections(account) {
  return Number(account.maxConnections || settings.maxConnectionsDefault || 3);
}

function itemSection(item) {
  return item?.kind === 'canal' ? 'live' : item?.kind === 'filme' ? 'vod' : 'series';
}

/** Conta sem adulto nao recebe categorias, itens nem streams adultos. */
function visibleTo(item, account) {
  if (!item) return true;
  if (account && account.adult === true) return true;
  const section = itemSection(item);
  return !adultCategories[section]?.has(String(item.category));
}

function acquire(account) {
  const current = active.get(account.username) || 0;
  if (current >= maxConnections(account)) return false;
  active.set(account.username, current + 1);
  return true;
}

function release(account) {
  const current = active.get(account.username) || 0;
  if (current <= 1) active.delete(account.username);
  else active.set(account.username, current - 1);
}

function lanAddress() {
  for (const list of Object.values(networkInterfaces())) {
    for (const entry of list || []) {
      if (entry.family === 'IPv4' && !entry.internal) return entry.address;
    }
  }
  return '127.0.0.1';
}

function publicBase(req) {
  const forwardedHost = req.headers['x-forwarded-host'];
  const host = forwardedHost || req.headers.host;
  const prefix = String(req.headers['x-forwarded-prefix'] || '')
    .split(',')[0]
    .trim()
    .replace(/\/+$/, '');
  if (host) {
    const forwardedProto = String(req.headers['x-forwarded-proto'] || '').split(',')[0].trim();
    const proto = forwardedProto || (req.socket && req.socket.encrypted ? 'https' : 'http');
    return `${proto}://${host}${prefix}`.replace(/\/+$/, '');
  }
  if (settings.publicUrl) return String(settings.publicUrl).replace(/\/+$/, '') + prefix;
  return `http://localhost:${PORT}${prefix}`;
}

function serverInfo(req) {
  const base = new URL(publicBase(req));
  return {
    url: base.hostname,
    port: base.port || (base.protocol === 'https:' ? '443' : '80'),
    https_port: '',
    server_protocol: base.protocol.replace(':', ''),
    rtmp_port: '',
    timezone: settings.timezone || 'America/Sao_Paulo',
    timestamp_now: Math.floor(Date.now() / 1000),
    time_now: new Date().toISOString().slice(0, 19).replace('T', ' ')
  };
}

function userInfo(account) {
  return {
    username: account.username,
    password: account.password,
    message: '',
    auth: 1,
    status: 'Active',
    exp_date: account.expires ? String(Math.floor(Date.parse(account.expires) / 1000)) : null,
    is_trial: '0',
    active_cons: String(active.get(account.username) || 0),
    created_at: String(Math.floor(Date.parse(account.createdAt || Date.now()) / 1000)),
    max_connections: String(maxConnections(account)),
    allowed_output_formats: ['m3u8', 'ts', 'mp4']
  };
}

function json(res, status, body) {
  const text = JSON.stringify(body);
  res.writeHead(status, {
    'content-type': 'application/json; charset=utf-8',
    'content-length': Buffer.byteLength(text),
    'access-control-allow-origin': '*',
    'cache-control': 'no-store'
  });
  res.end(text);
}

function text(res, status, body) {
  res.writeHead(status, { 'content-type': 'text/plain; charset=utf-8', 'access-control-allow-origin': '*' });
  res.end(body);
}

function attr(value) {
  return String(value ?? '').replace(/"/g, "'").replace(/[\r\n]+/g, ' ').trim();
}

function extOf(container, fallback) {
  const ext = String(container || '').toLowerCase();
  if (/^(mp4|mkv|avi|mov|webm|m4v|ts|m3u8)$/.test(ext)) return ext;
  return fallback;
}

function isHls(url) {
  return /\.m3u8(\?|$)/i.test(String(url || ''));
}

function encodeTarget(url) {
  return Buffer.from(String(url), 'utf8').toString('base64url');
}

function decodeTarget(token) {
  const value = Buffer.from(String(token || ''), 'base64url').toString('utf8');
  const parsed = new URL(value);
  if (!/^https?:$/.test(parsed.protocol)) throw new Error('Protocolo nao suportado');
  return parsed.href;
}

function rewritePlaylist(body, baseUrl, proxyBase) {
  const lines = String(body).split(/\r?\n/);
  const master = lines.some((line) => /^#EXT-X-STREAM-INF:/i.test(line.trim()));
  const hasH264 = lines.some((line) => /^#EXT-X-STREAM-INF:/i.test(line.trim()) && !/av01/i.test(line));
  const fmp4 = lines.some((line) => /^#EXT-X-MAP:/i.test(line.trim()));
  const mediaExt = fmp4 ? '.m4s' : '.ts';

  const proxify = (raw, ext) => {
    try {
      return `${proxyBase}${encodeTarget(new URL(raw, baseUrl).href)}${ext}`;
    } catch {
      return raw;
    }
  };

  const out = [];
  for (let i = 0; i < lines.length; i += 1) {
    const line = lines[i];
    const trimmed = line.trim();

    if (/^#EXT-X-STREAM-INF:/i.test(trimmed) && /av01/i.test(trimmed) && hasH264) {
      if (lines[i + 1] && !lines[i + 1].trim().startsWith('#')) i += 1;
      continue;
    }

    if (!trimmed) {
      out.push(line);
      continue;
    }

    if (trimmed.startsWith('#')) {
      if (/^#EXT-X-MAP/i.test(trimmed)) {
        out.push(trimmed.replace(/URI="([^"]+)"/g, (_, uri) => `URI="${proxify(uri, '.mp4')}"`));
        continue;
      }
      if (/^#EXT-X-KEY/i.test(trimmed)) {
        out.push(trimmed.replace(/URI="([^"]+)"/g, (_, uri) => `URI="${proxify(uri, '.key')}"`));
        continue;
      }
      if (/^#EXT-X-(?:MEDIA|I-FRAME-STREAM-INF)/i.test(trimmed)) {
        out.push(trimmed.replace(/URI="([^"]+)"/g, (_, uri) => `URI="${proxify(uri, '.m3u8')}"`));
        continue;
      }
      out.push(line);
      continue;
    }

    out.push(proxify(trimmed, master ? '.m3u8' : mediaExt));
  }

  return out.join('\n');
}

async function proxyBytes(req, res, target, proxyBase = null) {
  const headers = {
    'user-agent': UA,
    accept: '*/*',
    'accept-language': 'pt-BR,pt;q=0.9,en;q=0.8'
  };
  if (req.headers.range) headers.range = req.headers.range;

  const controller = new AbortController();
  const headerTimer = setTimeout(() => controller.abort(), 25_000);

  let upstream;
  try {
    upstream = await fetch(target, {
      headers,
      redirect: 'follow',
      signal: controller.signal
    });
  } catch (err) {
    clearTimeout(headerTimer);
    return json(res, 502, { error: `Fonte inacessivel: ${err.message}` });
  }
  clearTimeout(headerTimer);

  if (!upstream.ok && upstream.status !== 206) {
    return json(res, upstream.status === 401 || upstream.status === 403 ? 403 : 502, {
      error: `Fonte respondeu ${upstream.status}`
    });
  }

  const type = upstream.headers.get('content-type') || '';
  if (proxyBase && (/mpegurl|vnd\.apple/i.test(type) || isHls(target))) {
    let body;
    try {
      body = await Promise.race([
        upstream.text(),
        new Promise((_, reject) => setTimeout(() => reject(new Error('timeout')), 20_000))
      ]);
    } catch (err) {
      try {
        await upstream.body?.cancel();
      } catch {
        /* corpo ja encerrado */
      }
      return json(res, 502, { error: `Fonte interrompida: ${err.message}` });
    }
    const playlist = rewritePlaylist(body, upstream.url || target, proxyBase);
    res.writeHead(200, {
      'content-type': 'application/vnd.apple.mpegurl; charset=utf-8',
      'access-control-allow-origin': '*',
      'cache-control': 'no-store'
    });
    return res.end(playlist);
  }

  const out = {
    'content-type': type || 'application/octet-stream',
    'access-control-allow-origin': '*',
    'access-control-expose-headers': 'content-length,content-range',
    'accept-ranges': 'bytes',
    'cache-control': 'no-store'
  };
  for (const name of ['content-length', 'content-range']) {
    const value = upstream.headers.get(name);
    if (value) out[name] = value;
  }

  res.writeHead(upstream.status, out);
  if (!upstream.body) return res.end();

  const stream = Readable.fromWeb(upstream.body);
  stream.on('error', () => {
    if (!res.writableEnded) res.destroy();
  });
  res.on('close', () => {
    if (!stream.destroyed) stream.destroy();
  });
  stream.pipe(res);
}

async function serveHls(req, res, target, user, pass) {
  let upstream;
  try {
    upstream = await fetch(target, {
      headers: { 'user-agent': UA, accept: '*/*' },
      redirect: 'follow',
      signal: AbortSignal.timeout(30_000)
    });
  } catch (err) {
    return json(res, 502, { error: `Fonte inacessivel: ${err.message}` });
  }

  if (!upstream.ok) return json(res, 502, { error: `Fonte respondeu ${upstream.status}` });

  let body;
  try {
    body = await upstream.text();
  } catch (err) {
    return json(res, 502, { error: `Fonte interrompida: ${err.message}` });
  }
  const proxyBase = `${publicBase(req)}/hls/${encodeURIComponent(user)}/${encodeURIComponent(pass)}/`;
  const playlist = rewritePlaylist(body, upstream.url || target, proxyBase);
  if (process.env.HLS_DEBUG) {
    console.log('[hls]', target.slice(0, 90), '->', proxyBase, '|', JSON.stringify(playlist.slice(0, 160)));
  }
  res.writeHead(200, {
    'content-type': 'application/vnd.apple.mpegurl; charset=utf-8',
    'access-control-allow-origin': '*',
    'cache-control': 'no-store'
  });
  res.end(playlist);
}

async function write(res, chunk) {
  if (!res.write(chunk)) {
    await new Promise((resolve) => res.once('drain', resolve));
  }
}

async function servePlaylist(req, res, url, account) {
  const base = publicBase(req);
  const user = encodeURIComponent(account.username);
  const pass = encodeURIComponent(account.password);
  const added = Math.floor(Date.parse(catalog.generatedAt || Date.now()) / 1000);

  res.writeHead(200, {
    'content-type': 'application/x-mpegurl; charset=utf-8',
    'content-disposition': 'attachment; filename="lunyx-tv.m3u"',
    'access-control-allow-origin': '*',
    'cache-control': 'no-store'
  });

  await write(res, `#EXTM3U\n#PLAYLIST:${attr(settings.name)}\n`);

  for (const item of catalog.items) {
    if (!visibleTo(item, account)) continue;
    if (item.kind === 'canal') {
      const ext = extOf(item.container, 'ts') === 'm3u8' ? 'm3u8' : 'ts';
      const group = categoryName.live.get(item.category) || 'Canais';
      await write(
        res,
        `#EXTINF:-1 tvg-id="${item.num}" tvg-name="${attr(item.name)}" tvg-logo="${attr(item.logo)}" group-title="${attr(
          group
        )}",${item.name}\n${base}/live/${user}/${pass}/${item.num}.${ext}\n`
      );
    } else if (item.kind === 'filme') {
      const ext = extOf(item.container, 'mp4');
      const group = categoryName.vod.get(item.category) || 'Filmes';
      await write(
        res,
        `#EXTINF:-1 tvg-id="${item.num}" tvg-name="${attr(item.name)}" tvg-logo="${attr(item.logo)}" group-title="${attr(
          group
        )}",${item.name}\n${base}/movie/${user}/${pass}/${item.num}.${ext}\n`
      );
    } else if (item.kind === 'serie') {
      const group = categoryName.series.get(item.category) || 'Séries';
      for (const episode of item.episodes || []) {
        const ext = extOf(episode.container, 'mp4');
        const label = `${item.name} S${String(episode.season).padStart(2, '0')}E${String(episode.episode).padStart(
          2,
          '0'
        )}`;
        await write(
          res,
          `#EXTINF:-1 tvg-id="${episode.num}" tvg-name="${attr(label)}" tvg-logo="${attr(
            item.logo
          )}" group-title="${attr(group)}",${label}\n${base}/series/${user}/${pass}/${episode.num}.${ext}\n`
        );
      }
    }
  }

  res.end(`#EXT-X-ENDLIST\n`);
}

function liveEntry(item, added) {
  return {
    num: item.num,
    name: item.name,
    stream_type: 'live',
    stream_id: item.num,
    stream_icon: item.logo || '',
    epg_channel_id: null,
    added: String(added),
    category_id: String(item.category),
    custom_sid: null,
    tv_archive: 0,
    direct_source: '',
    tv_archive_duration: 0
  };
}

function vodEntry(item, added) {
  return {
    num: item.num,
    name: item.name,
    stream_type: 'movie',
    stream_id: item.num,
    stream_icon: item.logo || '',
    rating: item.rating || '',
    rating_5based: 0,
    added: String(added),
    category_id: String(item.category),
    container_extension: extOf(item.container, 'mp4'),
    custom_sid: null,
    direct_source: ''
  };
}

function seriesEntry(item) {
  return {
    num: item.num,
    name: item.name,
    series_id: item.num,
    cover: item.logo || '',
    plot: item.plot || '',
    cast: '',
    director: '',
    genre: item.group || '',
    releaseDate: item.year ? String(item.year) : '',
    last_modified: '',
    rating: item.rating || '',
    rating_5based: 0,
    backdrop_path: [],
    youtube_trailer: '',
    episode_run_time: '',
    category_id: String(item.category)
  };
}

async function hydrateRemoteSeries(item) {
  const cached = remoteSeries.get(item.num);
  if (cached) return cached;
  const origin = catalog.origins?.[item.originId];
  if (!origin) return item;

  const q = new URLSearchParams({ username: origin.username, password: origin.password });
  const res = await fetch(
    `${origin.host}/player_api.php?${q}&action=get_series_info&series_id=${encodeURIComponent(item.seriesId)}`,
    { signal: AbortSignal.timeout(30_000), headers: { 'user-agent': UA } }
  );
  if (!res.ok) throw new Error(`Origem respondeu ${res.status}`);
  const data = await res.json();

  const hydrated = { ...item, episodes: [] };
  for (const [season, list] of Object.entries(data.episodes || {})) {
    for (const ep of Array.isArray(list) ? list : []) {
      const container = ep.container_extension || 'mp4';
      const episode = {
        num: remoteEpisodeSeq++,
        season: Number(ep.season || season) || 1,
        episode: Number(ep.episode_num) || hydrated.episodes.length + 1,
        title: ep.title || `Episódio ${ep.episode_num}`,
        container,
        url: `${origin.host}/series/${encodeURIComponent(origin.username)}/${encodeURIComponent(origin.password)}/${ep.id}.${container}`
      };
      hydrated.episodes.push(episode);
      byNum.set(episode.num, { type: 'episode', item: hydrated, series: hydrated, episode });
    }
  }
  if (!hydrated.episodes.length) return item;

  hydrated.episodes.sort((a, b) => a.season - b.season || a.episode - b.episode);
  seriesByNum.set(item.num, hydrated);
  remoteSeries.set(item.num, hydrated);
  return hydrated;
}

async function playerApi(req, res, url) {
  const username = url.searchParams.get('username') || '';
  const password = url.searchParams.get('password') || '';
  const account = await auth(username, password);

  if (!account) {
    return json(res, 200, {
      user_info: {
        username,
        password,
        message: 'Credenciais invalidas ou conta expirada',
        auth: 0,
        status: 'Invalid'
      }
    });
  }

  const action = url.searchParams.get('action');
  if (!action) {
    return json(res, 200, { user_info: userInfo(account), server_info: serverInfo(req) });
  }

  const category = url.searchParams.get('category_id');
  const added = Math.floor(Date.parse(catalog.generatedAt || Date.now()) / 1000);
  const inCategory = (item) =>
    visibleTo(item, account) && (!category || String(item.category) === String(category));
  const canAdult = account.adult === true;
  const categoriesOf = (section) =>
    (catalog.categories[section] || []).filter(
      (entry) => canAdult || !adultCategories[section].has(String(entry.id))
    );

  switch (action) {
    case 'get_live_categories':
      return json(res, 200, categoriesOf('live').map((entry) => ({
        category_id: String(entry.id),
        category_name: entry.name,
        parent_id: 0
      })));

    case 'get_vod_categories':
      return json(res, 200, categoriesOf('vod').map((entry) => ({
        category_id: String(entry.id),
        category_name: entry.name,
        parent_id: 0
      })));

    case 'get_series_categories':
      return json(res, 200, categoriesOf('series').map((entry) => ({
        category_id: String(entry.id),
        category_name: entry.name,
        parent_id: 0
      })));

    case 'get_live_streams':
      return json(
        res,
        200,
        catalog.items.filter((item) => item.kind === 'canal' && inCategory(item)).map((item) => liveEntry(item, added))
      );

    case 'get_vod_streams':
      return json(
        res,
        200,
        catalog.items.filter((item) => item.kind === 'filme' && inCategory(item)).map((item) => vodEntry(item, added))
      );

    case 'get_series':
      return json(
        res,
        200,
        catalog.items.filter((item) => item.kind === 'serie' && inCategory(item)).map(seriesEntry)
      );

    case 'get_series_info': {
      const id = Number(url.searchParams.get('series_id') || url.searchParams.get('stream_id'));
      let item = seriesByNum.get(id);
      if (!item || !visibleTo(item, account)) return json(res, 200, { seasons: [], info: {}, episodes: {} });
      if (!item.episodes.length && item.seriesId && item.originId) {
        try {
          item = await hydrateRemoteSeries(item);
        } catch (err) {
          return json(res, 200, { seasons: [], info: seriesEntry(item), episodes: {}, error: err.message });
        }
      }
      const seasons = [...new Set(item.episodes.map((episode) => episode.season))].sort((a, b) => a - b);
      const episodes = {};
      for (const season of seasons) {
        episodes[String(season)] = item.episodes
          .filter((episode) => episode.season === season)
          .sort((a, b) => a.episode - b.episode)
          .map((episode) => ({
            id: String(episode.num),
            episode_num: episode.episode,
            title: episode.title,
            container_extension: extOf(episode.container, 'mp4'),
            info: {},
            season,
            custom_sid: null,
            added: String(added),
            direct_source: ''
          }));
      }
      return json(res, 200, {
        seasons: seasons.map((season) => ({
          season_number: season,
          name: `Temporada ${season}`,
          cover: item.logo || '',
          cover_big: item.logo || '',
          episode_count: item.episodes.filter((episode) => episode.season === season).length
        })),
        info: seriesEntry(item),
        episodes
      });
    }

    case 'get_vod_info': {
      const id = Number(url.searchParams.get('vod_id') || url.searchParams.get('stream_id'));
      const item = (byNum.get(id) || {}).item;
      if (!item || !visibleTo(item, account)) return json(res, 200, { info: {}, movie_data: {} });
      return json(res, 200, {
        info: {
          movie_image: item.logo || '',
          cover_big: item.logo || '',
          plot: item.plot || '',
          releasedate: item.year ? String(item.year) : '',
          rating: item.rating || '',
          genre: item.group || '',
          duration_secs: 0,
          duration: ''
        },
        movie_data: {
          stream_id: item.num,
          name: item.name,
          added: String(added),
          category_id: String(item.category),
          container_extension: extOf(item.container, 'mp4'),
          custom_sid: null,
          direct_source: ''
        }
      });
    }

    case 'get_short_epg':
    case 'get_simple_data_table':
      return json(res, 200, action === 'get_short_epg' ? { epg_listings: [] } : { data: [] });

    default:
      return json(res, 200, {});
  }
}

async function stream(req, res, url, section) {
  const parts = url.pathname.split('/').filter(Boolean);
  const [, rawUser, rawPass, file] = parts;
  const username = decodeURIComponent(rawUser || '');
  const password = decodeURIComponent(rawPass || '');
  const account = await auth(username, password);
  if (!account) return text(res, 401, 'Credenciais invalidas');

  const num = Number(String(file || '').split('.')[0]);
  if (!Number.isFinite(num)) return text(res, 400, 'Stream invalido');

  const entry = byNum.get(num);
  if (!entry) return text(res, 404, 'Stream nao encontrado');
  if (!visibleTo(entry.item, account)) return text(res, 403, 'Conteudo adulto bloqueado para esta conta');

  const expected = section === 'live' ? 'live' : section === 'movie' ? 'vod' : 'episode';
  if (entry.type !== expected) return text(res, 404, 'Stream nao pertence a esta secao');

  let streamUrl = entry.type === 'episode' ? entry.episode.url : entry.item.url;

  if (!streamUrl) {
    const streamId = entry.type === 'episode' ? entry.episode.streamId : entry.item.streamId;
    if (!streamId) return text(res, 502, 'Sem fonte para este item');
    try {
      const resolved = await resolveAnimeFireEpisode(streamId);
      const wanted = url.searchParams.get('audio');
      const list = resolved.streams || [];
      const chosen =
        (wanted && list.find((stream) => stream.audio === wanted)) ||
        list.find((stream) => stream.audio === 'legendado') ||
        list.find((stream) => stream.audio === 'dublado') ||
        list[0];
      if (!chosen?.url) return text(res, 502, 'AnimeFire nao retornou fonte para este episodio');
      streamUrl = chosen.url;
    } catch (err) {
      return text(res, 502, `AnimeFire indisponivel: ${err.message}`);
    }
  }

  if (!acquire(account)) {
    return text(res, 403, `Limite de ${maxConnections(account)} conexoes simultaneas`);
  }
  res.once('close', () => release(account));

  if (isHls(streamUrl) || (entry.type === 'episode' ? entry.episode.container : entry.item.container) === 'm3u8') {
    return serveHls(req, res, streamUrl, username, password);
  }

  if (String(file || '').toLowerCase().endsWith('.m3u8')) {
    const ext = 'ts';
    res.writeHead(302, { location: `${publicBase(req)}/${section}/${encodeURIComponent(username)}/${encodeURIComponent(password)}/${num}.${ext}` });
    return res.end();
  }

  const proxyBase = `${publicBase(req)}/hls/${encodeURIComponent(username)}/${encodeURIComponent(password)}/`;
  return proxyBytes(req, res, streamUrl, proxyBase);
}

async function segment(req, res, url) {
  const parts = url.pathname.split('/').filter(Boolean);
  const [, rawUser, rawPass, rawToken] = parts;
  const account = await auth(decodeURIComponent(rawUser || ''), decodeURIComponent(rawPass || ''));
  if (!account) return text(res, 401, 'Credenciais invalidas');

  const token = String(rawToken || '').replace(/\.[a-z0-9]{1,5}$/i, '');
  let target;
  try {
    target = decodeTarget(token);
  } catch {
    return text(res, 400, 'Segmento invalido');
  }
  const proxyBase = `${publicBase(req)}/hls/${encodeURIComponent(decodeURIComponent(rawUser || ''))}/${encodeURIComponent(
    decodeURIComponent(rawPass || '')
  )}/`;
  return proxyBytes(req, res, target, proxyBase);
}

const server = createServer(async (req, res) => {
  const url = new URL(req.url || '/', `http://${req.headers.host || `localhost:${PORT}`}`);
  res.setHeader('x-content-type-options', 'nosniff');

  try {
    if (req.method === 'OPTIONS') {
      res.writeHead(204, {
        'access-control-allow-origin': '*',
        'access-control-allow-methods': 'GET,OPTIONS',
        'access-control-allow-headers': 'range,content-type'
      });
      return res.end();
    }

    if (url.pathname === '/player_api.php') return await playerApi(req, res, url);
    if (url.pathname === '/get.php') {
      const account = await auth(url.searchParams.get('username') || '', url.searchParams.get('password') || '');
      if (!account) return text(res, 401, 'Credenciais invalidas ou conta expirada');
      return await servePlaylist(req, res, url, account);
    }
    if (url.pathname === '/xmltv.php') {
      res.writeHead(200, { 'content-type': 'application/xml; charset=utf-8', 'cache-control': 'no-store' });
      return res.end('<?xml version="1.0" encoding="UTF-8"?>\n<tv generator-info-name="Lunyx TV"></tv>\n');
    }
    if (url.pathname === '/health') {
      return json(res, 200, {
        ok: true,
        name: settings.name,
        counts: catalog.counts,
        accounts: accounts.length,
        uptime: Math.floor(process.uptime())
      });
    }
    if (url.pathname === '/') {
      return json(res, 200, {
        name: settings.name,
        m3u: `${publicBase(req)}/get.php?username=SEU_USUARIO&password=SUA_SENHA&type=m3u_plus`,
        xtream: publicBase(req),
        counts: catalog.counts
      });
    }
    if (url.pathname.startsWith('/live/')) return await stream(req, res, url, 'live');
    if (url.pathname.startsWith('/movie/')) return await stream(req, res, url, 'movie');
    if (url.pathname.startsWith('/series/')) return await stream(req, res, url, 'series');
    if (url.pathname.startsWith('/hls/')) return await segment(req, res, url);

    return text(res, 404, 'Rota nao encontrada');
  } catch (err) {
    if (!res.headersSent) return json(res, 500, { error: err.message });
    res.end();
  }
});

server.listen(PORT, HOST, () => {
  const ip = lanAddress();
  console.log('');
  console.log(`  ${settings.name.toUpperCase()}`);
  console.log(`  local:   http://localhost:${PORT}`);
  console.log(`  rede:    http://${ip}:${PORT}`);
  console.log('');
  console.log('  M3U:     /get.php?username=SEU_USUARIO&password=SUA_SENHA&type=m3u_plus');
  console.log('  Xtream:  host, usuario e senha');
  console.log(
    `  acervo:  ${catalog.counts.live} canais, ${catalog.counts.vod} filmes, ${catalog.counts.series} series (${catalog.counts.episodes} episodios)`
  );
  console.log(`  contas:  ${accounts.length}`);
  if (!accounts.length) {
    console.log('');
    console.log('  nenhuma conta ainda. crie a primeira:');
    console.log('  node manage.js add cliente1 senha123 30');
  }
  console.log('');
});

process.on('unhandledRejection', (err) => {
  console.error('[erro]', err);
});
