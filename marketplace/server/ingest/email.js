// Ingestao por e-mail (IMAP). Conecta numa caixa, le mensagens nao lidas,
// extrai anexos de imagem + assunto/corpo e cria um anuncio no backlog.
//
// Usa imapflow (IDLE quando disponivel, com fallback para polling) e mailparser.
// Ambas sao bibliotecas 100% JavaScript, sem dependencias nativas.
import { config } from '../config.js';
import { saveBuffer } from '../lib/images.js';
import { ingestAd } from './create.js';

let client = null;
let stopping = false;

// Importa as libs sob demanda para nao quebrar caso o usuario nao use e-mail.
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

async function processMessage(simpleParser, source) {
  const parsed = await simpleParser(source);

  const fromAddr = parsed.from?.value?.[0]?.address || '';
  if (!senderAllowed(fromAddr)) {
    console.log('[email] remetente ignorado:', fromAddr);
    return;
  }

  // Salva anexos de imagem.
  const imagePaths = [];
  for (const att of parsed.attachments || []) {
    if (att.content && /^image\//i.test(att.contentType || '')) {
      imagePaths.push(saveBuffer(att.content, { mime: att.contentType, name: att.filename }));
    }
  }
  if (!imagePaths.length) {
    console.log('[email] mensagem sem imagem, ignorada:', parsed.subject);
    return;
  }

  const bodyText = (parsed.text || '').trim();
  const fromName = parsed.from?.value?.[0]?.name || fromAddr;

  ingestAd({
    text: bodyText,
    subject: parsed.subject || '',
    imagePaths,
    source: 'email',
    sourceMeta: { from: fromAddr, name: fromName, messageId: parsed.messageId },
    contact: fromAddr || null,
  });
}

async function connectAndWatch() {
  const { ImapFlow, simpleParser } = await loadDeps();

  client = new ImapFlow({
    host: config.email.host,
    port: config.email.port,
    secure: config.email.tls,
    auth: { user: config.email.user, pass: config.email.password },
    logger: false,
  });

  client.on('error', (err) => console.error('[email] erro de conexao:', err.message));

  await client.connect();
  await client.mailboxOpen('INBOX');
  console.log(`[email] conectado em ${config.email.user}, aguardando mensagens.`);

  async function checkUnseen() {
    const lock = await client.getMailboxLock('INBOX');
    try {
      const uids = await client.search({ seen: false }, { uid: true });
      for (const uid of uids || []) {
        try {
          const { content } = await client.download(uid, undefined, { uid: true });
          await processMessage(simpleParser, content);
          await client.messageFlagsAdd(uid, ['\\Seen'], { uid: true }); // marca como lida
        } catch (err) {
          console.error('[email] falha ao processar uid', uid, err.message);
        }
      }
    } finally {
      lock.release();
    }
  }

  await checkUnseen(); // processa o que ja estiver la

  // Reage a novas mensagens em tempo real.
  client.on('exists', () => checkUnseen().catch((e) => console.error('[email]', e.message)));

  // Fallback: verifica periodicamente (caso o IDLE caia).
  const interval = setInterval(() => {
    if (stopping) return clearInterval(interval);
    checkUnseen().catch((e) => console.error('[email] poll:', e.message));
  }, config.email.pollSeconds * 1000);
}

export async function startEmail() {
  if (!config.email.enabled) return;
  stopping = false;
  try {
    await connectAndWatch();
  } catch (err) {
    console.error('[email] nao foi possivel iniciar a ingestao por e-mail:', err.message);
    // Tenta reconectar em 30s.
    if (!stopping) setTimeout(() => startEmail(), 30000);
  }
}

export async function stopEmail() {
  stopping = true;
  try {
    if (client) await client.logout();
  } catch {}
  client = null;
}
