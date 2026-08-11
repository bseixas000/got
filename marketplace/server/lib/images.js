// Salva imagens no Supabase Storage (quando configurado) ou no disco local.
// A mesma interface (saveBuffer/saveFromUrl/removeImages) atende os dois modos;
// no Storage retorna URL absoluta, no disco retorna "uploads/<arquivo>".
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { config } from '../config.js';
import { supabase } from './supabase.js';

const EXT_BY_MIME = {
  'image/jpeg': '.jpg',
  'image/jpg': '.jpg',
  'image/png': '.png',
  'image/webp': '.webp',
  'image/gif': '.gif',
  'image/heic': '.heic',
};

function extFrom(mime, name = '') {
  if (mime && EXT_BY_MIME[mime.toLowerCase()]) return EXT_BY_MIME[mime.toLowerCase()];
  const ext = path.extname(name || '').toLowerCase();
  if (['.jpg', '.jpeg', '.png', '.webp', '.gif', '.heic'].includes(ext)) return ext === '.jpeg' ? '.jpg' : ext;
  return '.jpg';
}

const randomName = (ext) => crypto.randomBytes(8).toString('hex') + Date.now().toString(36) + ext;

// Salva um Buffer. Retorna URL publica (Supabase) ou caminho relativo (disco).
export async function saveBuffer(buffer, { mime, name } = {}) {
  const ext = extFrom(mime, name);
  const filename = randomName(ext);

  if (supabase) {
    const { error } = await supabase.storage
      .from(config.supabase.bucket)
      .upload(filename, buffer, { contentType: mime || 'image/jpeg', upsert: false });
    if (error) throw new Error('upload Supabase: ' + error.message);
    const { data } = supabase.storage.from(config.supabase.bucket).getPublicUrl(filename);
    return data.publicUrl;
  }

  fs.mkdirSync(config.uploadsDir, { recursive: true });
  fs.writeFileSync(path.join(config.uploadsDir, filename), buffer);
  return `uploads/${filename}`;
}

// Baixa uma imagem de uma URL (usado pelo Telegram) e salva.
export async function saveFromUrl(url, { mime } = {}) {
  const res = await fetch(url);
  if (!res.ok) throw new Error(`download falhou (${res.status})`);
  const buf = Buffer.from(await res.arrayBuffer());
  return saveBuffer(buf, { mime: mime || res.headers.get('content-type') || 'image/jpeg' });
}

// Remove imagens (do bucket do Storage ou do disco), conforme o modo.
export async function removeImages(images = []) {
  if (supabase) {
    const marker = `/${config.supabase.bucket}/`;
    const keys = images
      .filter(Boolean)
      .map((u) => (u.includes(marker) ? u.split(marker)[1] : null))
      .filter(Boolean);
    if (keys.length) await supabase.storage.from(config.supabase.bucket).remove(keys);
    return;
  }
  for (const rel of images) {
    if (!rel || !rel.startsWith('uploads/')) continue;
    try {
      fs.rmSync(path.join(config.dataDir, rel), { force: true });
    } catch {}
  }
}
