// Ingestao por e-mail (IMAP): le mensagens nao lidas, extrai anexos de imagem +
// assunto/corpo e cria um anuncio no backlog.
//
// Duas formas de uso:
//   - pollOnce(): conecta, processa os nao lidos, desconecta. Usada pelo Vercel Cron.
//   - startEmail(): chama pollOnce() em intervalo (modo local de longa duracao).
//
// imapflow e mailparser sao 100% JavaScript (sem dependencias nativas).
import { config } from '../config.js';
import { saveBuffer } from '../lib/images.js';
import { ingestAd } from './create.js';

let timer = null;

async function loadDeps() {
  const [{ ImapFlow }, { simpleParser }] = await Promise.all([import('imapflow'), import('mailparser')]);
  return { ImapFlow, simpleParser };
}

function senderAllowed(fromAddress) {
  const allow = config.email.allowedSenders;
  if (!allow.length) return true;
  const addr = (fromAddress || '').toLowerCase();
  return allow.some((a) => addr.includes(a));
}

async function processParsed(parsed) {
  const fromAddr = parsed.from?.value?.[0]?.address || '';
  if (!senderAllowed(fromAddr)) {
    console.log('[email] remetente ignorado:', fromAddr);
    return false;
  }

  const imagePaths = [];
  for (const att of parsed.attachments || []) {
    if (att.content && /^image\//i.test(att.contentType || '')) {
      imagePaths.push(await saveBuffer(att.content, { mime: att.contentType, name: att.filename }));
    }
  }
  if (!imagePaths.length) {
    console.log('[email] mensagem sem imagem, ignorada:', parsed.subject);
    return false;
  }

  await ingestAd({
    text: (parsed.text || '').trim(),
    subject: parsed.subject || '',
    imagePaths,
    source: 'email',
    sourceMeta: {
      from: fromAddr,
      name: parsed.from?.value?.[0]?.name || fromAddr,
      messageId: parsed.messageId,
    },
    contact: fromAddr || null,
  });
  return true;
}

// Faz UMA passada: conecta, processa os nao lidos, marca como lidos e desconecta.
// Retorna quantas mensagens viraram anuncio.
export async function pollOnce() {
  if (!config.email.enabled) return 0;
  const { ImapFlow, simpleParser } = await loadDeps();

  const client = new ImapFlow({
    host: config.email.host,
    port: config.email.port,
    secure: config.email.tls,
    auth: { user: config.email.user, pass: config.email.password },
    logger: false,
  });

  let processed = 0;
  await client.connect();
  try {
    const lock = await client.getMailboxLock('INBOX');
    try {
      const uids = await client.search({ seen: false }, { uid: true });
      for (const uid of uids || []) {
        try {
          const { content } = await client.download(uid, undefined, { uid: true });
          const parsed = await simpleParser(content);
          const created = await processParsed(parsed);
          await client.messageFlagsAdd(uid, ['\\Seen'], { uid: true });
          if (created) processed++;
        } catch (err) {
          console.error('[email] falha ao processar uid', uid, err.message);
        }
      }
    } finally {
      lock.release();
    }
  } finally {
    await client.logout().catch(() => {});
  }
  return processed;
}

// Modo local: verifica a caixa em intervalo (o Vercel usa o cron no lugar disto).
export async function startEmail() {
  if (!config.email.enabled) return;
  const run = () =>
    pollOnce()
      .then((n) => {
        if (n) console.log(`[email] ${n} nova(s) mensagem(ns) processada(s).`);
      })
      .catch((e) => console.error('[email] poll:', e.message));

  console.log(`[email] monitorando ${config.email.user} a cada ${config.email.pollSeconds}s.`);
  run();
  timer = setInterval(run, config.email.pollSeconds * 1000);
}

export function stopEmail() {
  if (timer) clearInterval(timer);
  timer = null;
}
