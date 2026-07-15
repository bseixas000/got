# 08 — Telegram: anúncio só sobe quando estiver completo

Status: **implementado** (esta spec documenta o que já está no código).

## Objetivo
O bot do Telegram **não cria mais o anúncio com qualquer foto**. O post só sobe quando o
operador tiver enviado **tudo**: foto(s), título, preço e descrição. Até lá, o bot acumula o
que chegar num **rascunho por chat** e responde com um checklist do que falta.

## Como o operador usa
- Pode mandar **tudo de uma vez** (foto com legenda completa) — cria na hora, como antes.
- Ou **aos poucos**: manda as fotos, depois o texto (ou o contrário). O bot junta.
- Formato do texto: primeira linha = **título**; em qualquer linha, o **preço**
  (`R$ 1.200,00`, `950 reais`, `preço: 350`…); o resto vira a **descrição**.
- Após cada mensagem o bot responde o checklist: `✅ Fotos: 2 / ✅ Título / ❌ Preço / ❌ Descrição`.
- Quando completa, o anúncio é criado (backlog de revisão, ou publicado no modo `auto`)
  e o rascunho é limpo.
- Comandos: `/status` (mostra o rascunho), `/cancelar` (descarta), `/ajuda`.

## Regras de completude (`checkDraft`)
- **Fotos**: ≥ 1 (foto normal, álbum ou imagem como arquivo).
- **Título**: primeira linha do texto, ≥ 3 caracteres.
- **Preço**: reconhecido pelo parser (`R$ …`, `… reais`, `preço/valor: …`).
- **Descrição**: texto além do título, ≥ 5 caracteres.

## Arquitetura
- Lógica única em `server/ingest/telegram-flow.js` (`handleTelegramMessage`), usada tanto
  pelo **webhook** (`routes/telegram-webhook.js`, Vercel) quanto pelo **long-polling**
  (`ingest/telegram.js`, local). Dependências `reply`/`download` são injetáveis para teste.
- O rascunho persiste no banco (serverless não tem memória entre chamadas):
  - JSON local: `data/db.json` → `tgDrafts`
  - Supabase: tabela **`telegram_drafts`** (chat_id pk, text, images jsonb, updated_at),
    RLS ligado sem policies (somente service_role).
- Benefício extra: acabou a corrida de álbuns no serverless — as fotos do álbum apenas
  acumulam no rascunho; o anúncio (único) só nasce quando o texto completo chega.

## Migração
Banco existente: rode **`migrations/08-telegram-drafts.sql`** no SQL Editor do Supabase.
Banco novo: o `schema.sql` já inclui a tabela.

## Checklist de teste
- [ ] Foto sem legenda → NÃO cria anúncio; bot responde o que falta.
- [ ] Texto sem preço → NÃO cria; bot pede o preço.
- [ ] Foto + legenda completa em uma mensagem → cria na hora, com código NNB.
- [ ] Álbum de 3 fotos + texto completo depois → UM anúncio com as 3 fotos.
- [ ] `/status` mostra o rascunho; `/cancelar` descarta; `/ajuda` explica o formato.
- [ ] Rascunho sobrevive entre mensagens (e entre cold starts no Vercel).
