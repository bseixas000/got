// Autenticacao simples do painel admin baseada em token em memoria.
// O admin faz POST /api/admin/login com a senha; recebe um token que envia
// no header Authorization: Bearer <token>. Suficiente para uma ferramenta interna.
import crypto from 'node:crypto';
import { config } from '../config.js';

const tokens = new Set();

// Compara em tempo (aproximadamente) constante para evitar timing attacks triviais.
function safeEqual(a, b) {
  const ba = Buffer.from(String(a));
  const bb = Buffer.from(String(b));
  if (ba.length !== bb.length) return false;
  return crypto.timingSafeEqual(ba, bb);
}

export function login(password) {
  if (!safeEqual(password || '', config.adminPassword)) return null;
  const token = crypto.randomBytes(24).toString('hex');
  tokens.add(token);
  return token;
}

export function logout(token) {
  tokens.delete(token);
}

function extractToken(req) {
  const h = req.headers.authorization || '';
  const m = h.match(/^Bearer\s+(.+)$/i);
  return m ? m[1] : null;
}

// Middleware que protege as rotas /api/admin/*
export function requireAdmin(req, res, next) {
  const token = extractToken(req);
  if (token && tokens.has(token)) return next();
  return res.status(401).json({ error: 'Nao autorizado. Faca login novamente.' });
}
