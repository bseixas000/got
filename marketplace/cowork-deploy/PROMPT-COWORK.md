# Mensagem para colar no Claude Cowork

Copie o texto abaixo (do bloco) e cole como a **primeira mensagem** no Claude Cowork, com este
repositório aberto. Ele contém a tarefa e aponta para o pacote de instruções.

---

```text
Tarefa: fazer o deploy da plataforma de anúncios que está na pasta `marketplace/`
usando Vercel (hospedagem + funções serverless) e Supabase (Postgres + Storage).

Siga, na ordem, os documentos em `marketplace/cowork-deploy/`:
  1. README.md              (visão geral e arquitetura alvo)
  2. 01-supabase.md         (criar projeto, rodar schema.sql, criar bucket)
  3. 02-adaptacao-codigo.md (aplicar as mudanças de código já prontas)
  4. 03-vercel.md           (deploy, variáveis, webhook do Telegram, cron)
  5. 04-checklist.md        (testes finais)

Regras:
- Não exponha a chave service_role do Supabase no frontend; use-a só nas funções serverless.
- Preserve o funcionamento local (npm start): crie arquivos novos e selecione a
  implementação por variável de ambiente, sem apagar o db.js em JSON.
- Pause e me peça a ação sempre que precisar de algo meu: criar conta Supabase/Vercel,
  colar uma chave, escolher o nome do projeto, ou aprovar um custo (ex.: plano Pro do Vercel
  para o cron de minuto).
- Ao final, me entregue: a URL pública do catálogo, a URL do painel /admin, e um resumo do
  que foi configurado. Faça commit das mudanças de código numa branch e me diga qual.

Comece lendo `marketplace/cowork-deploy/README.md` e me diga o plano antes de executar.
```

---

## Dica

Se você já tiver contas no Vercel e no Supabase conectadas ao Cowork (via conectores/CLI),
diga isso na mensagem — assim o agente pula a parte de criação manual e vai direto ao deploy.
