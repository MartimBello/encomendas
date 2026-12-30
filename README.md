# Encomendas

Aplicação interna, em português, para as lojas registarem encomendas personalizadas e a cozinha central as aceitar, rejeitar, imprimir e acompanhar em tempo real.

## Arranque local

Requisitos: Node.js 22+, npm, Docker Desktop com pelo menos 7 GB de memória disponível.

```bash
npm install
npm run supabase:start
npm run dev
```

O primeiro `supabase:start` descarrega as imagens Docker. O repositório inclui `.env.example`; neste workspace já existe um `.env.local` gitignored com as chaves da stack local. Para recriar as chaves noutro computador, consulte `npx supabase status -o env` e preencha uma cópia de `.env.example`.

### Testar noutro dispositivo com ngrok

Inicie o servidor local e o túnel para a mesma porta:

```bash
npm run dev
ngrok http 3000
```

Adicione apenas o hostname apresentado pelo ngrok, sem `https://`, ao `.env.local` e reinicie o Next.js:

```dotenv
NEXT_DEV_ALLOWED_HOSTS=exemplo.ngrok-free.app
NEXT_PUBLIC_SITE_URL=https://exemplo.ngrok-free.app
```

O hostname é autorizado tanto para os recursos de desenvolvimento como para Server Actions. Separe vários hostnames com vírgulas. O Supabase Docker continua deliberadamente acessível apenas no Mac; num telefone, Realtime mostrará erro porque `127.0.0.1` aponta para o próprio telefone. Para testar Realtime fora do Mac, utilize um projeto Supabase Cloud de desenvolvimento em vez de expor a stack Docker à Internet.

Contas locais criadas por `supabase/seed.sql`:

| Função | Email | Palavra-passe |
| --- | --- | --- |
| Administração | `admin@encomendas.local` | `Encomendas123!` |
| Loja | `loja@encomendas.local` | `Encomendas123!` |
| Cozinha | `cozinha@encomendas.local` | `Encomendas123!` |

Estas credenciais existem apenas no seed local e nunca devem ser utilizadas em produção. O Studio local abre em `http://127.0.0.1:54323` e a caixa de email local em `http://127.0.0.1:54324`.

## Fluxos implementados

- Contas nominativas por convite, com funções `admin`, `store` e `kitchen` e autorização dupla em Server Actions e RLS.
- Catálogo configurável, unidades/incrementos, campos obrigatórios, antecedência, horizonte, horários por loja e retenção de dados.
- Encomendas com loja de origem e loja de levantamento independentes, chave de idempotência, revisões imutáveis e auditoria.
- Aceitação/rejeição atómica pela cozinha; alterações aceites regressam a pendentes e exigem nova aceitação.
- Cancelamento imediato, email ao cliente e reconhecimento obrigatório da cozinha quando o pedido já estava aceite.
- Fila Realtime, alarme repetido a cada 10 segundos, estado de ligação e PWA/Web Push.
- Outbox transacional processada pela Edge Function `process-notifications`, com Resend, Web Push, idempotência e retry exponencial.
- Webhook WhatsApp autenticado, com arquivo idempotente de mensagens recebidas e histórico/estado de entrega de mensagens enviadas.
- Impressão protegida em A4 ou 80 mm e anonimização diária após o prazo configurado (24 meses por defeito).
- Etiquetas ZPL de 60 × 140 mm, com até três artigos por etiqueta, preenchimento contínuo entre encomendas e envio direto para uma impressora Brother através do PrintNode.
- Ementa semanal carregada do sistema central, com quantidades por loja em caixas P/M, Pirex ou unidades e estado diário completo apenas quando todos os pratos têm uma decisão.

## Comandos úteis

```bash
npm run lint
npm run typecheck
npm run test
npm run build
npm run supabase:reset
npm run supabase:test
npm run supabase:types
npm run test:e2e
npm run supabase:stop
```

Nos workspaces locais do Conductor, `test:e2e` cria e remove automaticamente uma stack Supabase isolada nas portas atribuídas ao workspace. Fora do Conductor, inicie primeiro a stack normal com `npm run supabase:start`.

`supabase:reset` apaga apenas a base de dados Docker local, reaplica todas as migrations e volta a carregar o seed.

## Produção: Vercel + Supabase Cloud

1. Crie os projetos Vercel e Supabase Cloud e configure os valores de `.env.example` em ambos os ambientes.
2. Ligue o projeto com `npx supabase link --project-ref ...`, reveja `npx supabase db push --dry-run` e aplique com `npx supabase db push`.
3. Faça deploy de `process-notifications` e configure `RESEND_API_KEY`, `RESEND_FROM="Encomendas <encomendas@encomendas.olguinhas.pt>"`, chaves VAPID e `NOTIFICATION_WORKER_SECRET` com `npx supabase secrets set`.
4. Configure o SMTP personalizado do Supabase Auth com as credenciais SMTP do domínio verificado no Resend, para convites e recuperação de palavra-passe.
5. Crie um Database Webhook em inserts de `notification_outbox` para a Edge Function e um Supabase Cron a cada minuto como retry. O webhook deve usar a chave de serviço; o cron deve enviar `x-worker-secret` a partir do Vault.
6. Defina `NEXT_PUBLIC_SITE_URL`, URLs autorizadas do Auth e as variáveis Supabase/VAPID/Resend no Vercel.
   Configure também `CENTRAL_API_BASE_URL` se a API da ementa não estiver em `https://central.olguinhas.pt`.
