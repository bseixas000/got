// Utilitarios para salvar imagens recebidas (Telegram, e-mail) no disco.
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { config } from '../config.js';

const EXT_BY_MIME = {
  'image/jpeg': '.jpg',
  'image/jpg': '.jpg',
  'image/png': '.png',
  'image/webp': '.webp',
  'image/gif': '.gif',
  'image/heic': '.heic',
};

function extFrom(mime, fallbackName = '') {
  if (mime && EXT_BY_MIME[mime.toLowerCase()]) return EXT_BY_MIME[mime.toLowerCase()];
  const ext = path.extname(fallbackName || '').toLowerCase();
  if (['.jpg', '.jpeg', '.png', '.webp', '.gif', '.heic'].includes(ext)) return ext === '.jpeg' ? '.jpg' : ext;
  return '.jpg';
}

function randomName(ext) {
  return crypto.randomBytes(8).toString('hex') + Date.now().toString(36) + ext;
}

// Salva um Buffer como arquivo em data/uploads e devolve o caminho relativo (uploads/xxx.jpg).
export function saveBuffer(buffer, { mime, name } = {}) {
  fs.mkdirSync(config.uploadsDir, { recursive: true });
  const ext = extFrom(mime, name);
  const filename = randomName(ext);
  fs.writeFileSync(path.join(config.uploadsDir, filename), buffer);
  return `uploads/${filename}`;
}

// Baixa uma imagem de uma URL (usado pelo Telegram) e salva no disco.
export async function saveFromUrl(url, { mime } = {}) {
  const res = await fetch(url);
  if (!res.ok) throw new Error(`download falhou (${res.status})`);
  const buf = Buffer.from(await res.arrayBuffer());
  const type = mime || res.headers.get('content-type') || 'image/jpeg';
  return saveBuffer(buf, { mime: type });
}

// Remove do disco os arquivos de imagem de um anuncio (caminhos relativos "uploads/..").
export function removeImages(relPaths = []) {
  for (const rel of relPaths) {
    if (!rel || !rel.startsWith('uploads/')) continue;
    const abs = path.join(config.dataDir, rel);
    try {
      fs.rmSync(abs, { force: true });
    } catch {}
  }
}
