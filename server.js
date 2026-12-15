import { createServer } from 'node:http';
import { promises as fs } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  addSource,
  catalogJob,
  catalogSummary,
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
import {
  cancelCreditOrder,
  changePassword,
  clearSessionCookie,
  clientIp,
  confirmCreditOrder,
  createClient,
  createCreditOrder,
  createPanel,
  creditStore,
  decidePanel,
  deleteClient,
  ensureStore,
  isAdultAllowed,
  isSecure,
  login,
  logout,
  overview,
  publicSession,
  readSession,
  rejectCreditOrder,
  resetPanelPassword,
  revokeSession,
  sessionCookie,
  setCredits,
  signup,
  syncProvider,
  updateClient,
  updateCreditSettings
} from './lib/auth.js';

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

const PAGE_ALIASES = {
  '/entrar': '/entrar.html',
  '/cadastro': '/cadastro.html',
  '/painel': '/painel.html'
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

function redirect(res, location) {
  res.writeHead(302, { location, 'cache-control': 'no-store' });
  res.end();
}

function fail(res, err) {
  return json(res, Number(err?.status) || 400, { error: err?.message || 'Erro inesperado' });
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
    const err = new Error('JSON invalido');
    err.status = 400;
    throw err;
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
    'cache-control': 'no-cache',
    'x-frame-options': 'SAMEORIGIN',
    'referrer-policy': 'strict-origin-when-cross-origin'
  });
  res.end(data);
}

async function requireSession(req, res, roles) {
  const session = await readSession(req);
  if (!session) {
    json(res, 401, { error: 'Faça login para continuar', code: 'auth' });
    return null;
  }
  if (roles && !roles.includes(session.role)) {
    json(res, 403, { error: 'Sua conta não tem permissão para isso' });
    return null;
  }
  return session;
}

async function handleAuth(req, res, url) {
  const { pathname } = url;

  if (pathname === '/api/auth/me' && req.method === 'GET') {
    const session = await readSession(req);
    return json(res, 200, { ok: true, session: session ? publicSession(session) : null });
  }

  if (pathname === '/api/auth/login' && req.method === 'POST') {
    const body = await readBody(req);
    try {
      const result = await login({
        mode: body.mode === 'panel' ? 'panel' : 'client',
        identifier: body.identifier || body.username || body.email,
        password: body.password,
        ip: clientIp(req),
        ua: req.headers['user-agent']
      });
      res.setHeader('set-cookie', sessionCookie(result.token, result.maxAge, isSecure(req)));
      return json(res, 200, { ok: true, session: result.session });
    } catch (err) {
      return fail(res, err);
    }
  }

  if (pathname === '/api/auth/signup' && req.method === 'POST') {
    const body = await readBody(req);
    try {
      const panel = await signup({ email: body.email, password: body.password, name: body.name });
      return json(res, 200, { ok: true, panel });
    } catch (err) {
      return fail(res, err);
    }
  }

  if (pathname === '/api/auth/logout' && req.method === 'POST') {
    logout(req);
    res.setHeader('set-cookie', clearSessionCookie(isSecure(req)));
    return json(res, 200, { ok: true });
  }

  return false;
}

