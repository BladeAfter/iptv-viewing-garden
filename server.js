import { createServer } from 'node:http';
import { promises as fs } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  addSource,
  compact,
  ensureCatalog,
  getItem,
  getState,
  home,
  query,
  refreshAll,
  refreshSource,
  removeSource,
  resolveStream,
  searchCatalog
} from './lib/sources.js';
import { decodeTarget, proxyStream } from './lib/proxy.js';
import { remuxToBrowser } from './lib/remux.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)));
const PUBLIC_DIR = path.join(ROOT, 'public');
const PORT = Number(process.env.PORT || 8095);
const HOST = process.env.HOST || '0.0.0.0';

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.webp': 'image/webp',
  '.ico': 'image/x-icon',
  '.woff2': 'font/woff2',
  '.txt': 'text/plain; charset=utf-8',
  '.apk': 'application/vnd.android.package-archive'
};

function json(res, status, payload) {
  const body = JSON.stringify(payload);
  res.writeHead(status, {
    'content-type': 'application/json; charset=utf-8',
    'cache-control': 'no-store',
    'access-control-allow-origin': '*'
  });
  res.end(body);
}

function originOf(req) {
  const proto = req.headers['x-forwarded-proto'] || 'http';
  return `${proto}://${req.headers.host}`;
}

async function readBody(req) {
  const chunks = [];
  let size = 0;
  for await (const chunk of req) {
    size += chunk.length;
    if (size > 30 * 1024 * 1024) throw new Error('Conteudo grande demais (limite 30 MB)');
    chunks.push(chunk);
  }
  const raw = Buffer.concat(chunks).toString('utf8');
  if (!raw) return {};
  try {
    return JSON.parse(raw);
  } catch {
    throw new Error('JSON invalido');
  }
}

async function serveStatic(req, res, pathname) {
  let file = pathname === '/' ? '/index.html' : pathname;
  const resolved = path.resolve(PUBLIC_DIR, '.' + file);
  if (!resolved.startsWith(PUBLIC_DIR)) {
    res.writeHead(403);
    res.end('Forbidden');
    return;
  }

  let data;
  try {
    data = await fs.readFile(resolved);
  } catch {
    if (!path.extname(file)) {
      try {
        data = await fs.readFile(path.join(PUBLIC_DIR, 'index.html'));
        file = '/index.html';
      } catch {
        res.writeHead(404);
        res.end('Not found');
        return;
      }
    } else {
      res.writeHead(404);
      res.end('Not found');
      return;
    }
  }

  const ext = path.extname(file).toLowerCase();

  if (ext === '.html') {
    try {
      const [js, css] = await Promise.all([
        fs.stat(path.join(PUBLIC_DIR, 'app.js')),
        fs.stat(path.join(PUBLIC_DIR, 'styles.css'))
      ]);
      const version = `${Math.round(js.mtimeMs)}-${Math.round(css.mtimeMs)}`;
      const html = data
        .toString('utf8')
        .replace('/styles.css', `/styles.css?v=${version}`)
        .replace('/app.js', `/app.js?v=${version}`);
      data = Buffer.from(html);
    } catch {
      /* mantem o HTML original */
    }
  }

  res.writeHead(200, {
    'content-type': MIME[ext] || 'application/octet-stream',
    'cache-control': 'no-cache'
  });
  res.end(data);
}

