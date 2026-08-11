# 05 — Botão Reservar com Pix

Status: **implementado** (esta spec documenta o que já está no código).

## Objetivo
No detalhe do anúncio, um botão **Reservar** cria uma reserva de **8 horas** (liberação
automática), gera um **Pix estático** e envia o **QR + copia-e-cola** por e-mail ao comprador.
A venda é confirmada manualmente no painel.

## Regras
- Formulário: **nome** e **e-mail** obrigatórios; **CPF opcional** (apenas validação dos
  dígitos verificadores). O **CPF completo nunca é armazenado, logado nem retornado** — só a
  versão mascarada `123.***.***-09`.
- **Uma reserva ativa por anúncio** (índice único parcial no Postgres; verificação no JSON).
- Reserva expira em `RESERVE_HOURS` (padrão 8h): ao expirar, o item volta a ficar disponível.
  A expiração é avaliada na leitura e também há um cron de limpeza.
- Anúncio **vendido** (`sold_at`) sai do catálogo público.

## Dados / migração
- Tabela `reservations` (id, ad_id, buyer_name, buyer_email, cpf_masked, status
  [active|released|confirmed|expired], pix_txid, amount, created_at, expires_at).
- Postgres: rode **`migrations/05-reservas.sql`** (tabela + índice único parcial + RLS).
  Banco novo já vem pelo `schema.sql`.

## Pix estático (BR Code)
Gerado em `server/lib/pix.js` (EMV MPM + CRC16), parametrizado por ambiente:
`PIX_KEY`, `PIX_MERCHANT_NAME` (≤25), `PIX_MERCHANT_CITY` (≤15), `PIX_DESCRIPTION` (opcional).
O valor do Pix é o preço do anúncio (omitido se o preço for “a combinar”). O `txid` usa o
código do anúncio (ex.: `NNB000001`).

## E-mail
`server/lib/mailer.js` (nodemailer + qrcode) envia HTML com o QR inline e o copia-e-cola.
SMTP: `SMTP_HOST` (padrão smtp.gmail.com), `SMTP_PORT` (465), `MAIL_FROM`,
`SMTP_USER`/`SMTP_PASSWORD` (caem para as credenciais do IMAP se vazias). Se o SMTP não
estiver configurado, a reserva **não falha** — o comprador ainda vê o Pix na tela.

## Endpoints
- `POST /api/ads/:id/reserve` — body `{ name, email, cpf? }`; retorna
  `{ reservationId, ref, pixCode, pixQr(dataURL), amount, priceFormatted, expiresAt, emailed }`.
  Erros: 400 (validação), 409 (já reservado/vendido), 503 (Pix não configurado).
- `GET /api/admin/ads/:id/reservations` — reservas do anúncio (CPF mascarado).
- `POST /api/admin/ads/:id/sell` — confirma a venda (`sold_at=now`, reserva ativa → `confirmed`).
- `POST /api/admin/ads/:id/unsell` — desfaz a venda.
- `POST /api/admin/reservations/:id/release` — libera uma reserva.
- `GET /api/cron/release-reservations` — libera as expiradas (Vercel Cron horário).

## Variáveis de ambiente
`RESERVE_HOURS=8`, `PIX_KEY`, `PIX_MERCHANT_NAME`, `PIX_MERCHANT_CITY`, `PIX_DESCRIPTION`,
`SMTP_HOST`, `SMTP_PORT`, `MAIL_FROM`, `SMTP_USER`, `SMTP_PASSWORD`. Ver `.env.vercel.example`.

## Nota de segurança (nodemailer)
O `npm audit` aponta advisories de header/command injection no nodemailer (sem versão
corrigida publicada até o momento — faixa `<=9.0.0`). Os vetores citados dependem de campos
que **este app não usa** (`envelope.size`, `name` de transporte, headers `List-*`,
`jsonTransport`). A única entrada do comprador (o e-mail destinatário) é **validada contra
CRLF** na rota, e o mailer ainda remove quebras de linha do destinatário e do assunto. Quando
sair uma versão corrigida, basta `npm i nodemailer@latest`.

## Checklist
- [ ] Reservar sem nome/e-mail → erro; CPF inválido → erro; CPF válido → aceito e mascarado.
- [ ] Reserva válida mostra QR + copia-e-cola; e-mail chega (se SMTP configurado).
- [ ] Segunda reserva no mesmo anúncio → 409.
- [ ] O copia-e-cola é reconhecido pelo app do banco (pagamento de teste).
- [ ] Confirmar venda no painel → anúncio some do catálogo; reserva vira `confirmed`.
- [ ] Após `RESERVE_HOURS`, o item volta a ficar disponível.
- [ ] CPF completo não aparece em resposta de API, log nem no bundle do front.
