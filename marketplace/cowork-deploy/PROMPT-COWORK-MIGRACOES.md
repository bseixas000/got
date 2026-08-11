# Mensagem para o Claude Cowork — sincronizar deploy + migrações pendentes

Cole o bloco abaixo no Claude Cowork. É uma tarefa curta de operação: nenhum código a
escrever — só sincronizar o repositório de deploy, rodar 5 migrações no Supabase e testar.

---

```text
Tarefa curta de operação (sem escrever código):

1. SINCRONIZAR O DEPLOY
   O código novo está na branch claude/marketplace-admin-automation-w2vaxc do repo
   bseixas000/got. O projeto Vercel "got" publica a partir do fork
   bseixas84-bit/got-marketplace, mesma branch. Sincronize o fork com o upstream
   (botão "Sync fork" no GitHub, ou git fetch/push) para disparar o deploy.
   Alternativa aceitável: apontar o projeto Vercel direto para bseixas000/got.

2. RODAR AS MIGRAÇÕES NO SUPABASE (SQL Editor, nesta ordem, cada uma 1x):
   - marketplace/cowork-deploy/migrations/08-telegram-drafts.sql
     (rascunhos do bot: o anúncio só sobe completo)
   - marketplace/cowork-deploy/migrations/09-analytics.sql
     (coluna views + função increment_ad_views + tabela analytics_events)
   - marketplace/cowork-deploy/migrations/10-ad-view-events.sql
     (coluna ad_id nos eventos, para a série por anúncio)
   - marketplace/cowork-deploy/migrations/11-empresas.sql
     (tabela companies + ads.company_code; cria a empresa padrão 001)
   - marketplace/cowork-deploy/migrations/12-financeiro.sql
     (razão de vendas, conciliações e fechamentos mensais)
   Se alguma já tiver sido rodada, os "if not exists" tornam seguro rodar de novo.

3. TESTE RÁPIDO (produção, após o deploy):
   - Enviar UMA foto sem legenda ao bot do Telegram → NÃO cria anúncio; o bot
     responde o checklist do que falta. Completar com título+preço+descrição → cria.
   - Abrir um anúncio no catálogo 2x → contador 👁 sobe no card.
   - /admin → aba 📊 Analytics → tiles e gráfico carregam; baixar os 2 CSVs.
   - Logado no /admin, abrir o catálogo → a visita NÃO deve contar.
   - /admin → 🏢 Empresas → criar a 002; vincular um anúncio no detalhe; a lista
     mostra 002·NNB-…; conferir que o catálogo público NÃO exibe o código de empresa.

Se um passo falhar, me traga a mensagem de erro exata em vez de tentar corrigir código.
Ao final, me confirme: deploy publicado (URL), 5 migrações ok, testes ok.
```