async function handleApi(req, res, url) {
  const { pathname, searchParams } = url;

  if (pathname === '/api/health') {
    return json(res, 200, { ok: true, version: getState().version, items: getState().items.length });
  }

  if (pathname === '/api/home' && req.method === 'GET') {
    await ensureCatalog();
    return json(res, 200, home());
  }

  if (pathname === '/api/catalog' && req.method === 'GET') {
    await ensureCatalog();
    const section = searchParams.get('section') || undefined;
    const kind = searchParams.get('kind') || undefined;
    const service = searchParams.get('service') || undefined;
    const adult = searchParams.get('adult') || undefined;
    const genre = searchParams.get('genre') || undefined;
    const audio = searchParams.get('audio') || undefined;
    const q = searchParams.get('q') || undefined;
    const year = searchParams.get('year') || undefined;
    const sort = searchParams.get('sort') || 'recent';
    const limit = Number(searchParams.get('limit') || 60);
    const offset = Number(searchParams.get('offset') || 0);
    return json(res, 200, query({ section, kind, service, adult, genre, audio, q, year, sort, limit, offset }));
  }

  if (pathname === '/api/search' && req.method === 'GET') {
    await ensureCatalog();
    const term = String(searchParams.get('q') || '').trim();
    if (term.length < 2) return json(res, 200, { total: 0, items: [], years: [] });
    try {
      return json(res, 200, await searchCatalog(term));
    } catch (err) {
      return json(res, 502, { error: err.message });
    }
  }

  if (pathname === '/api/stream' && req.method === 'GET') {
    const episodeId = String(searchParams.get('ep') || '').trim();
    if (!episodeId) return json(res, 400, { error: 'Informe o episódio' });
    try {
      return json(res, 200, await resolveStream(episodeId));
    } catch (err) {
      return json(res, 502, { error: err.message });
    }
  }

  if (pathname === '/api/sources' && req.method === 'GET') {
    await ensureCatalog();
    const state = getState();
    return json(res, 200, {
      sources: state.sources.map((source) => ({
        id: source.id,
        name: source.name,
        type: source.type,
        url: source.url || null,
        builtin: !!source.builtin,
        liveOnly: !!source.liveOnly,
        ...(state.status[source.id] || {})
      }))
    });
  }

  if (pathname === '/api/sources' && req.method === 'POST') {
    const body = await readBody(req);
    try {
      const result = await addSource(body);
      return json(res, 200, { ok: true, source: result.source, count: result.count });
    } catch (err) {
      return json(res, 400, { error: err.message });
    }
  }

  if (pathname.startsWith('/api/sources/') && req.method === 'DELETE') {
    const id = decodeURIComponent(pathname.slice('/api/sources/'.length));
    try {
      await removeSource(id);
      return json(res, 200, { ok: true });
    } catch (err) {
      return json(res, 400, { error: err.message });
    }
  }

  if (pathname.startsWith('/api/sources/') && pathname.endsWith('/refresh') && req.method === 'POST') {
    const id = decodeURIComponent(pathname.slice('/api/sources/'.length, -'/refresh'.length));
    const status = await refreshSource(id);
    return json(res, 200, { ok: !status.error, status });
  }

  if (pathname === '/api/refresh' && req.method === 'POST') {
    return json(res, 200, await refreshAll());
  }

  if (pathname.startsWith('/api/item/') && req.method === 'GET') {
    await ensureCatalog();
    const id = decodeURIComponent(pathname.slice('/api/item/'.length));
    const item = await getItem(id);
    if (!item) return json(res, 404, { error: 'Item nao encontrado' });
    return json(res, 200, {
      item: {
        ...compact(item),
        plot: item.plot || null,
        stream: item.stream || null,
        episodes: item.episodes || null,
        episodesError: item.episodesError || null
      }
    });
  }

  if (pathname === '/api/proxy' && req.method === 'GET') {
    const target = decodeTarget(searchParams.get('u'));
    return proxyStream(req, res, target, originOf(req));
  }

  if (pathname === '/api/remux' && req.method === 'GET') {
    const target = decodeTarget(searchParams.get('u'));
    return remuxToBrowser(res, target, originOf(req));
  }

  return json(res, 404, { error: 'Rota nao encontrada' });
}

const server = createServer(async (req, res) => {
  const url = new URL(req.url || '/', `http://${req.headers.host || 'localhost'}`);
  res.setHeader('x-content-type-options', 'nosniff');

  try {
    if (url.pathname.startsWith('/api/')) {
      if (req.method === 'OPTIONS') {
        res.writeHead(204, {
          'access-control-allow-origin': '*',
          'access-control-allow-methods': 'GET,POST,DELETE,OPTIONS',
          'access-control-allow-headers': 'content-type'
        });
        return res.end();
      }
      return await handleApi(req, res, url);
    }
    return await serveStatic(req, res, url.pathname);
  } catch (err) {
    if (!res.headersSent) json(res, 500, { error: err.message });
    else res.end();
  }
});

server.listen(PORT, HOST, () => {
  console.log('');
  console.log('  ULTRAVISION');
  console.log(`  http://localhost:${PORT}`);
  console.log('  carregando catalogo...');
  console.log('');
  ensureCatalog()
    .then((state) => console.log(`  catalogo pronto: ${state.items.length} itens`))
    .catch((err) => console.error('  falha ao carregar catalogo:', err.message));
});

process.on('unhandledRejection', (err) => {
  console.error('[erro]', err);
});
