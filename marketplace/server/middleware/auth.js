// Autenticacao do painel admin via token assinado (HMAC) — sem estado no servidor.
// Isso e essencial em serverless (Vercel), onde cada requisicao pode rodar numa
// instancia diferente: um Set em memoria nao seria compartilhado.
//
// Fluxo: POST /api/admin/login com a senha -> recebe "<payload>.<assinatura>".
// O token carrega apenas a validade (exp) e e verificado a cada requisicao.
import crypto from 'node:crypto';
import { config } from '../config.js';

const TTL_MS = 1000 * 60 * 60 * 12; // 12 horas
const b64u = (buf) => Buffer.from(buf).toString('base64url');

function safeEqual(a, b) {
  const ba = Buffer.from(String(a));
  const bb = Buffer.from(String(b));
  return ba.length === bb.length && crypto.timingSafeEqual(ba, bb);
}

function sign(payloadB64) {
  return crypto.createHmac('sha256', config.authSecret).update(payloadB64).digest('base64url');
}

export function login(password) {
  if (!safeEqual(password || '', config.adminPassword)) return null;
  const payload = b64u(JSON.stringify({ exp: Date.now() + TTL_MS }));
  return `${payload}.${sign(payload)}`;
}

// Token sem estado: expira sozinho. Mantido para compatibilidade da rota /logout.
export function logout() {}

function valid(token) {
  if (!token || !token.includes('.')) return false;
  const [payload, sig] = token.split('.');
  if (!sig || !safeEqual(sig, sign(payload))) return false;
  try {
    const { exp } = JSON.parse(Buffer.from(payload, 'base64url').toString());
    return typeof exp === 'number' && Date.now() < exp;
  } catch {
    return false;
  }
}

export function requireAdmin(req, res, next) {
  const m = (req.headers.authorization || '').match(/^Bearer\s+(.+)$/i);
  if (m && valid(m[1])) return next();
  return res.status(401).json({ error: 'Nao autorizado. Faca login novamente.' });
}

// Verificacao avulsa (ex.: excluir visitas do operador das metricas).
export function isValidToken(token) {
  return valid(token);
}