async function handlePanel(req, res, url) {
  const { pathname } = url;

  if (pathname === '/api/panel/overview' && req.method === 'GET') {
    const session = await requireSession(req, res, ['admin', 'panel']);
    if (!session) return;
    try {
      return json(res, 200, await overview(session));
    } catch (err) {
      return fail(res, err);
    }
  }

  if (pathname === '/api/panel/clients' && req.method === 'POST') {
    const session = await requireSession(req, res, ['admin', 'panel']);
    if (!session) return;
    try {
      return json(res, 200, await createClient(session, await readBody(req)));
    } catch (err) {
      return fail(res, err);
    }
  }

  if (pathname.startsWith('/api/panel/clients/')) {
    const session = await requireSession(req, res, ['admin', 'panel']);
    if (!session) return;
    const id = decodeURIComponent(pathname.slice('/api/panel/clients/'.length));
    try {
      if (req.method === 'DELETE') {
        return json(res, 200, await deleteClient(session, id));
      }
      if (req.method === 'POST') {
        return json(res, 200, await updateClient(session, id, await readBody(req)));
      }
    } catch (err) {
      return fail(res, err);
    }
  }

  if (pathname === '/api/panel/panels' && req.method === 'POST') {
    const session = await requireSession(req, res, ['admin']);
    if (!session) return;
    try {
      return json(res, 200, await createPanel(session, await readBody(req)));
    } catch (err) {
      return fail(res, err);
    }
  }

  const panelAction = pathname.match(
    /^\/api\/panel\/panels\/([^/]+)\/(approve|reject|block|unblock|credits|password)$/
  );
  if (panelAction) {
    const session = await requireSession(req, res, ['admin']);
    if (!session) return;
    const id = decodeURIComponent(panelAction[1]);
    const action = panelAction[2];
    try {
      if (action === 'credits') {
        return json(res, 200, await setCredits(session, id, await readBody(req)));
      }
      if (action === 'password') {
        const body = await readBody(req);
        return json(res, 200, await resetPanelPassword(session, id, body.password));
      }
      return json(res, 200, await decidePanel(session, id, action));
    } catch (err) {
      return fail(res, err);
    }
  }

  if (pathname === '/api/panel/password' && req.method === 'POST') {
    const session = await requireSession(req, res, ['admin', 'panel']);
    if (!session) return;
    try {
      const body = await readBody(req);
      return json(res, 200, await changePassword(session, body.current, body.next));
    } catch (err) {
      return fail(res, err);
    }
  }

  if (pathname === '/api/panel/credits' && req.method === 'GET') {
    const session = await requireSession(req, res, ['admin', 'panel']);
    if (!session) return;
    try {
      return json(res, 200, await creditStore(session));
    } catch (err) {
      return fail(res, err);
    }
  }

  if (pathname === '/api/panel/credits/orders' && req.method === 'POST') {
    const session = await requireSession(req, res, ['panel']);
    if (!session) return;
    try {
      return json(res, 200, await createCreditOrder(session, await readBody(req)));
    } catch (err) {
      return fail(res, err);
    }
  }

  const creditOrderAction = pathname.match(/^\/api\/panel\/credits\/orders\/([^/]+)\/(cancel|confirm|reject)$/);
  if (creditOrderAction && req.method === 'POST') {
    const action = creditOrderAction[2];
    const session = await requireSession(req, res, action === 'cancel' ? ['admin', 'panel'] : ['admin']);
    if (!session) return;
    const id = decodeURIComponent(creditOrderAction[1]);
    try {
      if (action === 'cancel') return json(res, 200, await cancelCreditOrder(session, id));
      if (action === 'confirm') return json(res, 200, await confirmCreditOrder(session, id));
      return json(res, 200, await rejectCreditOrder(session, id));
    } catch (err) {
      return fail(res, err);
    }
  }

  if (pathname === '/api/panel/credits/settings' && req.method === 'POST') {
    const session = await requireSession(req, res, ['admin']);
    if (!session) return;
    try {
      return json(res, 200, await updateCreditSettings(session, await readBody(req)));
    } catch (err) {
      return fail(res, err);
    }
  }

  const kick = pathname.match(/^\/api\/panel\/sessions\/([^/]+)\/kick$/);
  if (kick && req.method === 'POST') {
    const session = await requireSession(req, res, ['admin', 'panel']);
    if (!session) return;
    try {
      return json(res, 200, await revokeSession(session, decodeURIComponent(kick[1])));
    } catch (err) {
      return fail(res, err);
    }
  }

  return false;
}

