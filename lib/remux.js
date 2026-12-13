import { spawn } from 'node:child_process';
import { encodeTarget } from './proxy.js';

const FFMPEG = process.env.FFMPEG_PATH || 'ffmpeg';

export function remuxToBrowser(res, target, origin) {
  const input =
    origin && /^https?:/i.test(target) ? `${origin}/api/proxy?u=${encodeTarget(target)}` : target;
  const isTs = /\.ts(\?|$)/i.test(target);
  const args = [
    '-hide_banner',
    '-loglevel', 'error',
    '-i', input,
    '-c', 'copy',
    ...(isTs ? ['-bsf:a', 'aac_adtstoasc'] : []),
    '-movflags', 'frag_keyframe+empty_moov+default_base_moof',
    '-f', 'mp4',
    'pipe:1'
  ];

  let child;
  try {
    child = spawn(FFMPEG, args, { stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true });
  } catch {
    res.writeHead(500, { 'content-type': 'application/json', 'access-control-allow-origin': '*' });
    res.end(JSON.stringify({ error: 'ffmpeg não encontrado' }));
    return;
  }

  let started = false;
  const fail = (message) => {
    if (started || res.headersSent) return;
    started = true;
    res.writeHead(502, { 'content-type': 'application/json', 'access-control-allow-origin': '*' });
    res.end(JSON.stringify({ error: message }));
  };

  child.on('error', () => fail('ffmpeg não encontrado neste computador'));
  child.stderr.on('data', (chunk) => {
    process.stderr.write(`[remux] ${String(chunk).trim()}\n`);
  });

  child.stdout.once('data', (chunk) => {
    if (started) return;
    started = true;
    res.writeHead(200, {
      'content-type': 'video/mp4',
      'access-control-allow-origin': '*',
      'cache-control': 'no-store'
    });
    res.write(chunk);
    child.stdout.pipe(res);
  });

  child.on('close', (code) => {
    if (!started && code !== 0) fail('Falha ao converter a fonte');
    else if (!res.writableEnded) res.end();
  });

  res.on('close', () => {
    if (!child.killed) child.kill('SIGKILL');
  });
}
