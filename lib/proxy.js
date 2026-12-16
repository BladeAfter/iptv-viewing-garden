const UA =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36';

export function encodeTarget(url) {
  return Buffer.from(String(url), 'utf8').toString('base64url');
}

export function decodeTarget(token) {
  const clean = String(token || '').split('.')[0];
  const value = Buffer.from(clean, 'base64url').toString('utf8');
  const parsed = new URL(value);
  if (!/^https?:$/.test(parsed.protocol)) throw new Error('Protocolo não suportado');
  return parsed.href;
}

export function rewritePlaylist(text, baseUrl, origin) {
  const lines = String(text).split(/\r?\n/);
  const isMaster = lines.some((line) => /^#EXT-X-STREAM-INF:/i.test(line.trim()));
  const hasH264 = lines.some((line) => /^#EXT-X-STREAM-INF:/i.test(line.trim()) && !/av01/i.test(line));
  const fmp4 = lines.some((line) => /^#EXT-X-MAP:/i.test(line.trim()));
  const mediaExt = fmp4 ? '.m4s' : '.ts';

  const proxify = (raw, ext = '') => {
    try {
      return `${origin}/api/proxy?u=${encodeTarget(new URL(raw, baseUrl).href)}${ext}`;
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

    out.push(proxify(trimmed, isMaster ? '.m3u8' : mediaExt));
  }

  return out.join('\n');
}

export async function proxyStream(req, res, target, origin) {
  const headers = {
    'user-agent': UA,
    accept: '*/*',
    'accept-language': 'pt-BR,pt;q=0.9,en;q=0.8'
  };
  try {
    const host = new URL(target).hostname;
    if (/(^|\.)(?:watchanimehentai\.com|muitohentai\.club|baixarhentais\.com)$/i.test(host)) {
      headers.referer = 'https://hentailandia.com/';
    }
  } catch {
    /* alvo inválido deixa o fetch falhar com a mensagem original */
  }
  if (req.headers.range) headers.range = req.headers.range;

  // Aborta o download na origem quando o player fecha a conexão ou troca de faixa.
  // Sem isso o fetch continua lendo (e segurando sockets/buffers) até o fim do arquivo.
  const controller = new AbortController();
  const abortUpstream = () => {
    if (!controller.signal.aborted) controller.abort();
  };
  const onClose = () => {
    if (!res.writableFinished) abortUpstream();
  };
  res.on('close', onClose);
  res.on('error', abortUpstream);
  req.on('aborted', abortUpstream);

  const fail = (status, message) => {
    if (res.destroyed || res.headersSent) return;
    res.writeHead(status, { 'content-type': 'application/json', 'access-control-allow-origin': '*' });
    res.end(JSON.stringify({ error: message }));
  };

  let upstream;
  try {
    upstream = await fetch(target, { headers, redirect: 'follow', signal: controller.signal });
  } catch (err) {
    fail(502, `Fonte inacessível: ${err.message}`);
    return;
  }

  if ((!upstream.ok && upstream.status !== 206) || res.destroyed) {
    if (res.destroyed) {
      abortUpstream();
      return;
    }
    fail(
      upstream.status === 401 || upstream.status === 403 ? 403 : 502,
      `Fonte respondeu ${upstream.status}`
    );
    return;
  }

  const type = upstream.headers.get('content-type') || '';
  const isHls = /mpegurl|vnd\.apple/i.test(type) || /\.m3u8(\?|$)/i.test(target);

  if (isHls) {
    let text;
    try {
      text = await upstream.text();
    } catch (err) {
      fail(502, `Fonte inacessível: ${err.message}`);
      return;
    }
    if (res.destroyed) return;
    res.writeHead(200, {
      'content-type': 'application/vnd.apple.mpegurl',
      'access-control-allow-origin': '*',
      'cache-control': 'no-store'
    });
    res.end(rewritePlaylist(text, target, origin));
    return;
  }

  const outHeaders = {
    'content-type': /^image\//i.test(type) ? 'video/mp4' : type || 'application/octet-stream',
    'access-control-allow-origin': '*',
    'access-control-expose-headers': 'content-length,content-range',
    'accept-ranges': 'bytes',
    'cache-control': 'no-store'
  };
  for (const name of ['content-length', 'content-range']) {
    const value = upstream.headers.get(name);
    if (value) outHeaders[name] = value;
  }

  if (!upstream.body) {
    res.writeHead(upstream.status, outHeaders);
    res.end();
    return;
  }

  res.writeHead(upstream.status, outHeaders);
  // Bombeia o corpo manualmente para conseguir abortar o fetch de verdade:
  // destruir um Readable.fromWeb não fecha o socket do undici sozinho.
  const reader = upstream.body.getReader();
  let closed = false;
  res.on('close', () => {
    if (!res.writableFinished) {
      closed = true;
      reader.cancel().catch(() => {});
    }
  });
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done || closed || res.destroyed) break;
      if (!res.write(value)) {
        await new Promise((resolve) => {
          const finish = () => {
            res.off('drain', finish);
            res.off('close', finish);
            resolve();
          };
          res.once('drain', finish);
          res.once('close', finish);
        });
      }
    }
    if (!closed && !res.destroyed) res.end();
  } catch (err) {
    abortUpstream();
    if (!closed && !res.destroyed) res.destroy();
  }
}