async function handleApi(req, res, url) {
  const { pathname, searchParams } = url;

  if (pathname === '/api/health') {
    const state = getState();
    const stats = state.stats || {};
    return json(res, 200, {
      ok: true,
      version: state.version,
      items: stats.media || 0,
      titles: stats.media || 0,
      sources: stats.sources || 0,
      builtAt: state.builtAt || null
    });
  }

  if (pathname.startsWith('/api/auth/') || pathname.startsWith('/api/panel/')) {
    const handled = await handleAuth(req, res, url);
    if (handled !== false) return;
    const panelHandled = await handlePanel(req, res, url);
    if (panelHandled !== false) return;
    return json(res, 404, { error: 'Rota nao encontrada' });
  }

  const session = await requireSession(req, res, ['client', 'admin']);
  if (!session) return;
  const allowAdult = isAdultAllowed(session);

  if (pathname === '/api/home' && req.method === 'GET') {
    await ensureCatalog();
    return json(res, 200, home(allowAdult));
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
    if (section === 'adulto' && !allowAdult) {
      return json(res, 403, {
        error: 'Sua conta não tem acesso ao conteúdo adulto. Fale com o suporte para liberar.',
        code: 'adult'
      });
    }
    return json(
      res,
      200,
      query({ section, kind, service, adult, genre, audio, q, year, sort, limit, offset, allowAdult })
    );
  }

  if (pathname === '/api/search' && req.method === 'GET') {
    await ensureCatalog();
    const term = String(searchParams.get('q') || '').trim();
    if (term.length < 2) return json(res, 200, { total: 0, items: [], years: [], adultAllowed: allowAdult });
    try {
      return json(res, 200, await searchCatalog(term, { allowAdult }));
    } catch (err) {
      return json(res, 502, { error: err.message });
    }
  }

  if (pathname === '/api/stream' && req.method === 'GET') {
    const episodeId = String(searchParams.get('ep') || '').trim();
    if (!episodeId) return json(res, 400, { error: 'Informe o episódio' });
    if (!allowAdult && episodeId.startsWith('hl:')) {
      return json(res, 403, { error: 'Sua conta não tem acesso ao conteúdo adulto.', code: 'adult' });
    }
    try {
      return json(res, 200, await resolveStream(episodeId));
    } catch (err) {
      return json(res, 502, { error: err.message });
    }
  }

  if (pathname === '/api/sources' && req.method === 'GET') {
    if (session.role !== 'admin') return json(res, 403, { error: 'Somente o administrador' });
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
        portuguese: !!source.portuguese,
        ...(state.status[source.id] || {})
      }))
    });
  }

  if (pathname === '/api/sources' && req.method === 'POST') {
    if (session.role !== 'admin') return json(res, 403, { error: 'Somente o administrador' });
    const body = await readBody(req);
    try {
      const result = await addSource(body);
      return json(res, 200, { ok: true, source: result.source, count: result.count });
    } catch (err) {
      return json(res, 400, { error: err.message });
    }
  }

  if (pathname.startsWith('/api/sources/') && req.method === 'DELETE') {
    if (session.role !== 'admin') return json(res, 403, { error: 'Somente o administrador' });
    const id = decodeURIComponent(pathname.slice('/api/sources/'.length));
    try {
      await removeSource(id);
      return json(res, 200, { ok: true });
    } catch (err) {
      return json(res, 400, { error: err.message });
    }
  }

  if (pathname.startsWith('/api/sources/') && pathname.endsWith('/refresh') && req.method === 'POST') {
    if (session.role !== 'admin') return json(res, 403, { error: 'Somente o administrador' });
    const id = decodeURIComponent(pathname.slice('/api/sources/'.length, -'/refresh'.length));
    const status = await refreshSource(id);
    return json(res, 200, { ok: !status.error, status });
  }

  if (pathname === '/api/catalog/status' && req.method === 'GET') {
    await ensureCatalog();
    return json(res, 200, catalogJob());
  }

  if (pathname === '/api/catalog/stats' && req.method === 'GET') {
    if (session.role !== 'admin') return json(res, 403, { error: 'Somente o administrador' });
    await ensureCatalog();
    return json(res, 200, catalogSummary() || {});
  }

  if (pathname === '/api/refresh' && req.method === 'POST') {
    if (session.role !== 'admin') return json(res, 403, { error: 'Somente o administrador' });
    return json(res, 200, await refreshAll());
  }

  if (pathname.startsWith('/api/item/') && req.method === 'GET') {
    await ensureCatalog();
    const id = decodeURIComponent(pathname.slice('/api/item/'.length));
    const item = await getItem(id);
    if (!item) return json(res, 404, { error: 'Item nao encontrado' });
    if (item.adult && !allowAdult) {
      return json(res, 403, { error: 'Sua conta não tem acesso ao conteúdo adulto.', code: 'adult' });
    }
    return json(res, 200, {
      item: {
        ...compact(item),
        plot: item.plot || null,
        titles: item.titles || null,
        sources: item.sources || null,
        stream: item.stream || null,
        episodes: item.episodes || null,
        episodesError: item.episodesError || null,
        tmdbId: item.tmdbId || null,
        imdbId: item.imdbId || null,
        duration: item.duration || null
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

    const pathname = PAGE_ALIASES[url.pathname] || url.pathname;
    if (pathname === '/' || pathname === '/index.html') {
      const session = await readSession(req);
      if (!session) return redirect(res, '/entrar');
      if (session.role === 'panel') return redirect(res, '/painel');
    }
    return await serveStatic(req, res, pathname);
  } catch (err) {
    if (!res.headersSent) json(res, 500, { error: err.message });
    else res.end();
  }
});

await ensureStore();
await syncProvider();

server.listen(PORT, HOST, () => {
  console.log('');
  console.log('  ULTRAVISION');
  console.log(`  http://localhost:${PORT}`);
  console.log('  carregando catalogo...');
  console.log('');
  ensureCatalog()
    .then((loaded) => console.log(`  catálogo pronto: ${loaded.stats?.media || 0} títulos`))
    .catch((err) => console.error('  falha ao carregar catalogo:', err.message));
});

process.on('unhandledRejection', (err) => {
  console.error('[erro]', err);
});
