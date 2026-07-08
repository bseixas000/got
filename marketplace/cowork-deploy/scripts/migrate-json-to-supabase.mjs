// Migra os anuncios de data/db.json (versao local) para a tabela `ads` do Supabase.
// NAO copia as imagens que estavam em disco (re-suba pelo painel os anuncios antigos).
//
// Uso (na pasta marketplace/):
//   SUPABASE_URL=... SUPABASE_SERVICE_ROLE_KEY=... \
//   node cowork-deploy/scripts/migrate-json-to-supabase.mjs
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createClient } from '@supabase/supabase-js';

const url = process.env.SUPABASE_URL;
const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
if (!url || !key) {
  console.error('Defina SUPABASE_URL e SUPABASE_SERVICE_ROLE_KEY.');
  process.exit(1);
}

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const dbFile = path.resolve(__dirname, '../../data/db.json'); // marketplace/data/db.json

if (!fs.existsSync(dbFile)) {
  console.error('Nao encontrei', dbFile, '- nada para migrar.');
  process.exit(0);
}

const { ads = [] } = JSON.parse(fs.readFileSync(dbFile, 'utf8'));
if (!ads.length) {
  console.log('Nenhum anuncio em db.json.');
  process.exit(0);
}

const supabase = createClient(url, key, { auth: { persistSession: false } });

// Mantem apenas imagens que ja sejam URLs absolutas (as de disco "uploads/.." nao existem no Vercel).
const keepAbsolute = (imgs = []) => imgs.filter((i) => /^https?:\/\//i.test(i));

const rows = ads.map((a) => ({
  id: a.id, // preserva o id
  title: a.title,
  price: a.price,
  price_text: a.priceText || '',
  currency: a.currency || 'BRL',
  description: a.description || '',
  category: a.category || null,
  contact: a.contact || null,
  images: keepAbsolute(a.images),
  status: a.status || 'backlog',
  source: a.source || 'manual',
  source_meta: a.sourceMeta || null,
  created_at: a.createdAt,
  updated_at: a.updatedAt,
  published_at: a.publishedAt || null,
}));

const { data, error } = await supabase.from('ads').upsert(rows, { onConflict: 'id' }).select('id');
if (error) {
  console.error('Erro ao migrar:', error.message);
  process.exit(1);
}
console.log(`Migrados ${data.length} anuncios para o Supabase.`);
const semImg = ads.filter((a) => keepAbsolute(a.images).length === 0).length;
if (semImg) console.log(`Atencao: ${semImg} anuncio(s) ficaram sem imagem (eram de disco). Re-suba pelo painel.`);
