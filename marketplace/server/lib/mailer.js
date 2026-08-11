// Envio de e-mail transacional (SMTP) para mandar o Pix ao comprador da reserva.
// nodemailer e qrcode sao carregados sob demanda para nao pesar quando nao usados.
import { config } from '../config.js';

let transporterPromise = null;

async function getTransporter() {
  if (!config.smtp.enabled) return null;
  if (!transporterPromise) {
    transporterPromise = import('nodemailer').then(({ default: nodemailer }) =>
      nodemailer.createTransport({
        host: config.smtp.host,
        port: config.smtp.port,
        secure: config.smtp.secure,
        auth: { user: config.smtp.user, pass: config.smtp.password },
      })
    );
  }
  return transporterPromise;
}

// Gera o PNG do QR code do payload Pix (Buffer).
export async function pixQrBuffer(pixCode) {
  const QRCode = (await import('qrcode')).default;
  return QRCode.toBuffer(pixCode, { width: 320, margin: 1, errorCorrectionLevel: 'M' });
}

// Gera o QR como data URL (para exibir na hora, sem depender do e-mail).
export async function pixQrDataUrl(pixCode) {
  const QRCode = (await import('qrcode')).default;
  return QRCode.toDataURL(pixCode, { width: 320, margin: 1, errorCorrectionLevel: 'M' });
}

const esc = (s = '') =>
  String(s).replace(/[&<>]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' }[c]));

// Remove quebras de linha/controle (defesa contra header injection no SMTP).
const oneLine = (s = '') => String(s).replace(/[\r\n\t]+/g, ' ').trim().slice(0, 200);

/**
 * Envia o e-mail de reserva com QR + copia-e-cola. Nao lanca: retorna false se falhar
 * ou se o SMTP nao estiver configurado (a reserva nao deve quebrar por causa do e-mail).
 */
export async function sendReservationEmail({ to, ad, pixCode, expiresAt }) {
  try {
    const transporter = await getTransporter();
    if (!transporter) {
      console.warn('[mailer] SMTP nao configurado; e-mail da reserva nao enviado.');
      return false;
    }
    const qr = await pixQrBuffer(pixCode);
    const price = ad.priceFormatted || '';
    const validade = new Date(expiresAt).toLocaleString('pt-BR');

    const html = `
      <div style="font-family:Arial,sans-serif;max-width:520px;margin:auto;color:#111">
        <h2 style="margin:0 0 4px">Reserva confirmada</h2>
        <p style="color:#555;margin:0 0 16px">Anúncio <b>${esc(ad.ref || '')}</b> — ${esc(ad.title || '')}</p>
        <p><b>Valor:</b> ${esc(price)}</p>
        <p>Pague com o Pix abaixo para garantir o item. A reserva vale até <b>${esc(validade)}</b>.</p>
        <div style="text-align:center;margin:18px 0">
          <img src="cid:pixqr" alt="QR Code Pix" style="width:260px;height:260px" />
        </div>
        <p style="margin:0 0 6px"><b>Pix copia e cola:</b></p>
        <pre style="white-space:pre-wrap;word-break:break-all;background:#f4f4f5;padding:12px;border-radius:8px;font-size:12px">${esc(pixCode)}</pre>
        <p style="color:#777;font-size:12px;margin-top:16px">Após o pagamento, o vendedor confirmará a venda. Se a reserva expirar, o item volta a ficar disponível.</p>
      </div>`;

    await transporter.sendMail({
      from: config.smtp.from,
      to: oneLine(to),
      subject: oneLine(`Reserva ${ad.ref || ''} — ${ad.title || 'anúncio'}`),
      html,
      attachments: [{ filename: 'pix-qrcode.png', content: qr, cid: 'pixqr' }],
    });
    return true;
  } catch (err) {
    console.error('[mailer] falha ao enviar e-mail da reserva:', err.message);
    return false;
  }
}
