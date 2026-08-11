// Adaptador de WhatsApp via API oficial da Meta (Cloud API).
//
// ATENCAO: diferente do Telegram, o WhatsApp oficial exige:
//   - uma conta WhatsApp Business + numero verificado na Meta;
//   - um app na Meta for Developers com a permissao whatsapp_business_messaging;
//   - uma URL publica com HTTPS para o webhook (nao funciona so em localhost);
//   - custo por conversa cobrado pela Meta.
//
// Por isso ele fica DESLIGADO por padrao. Para ativar, preencha no .env:
//   WHATSAPP_ENABLED=true
//   WHATSAPP_VERIFY_TOKEN=<voce escolhe, usado na verificacao do webhook>
//   WHATSAPP_TOKEN=<token permanente do app>
//   WHATSAPP_PHONE_ID=<Phone Number ID>
// e configure o webhook da Meta apontando para  https://SEU_DOMINIO/webhook/whatsapp
//
// Este modulo expoe um Router Express montado em /webhook/whatsapp:
//   GET  -> verificacao do webhook (handshake da Meta)
//   POST -> recebe mensagens; imagens viram anuncios no backlog.
import { Router } from 'express';
import { config } from '../config.js';
import { saveBuffer } from '../lib/images.js';
import { ingestAd } from './create.js';

export const whatsappRouter = Router();

// Handshake de verificacao do webhook.
whatsappRouter.get('/', (req, res) => {
  const mode = req.query['hub.mode'];
  const token = req.query['hub.verify_token'];
  const challenge = req.query['hub.challenge'];
  if (mode === 'subscribe' && token === config.whatsapp.verifyToken) {
    return res.status(200).send(challenge);
  }
  res.sendStatus(403);
});

// Baixa uma midia do WhatsApp Cloud API (2 passos: pega URL, depois o binario).
async function downloadMedia(mediaId) {
  const metaRes = await fetch(`https://graph.facebook.com/v20.0/${mediaId}`, {
    headers: { Authorization: `Bearer ${config.whatsapp.token}` },
  });
  const meta = await metaRes.json();
  if (!meta.url) throw new Error('sem url de midia');
  const bin = await fetch(meta.url, { headers: { Authorization: `Bearer ${config.whatsapp.token}` } });
  const buf = Buffer.from(await bin.arrayBuffer());
  return saveBuffer(buf, { mime: meta.mime_type || 'image/jpeg' });
}

whatsappRouter.post('/', async (req, res) => {
  // IMPORTANTE (serverless): faca todo o trabalho assincrono ANTES de responder.
  // No Vercel a funcao e congelada assim que a resposta e enviada; se respondessemos
  // 200 antes do upload + insert, esse trabalho seria morto no meio. Respondemos 200 no
  // final (inclusive em caso de erro) para a Meta nao reenviar/derrubar o webhook.
  try {
    const entry = req.body?.entry?.[0];
    const change = entry?.changes?.[0]?.value;
    const messages = change?.messages || [];
    for (const msg of messages) {
      if (msg.type !== 'image') continue;
      const caption = msg.image?.caption || '';
      const path = await downloadMedia(msg.image.id);
      await ingestAd({
        text: caption,
        imagePaths: [path],
        source: 'whatsapp',
        sourceMeta: { from: msg.from, waMessageId: msg.id },
        contact: msg.from ? `${msg.from} (WhatsApp)` : null,
      });
    }
  } catch (err) {
    console.error('[whatsapp] webhook:', err.message);
  } finally {
    res.sendStatus(200);
  }
});

export function whatsappEnabled() {
  return config.whatsapp.enabled && config.whatsapp.token && config.whatsapp.phoneId;
}
