// Popula o catalogo com anuncios de exemplo (incluindo alguns no backlog).
// Gera imagens placeholder em SVG para nao depender de arquivos externos.
// Uso:  npm run seed        (adiciona exemplos)
//       npm run seed -- --reset   (limpa tudo antes)
import fs from 'node:fs';
import path from 'node:path';
import { config } from '../server/config.js';
import * as store from '../server/db.js';

fs.mkdirSync(config.uploadsDir, { recursive: true });

function placeholder(label, color) {
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="600" height="450">
    <rect width="600" height="450" fill="${color}"/>
    <text x="50%" y="50%" font-family="Arial" font-size="34" fill="#ffffff" text-anchor="middle" dominant-baseline="middle">${label}</text>
  </svg>`;
  const name = 'seed-' + Buffer.from(label).toString('hex').slice(0, 10) + '.svg';
  fs.writeFileSync(path.join(config.uploadsDir, name), svg);
  return 'uploads/' + name;
}

if (process.argv.includes('--reset')) {
  store._reset();
  console.log('Base zerada.');
}

const seedAds = [
  {
    title: 'iPhone 13 128GB',
    price: 2899.9,
    category: 'Eletronicos',
    description: 'iPhone 13 usado, 128GB, bateria 89%, sem marcas de uso.\nAcompanha caixa e carregador.',
    contact: '5511999998888',
    images: [placeholder('iPhone 13', '#2563eb')],
    status: 'published',
    source: 'telegram',
  },
  {
    title: 'Sofa retratil 3 lugares',
    price: 1200,
    category: 'Moveis',
    description: 'Sofa retratil e reclinavel, tecido suede cinza. Muito confortavel.',
    contact: 'vendas@exemplo.com',
    images: [placeholder('Sofa', '#059669')],
    status: 'published',
    source: 'email',
  },
  {
    title: 'Bicicleta aro 29',
    price: 950,
    category: 'Esporte',
    description: 'Mountain bike aro 29, 21 marchas, freio a disco. Pouco usada.',
    contact: '5511988887777',
    images: [placeholder('Bike aro 29', '#d97706')],
    status: 'published',
    source: 'manual',
  },
  {
    title: 'Notebook Dell i5',
    price: null,
    category: 'Eletronicos',
    description: 'Notebook Dell, Core i5, 8GB RAM, SSD 256GB. Preco a combinar.',
    contact: '5511977776666',
    images: [placeholder('Notebook Dell', '#7c3aed')],
    status: 'published',
    source: 'manual',
  },
  {
    title: 'Guarda-roupa 6 portas',
    price: 680,
    category: 'Moveis',
    description: 'Guarda-roupa casal 6 portas, cor branco, com espelho.',
    contact: '5511966665555',
    images: [placeholder('Guarda-roupa', '#0891b2')],
    status: 'backlog',
    source: 'telegram',
  },
  {
    title: 'Mesa de jantar recebida por e-mail',
    price: 450,
    category: 'Moveis',
    description: 'Mesa de jantar 4 lugares em madeira. Anuncio veio por e-mail, aguardando revisao.',
    contact: 'cliente@exemplo.com',
    images: [placeholder('Mesa jantar', '#db2777')],
    status: 'backlog',
    source: 'email',
  },
];

for (const a of seedAds) {
  store.createAd({ ...a, priceText: a.price != null ? `R$ ${a.price}` : '' });
}

console.log(`Criados ${seedAds.length} anuncios de exemplo.`);
console.log(store.stats());
