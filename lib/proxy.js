import { Readable } from 'node:stream';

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

  let upstream;
  try {
    upstream = await fetch(target, { headers, redirect: 'follow' });
  } catch (err) {
    res.writeHead(502, { 'content-type': 'application/json', 'access-control-allow-origin': '*' });
    res.end(JSON.stringify({ error: `Fonte inacessível: ${err.message}` }));
    return;
  }

  if (!upstream.ok && upstream.status !== 206) {
    res.writeHead(upstream.status === 401 || upstream.status === 403 ? 403 : 502, {
      'content-type': 'application/json',
      'access-control-allow-origin': '*'
    });
    res.end(JSON.stringify({ error: `Fonte respondeu ${upstream.status}` }));
    return;
  }

  const type = upstream.headers.get('content-type') || '';
  const isHls = /mpegurl|vnd\.apple/i.test(type) || /\.m3u8(\?|$)/i.test(target);

  if (isHls) {
    const text = await upstream.text();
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

  res.writeHead(upstream.status, outHeaders);
  if (!upstream.body) {
    res.end();
    return;
  }
  const stream = Readable.fromWeb(upstream.body);
  stream.on('error', () => {
    if (!res.writableEnded) res.destroy();
  });
  res.on('close', () => {
    if (!stream.destroyed) stream.destroy();
  });
  stream.pipe(res);
}