7. Crie o primeiro utilizador no Supabase Auth, atribua-lhe `role = admin` e `active = true` em `profiles`, e conclua a configuração pela área de Administração.
8. Instale a PWA nos tablets. Em iPad, a instalação no ecrã principal é obrigatória para Web Push. Abra a Cozinha e toque em “Ativar agora”.

Para testar push localmente use `npm run dev:https`; os browsers exigem HTTPS fora das exceções de localhost. Emails de encomenda ficam em modo `log` localmente; emails do Auth aparecem na caixa local.

### Etiquetas Brother via PrintNode

Configure estas variáveis apenas no servidor Next.js:

```dotenv
PRINTNODE_API_KEY=<chave da conta PrintNode>
PRINTNODE_PRINTER_ID=<identificador numérico da impressora Brother>
LABEL_PRINTER_DPI=300
```

Use `LABEL_PRINTER_DPI=203` apenas se esse for o modelo instalado. A impressora deve estar configurada para emulação ZPL II e para etiquetas com deteção de intervalo de 60 × 140 mm. Em **Administração > Catálogo** (ou no menu de uma campanha sazonal), atribua a cada artigo um código exclusivo de três algarismos.

Nas encomendas aceites, **Imprimir etiquetas** envia ZPL em modo RAW ao PrintNode. Também pode selecionar até 100 encomendas aceites na listagem e enviá-las num único trabalho. Cada etiqueta contém até três artigos; num trabalho com várias encomendas, os espaços livres são preenchidos pelos artigos da encomenda seguinte. Cada secção mantém a referência da sua própria encomenda. O EAN-13 é composto por `29 + 00XXX + XXXXX + dígito de controlo`: `XXX` é o código do artigo e `XXXXX` representa o peso total em gramas ou a quantidade com três casas decimais. Artigos vendidos em kg/g usam o peso em gramas, artigos com pesos individuais usam a soma desses pesos e artigos vendidos por unidade usam `01000` para uma unidade, `02000` para duas, e assim sucessivamente.

### Webhook WhatsApp

1. Gere um valor aleatório para `WHATSAPP_VERIFY_TOKEN` e copie o **App secret** da aplicação Meta para `WHATSAPP_APP_SECRET`. Configure ambos no ambiente do servidor Next.js (por exemplo, no Vercel); nunca use variáveis `NEXT_PUBLIC_` para estes segredos.
2. Faça deploy da aplicação e das migrations Supabase. O callback público é `https://<domínio>/api/webhooks/whatsapp`.
3. No [Meta App Dashboard](https://developers.facebook.com/apps), abra **WhatsApp > Configuration** (ou **Use cases > Customize > Configuration**), introduza o callback e o mesmo verify token, e conclua a verificação.
4. Subscreva o campo **messages**. Este único campo entrega tanto mensagens recebidas como os estados das mensagens enviadas (`sent`, `delivered`, `read`, `played` e `failed`).
5. Envie um payload de teste no Dashboard e confirme a receção nas tabelas `whatsapp_webhook_events`, `whatsapp_messages`, `whatsapp_message_statuses` e `whatsapp_message_deliveries`.

O endpoint valida `X-Hub-Signature-256` antes de guardar qualquer conteúdo e só responde `200` depois de persistir o evento. Reentregas da Meta são idempotentes e estados atrasados não fazem uma mensagem regredir. Os payloads podem conter dados pessoais; as tabelas têm RLS ativa e não são expostas às funções `anon` ou `authenticated`.

As campanhas de fidelização da aplicação info-nutricional saem do mesmo número e a Meta só chama um endereço por número. Defina `WHATSAPP_FORWARD_URL` como `https://<domínio do info-nutricional>/api/webhooks/whatsapp` para lhe reenviar cada webhook, com a assinatura original. Se a outra aplicação não responder, o endpoint devolve `502` e a Meta volta a tentar.

Para gerir modelos e enviar confirmações sazonais em **Administração > WhatsApp**, configure também `WHATSAPP_ACCESS_TOKEN`, `WHATSAPP_BUSINESS_ACCOUNT_ID`, `WHATSAPP_PHONE_NUMBER_ID`, `WHATSAPP_GRAPH_API_VERSION` (por defeito `v25.0`) e `WHATSAPP_DEFAULT_COUNTRY_CODE` (por defeito `351`). O token deve ser um token permanente de system user com as permissões `whatsapp_business_management` e `whatsapp_business_messaging`; não use o token temporário do painel em produção.

A página permite submeter modelos **Utility** à Meta, sincronizar o respetivo estado de aprovação, associar as variáveis do modelo aos campos das encomendas e enviar apenas modelos aprovados. Estes modelos permitem iniciar confirmações fora da janela de atendimento de 24 horas. Continua a ser necessário recolher o consentimento do cliente para receber mensagens WhatsApp.

## Estrutura

- `app/`: rotas App Router, Server Actions e experiências de loja, cozinha e administração.
- `components/`: componentes shadcn/ui e blocos reutilizáveis da aplicação.
- `lib/`: autenticação, clientes Supabase, tipos gerados, validação, datas e templates.
- `supabase/migrations/`: schema, RLS, RPCs, auditoria, outbox e jobs.
- `supabase/functions/`: worker de notificações Resend/Web Push.
- `supabase/tests/`: testes pgTAP de schema, permissões e fluxo transacional.
- `e2e/`: smoke tests Playwright em viewports iPad e Android tablet.
