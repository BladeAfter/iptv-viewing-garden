import { createServer, request } from 'node:http';
import { pipeline } from 'node:stream';

const PORT = Number(process.env.PROXY_PORT || 8090);
const HOST = process.env.PROXY_HOST || '0.0.0.0';
const PORTAL_PORT = Number(process.env.PORTAL_PORT || 8095);
const PROVIDER_PORT = Number(process.env.PROVIDER_PORT || 8081);
const UPSTREAM_HOST = '127.0.0.1';
const PREFIX = '/tv';

function route(rawUrl) {
  const url = rawUrl || '/';
  if (url === PREFIX || url.startsWith(`${PREFIX}/`) || url.startsWith(`${PREFIX}?`)) {
    return { port: PROVIDER_PORT, path: url.slice(PREFIX.length) || '/', prefix: PREFIX };
  }
  return { port: PORTAL_PORT, path: url, prefix: '' };
}

function forwardedHeaders(req, prefix) {
  const originalHost = req.headers['x-forwarded-host'] || req.headers.host || `localhost:${PORT}`;
  const proto = String(req.headers['x-forwarded-proto'] || 'http').split(',')[0].trim() || 'http';
  const headers = { ...req.headers };
  headers.host = originalHost;
  headers['x-forwarded-host'] = originalHost;
  headers['x-forwarded-proto'] = proto;
  headers['x-forwarded-for'] = [req.headers['x-forwarded-for'], req.socket?.remoteAddress]
    .filter(Boolean)
    .join(', ');
  if (prefix) headers['x-forwarded-prefix'] = prefix;
  else delete headers['x-forwarded-prefix'];
  return headers;
}

async function health(res) {
  const check = async (port, path) => {
    try {
      const r = await fetch(`http://${UPSTREAM_HOST}:${port}${path}`, { signal: AbortSignal.timeout(4000) });
      return { ok: r.ok, status: r.status };
    } catch (err) {
      return { ok: false, error: err.message };
    }
  };
  const [portal, provider] = await Promise.all([check(PORTAL_PORT, '/api/health'), check(PROVIDER_PORT, '/health')]);
  res.writeHead(200, { 'content-type': 'application/json' });
  res.end(JSON.stringify({ ok: portal.ok && provider.ok, portal, provider, prefix: PREFIX }, null, 2));
}

const server = createServer((req, res) => {
  const rawUrl = req.url || '/';
  if (rawUrl === '/__deploy/health') {
    health(res);
    return;
  }

  const target = route(rawUrl);

  // Em streaming de vídeo o cliente fecha a aba/troca de faixa o tempo todo.
  // Sem derrubar o pedido ao portal nesses casos, cada vídeo abandonado deixa
  // um socket preso segurando buffers do kernel até estourar a memória TCP da VPS.
  const abortUpstream = () => {
    if (!upstream.destroyed) upstream.destroy();
  };

  const upstream = request(
    {
      host: UPSTREAM_HOST,
      port: target.port,
      method: req.method,
      path: target.path,
      headers: forwardedHeaders(req, target.prefix)
    },
    (upstreamRes) => {
      res.writeHead(upstreamRes.statusCode || 502, upstreamRes.headers);
      pipeline(upstreamRes, res, (err) => {
        if (err && !res.writableEnded) res.destroy();
      });
    }
  );

  upstream.on('error', (err) => {
    if (res.headersSent || res.destroyed) {
      if (!res.writableEnded) res.destroy();
      return;
    }
    res.writeHead(502, { 'content-type': 'application/json; charset=utf-8' });
    res.end(JSON.stringify({ error: 'Servidor indisponivel', detail: err.message }));
  });

  const onClientGone = () => {
    if (!res.writableFinished) abortUpstream();
  };
  res.on('close', onClientGone);
  res.on('error', abortUpstream);
  req.on('error', abortUpstream);
  req.on('aborted', abortUpstream);
  req.pipe(upstream);
});

server.requestTimeout = 0;
server.headersTimeout = 120_000;

server.listen(PORT, HOST, () => {
  console.log('');
  console.log('  LUNYX DEPLOY');
  console.log(`  entrada:  http://localhost:${PORT}`);
  console.log(`  portal:   /        -> 127.0.0.1:${PORTAL_PORT}`);
  console.log(`  provedor: ${PREFIX}     -> 127.0.0.1:${PROVIDER_PORT}`);
  console.log('');
});
