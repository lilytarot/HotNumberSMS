# HotNumber — revenda de ativações SMS

Aplicação Next.js para Vercel, com cadastro/login de clientes, catálogo de ofertas da loja, compra de ativações, consulta de OTP, cancelamento e carteira pré-paga. A carteira aceita recargas exclusivamente por Pix via SyncPay.

## Serviços necessários

- Vercel para hospedar o Next.js.
- Banco PostgreSQL do Supabase, acessado pelo Prisma.
- JWT próprio para as sessões de login, com senha armazenada em hash bcrypt.
- Conta SmsFull com chave de API (configuração privada no servidor).

## Preparar o Supabase

1. Configure `DATABASE_URL` (pooler para a aplicação) e `DIRECT_URL` (conexão direta para operações de schema) no `.env.local`.
2. Execute `npx prisma generate` e `npx prisma db push` para criar/atualizar as tabelas. O arquivo [`supabase/schema.sql`](supabase/schema.sql) continua disponível como referência para instalações anteriores.
3. Cadastre a primeira conta pela tela do site. Depois, para promovê-la a administradora, execute no SQL Editor:

```sql
update public.profiles set is_admin = true where email = 'SEU_EMAIL';
```

4. Depois de promovida, a conta verá a área **Admin** para localizar clientes e creditar saldo após confirmar o pagamento. Para ajustes administrativos diretos pelo SQL Editor, use uma query controlada:

```sql
update public.profiles set balance_cents = balance_cents + 2500 where email = 'EMAIL_DO_CLIENTE';
insert into public.wallet_transactions(user_id, amount_cents, kind, description)
select id, 2500, 'adjustment', 'Crédito manual via Pix' from public.profiles where email = 'EMAIL_DO_CLIENTE';
```

Os valores monetários no banco são centavos de BRL. Ajuste o valor e o e-mail antes de executar. As consultas ao banco são feitas no servidor depois da validação do JWT da aplicação.

## Configurar localmente

```bash
cp .env.example .env.local
npm install
npm run dev
```

Preencha as variáveis do `.env.local`:

- `SMSFULL_API_KEY`: chave privada da API SmsFull, usada somente no servidor. Crie a chave com os escopos `services:read`, `activations:buy`, `activations:read` e `activations:manage`.
- `JWT_SECRET`: segredo de assinatura das sessões; use pelo menos 32 caracteres aleatórios. O `.env.local` desta cópia já tem um segredo gerado.
- `NEXT_PUBLIC_DEMO_MODE=false`: ativa login, cadastro e painel conectados ao banco.
- `NEXT_PUBLIC_SITE_URL`: origem da aplicação, usada para montar links de recuperação.
- `SMTP_USER`/`SMTP_FROM_EMAIL`: remetente Gmail `hotnumbersms@gmail.com`; `SMTP_APP_PASSWORD`: senha de app Google, não a senha normal da conta.
- `SYNCPAY_CLIENT_ID` e `SYNCPAY_CLIENT_SECRET`: credenciais privadas da API SyncPay; ficam somente no servidor.
- `SYNCPAY_WEBHOOK_URL`: rota pública de confirmação. O exemplo já aponta para `https://www.hotnumbersms.shop/api/payments/syncpay/webhook`.
- `SYNCPAY_WEBHOOK_SECRET`: segredo de assinatura retornado uma única vez quando o webhook é criado.

A vitrine mostra apenas WhatsApp e Telegram. Os preços SmsFull e disponibilidade vêm do catálogo do fornecedor; a margem da HotNumber é de 35%, aplicada no servidor tanto no catálogo quanto no valor debitado na compra.

## Deploy na Vercel

1. Importe este repositório na Vercel.
2. Cadastre `SMSFULL_API_KEY`, `DATABASE_URL`, `DIRECT_URL`, `JWT_SECRET`, `NEXT_PUBLIC_DEMO_MODE=false`, `NEXT_PUBLIC_SITE_URL`, `SMTP_HOST=smtp.gmail.com`, `SMTP_PORT=465`, `SMTP_USER=hotnumbersms@gmail.com`, `SMTP_FROM_EMAIL=hotnumbersms@gmail.com`, `SMTP_FROM_NAME=HotNumber` e `SMTP_APP_PASSWORD` em **Project Settings → Environment Variables**.
3. Faça deploy, crie a primeira conta e promova-a a administradora usando a instrução SQL anterior.

O cadastro exige confirmação do e-mail do cliente por um link de uso único válido por 24 horas. A recuperação de senha envia ao mesmo e-mail cadastrado um link de uso único válido por 30 minutos. Ambos são enviados por `hotnumbersms@gmail.com` via SMTP Gmail. A área Admin credita saldo e grava o histórico por uma rota protegida pela sessão JWT e pelo perfil administrador. O sistema usa transações Prisma para debitar o saldo e gravar a ativação em uma única operação atômica. Cancelamentos elegíveis devolvem o valor debitado. O token e os identificadores da integração ficam no servidor; o cliente recebe apenas catálogo e valores da loja.

## SyncPay Pix e webhook

O sistema cria cobranças Pix a partir de R$ 1,00, mostra o QR Code e o código copia e cola, e credita a carteira somente depois de uma confirmação `transaction.updated` assinada, com valor correspondente e status `completed`. O webhook deduplica eventos pelo `event_id`. O botão de verificação manual é apenas contingência e respeita o limite de cinco consultas da SyncPay. CPF e telefone são enviados para a SyncPay na criação da cobrança e não são persistidos pela HotNumber.

Para cadastrar o webhook automaticamente:

1. Publique a aplicação na Vercel para que a rota pública esteja acessível.
2. Preencha no `.env.local` `SYNCPAY_CLIENT_ID` e `SYNCPAY_CLIENT_SECRET`. Confirme `SYNCPAY_WEBHOOK_URL` com o domínio de produção.
3. Execute `npm run syncpay:webhook`. O script solicita um token temporário, cria o webhook com evento `transaction` para todos os produtos e salva o segredo de assinatura em `SYNCPAY_WEBHOOK_SECRET` no `.env.local`, sem exibi-lo.
4. Na Vercel, em **Settings → Environment Variables**, cadastre `SYNCPAY_CLIENT_ID`, `SYNCPAY_CLIENT_SECRET` e `SYNCPAY_WEBHOOK_SECRET` para **Production**. Para o último, copie o valor de `SYNCPAY_WEBHOOK_SECRET` do `.env.local`. Mantenha os três como variáveis privadas e faça um novo deploy.
5. Na SyncPay, confira em **Webhooks** o evento `transaction`, a URL `https://www.hotnumbersms.shop/api/payments/syncpay/webhook` e o teste de entrega. A resposta esperada é HTTP 200. Se o teste ocorreu antes do segredo estar configurado na Vercel, use **Enviar teste** depois do deploy.

O webhook oficial pode enviar eventos de Pix ou cartão; a loja só processa eventos `pix`. O campo `SYNCPAY_WEBHOOK_SECRET` é diferente do `SYNCPAY_CLIENT_SECRET`. Se o segredo do webhook for perdido, crie outro ou rotacione o segredo no painel da SyncPay e atualize a variável na Vercel.

## Aquecimento, Evolution API e Muse

O módulo Aquecimento tem planos de **3 dias por R$ 15**, **7 dias por R$ 25** e **30 dias por R$ 40**, cobrados pela SyncPay Pix já configurada. O período só começa quando o cliente cadastrar o número e confirmar o consentimento. A conta do cliente não se conecta por QR: QR é exclusivo para números remetentes controlados pelo administrador. Mensagens só podem ser encaminhadas para o número consentido e enquanto o plano estiver ativo. `SAIR`/`STOP` bloqueia o cadastro e grava opt-out.

### Preparar banco e projeto

1. Confirme `DATABASE_URL` (pooler) e `DIRECT_URL` (conexão direta) nas variáveis de ambiente do deploy.
2. Aplique a migration aditiva e cadastre os planos: `npm run db:migrate` e `npm run db:seed` (seed idempotente).
3. No Vercel, configure as variáveis abaixo como segredos server-side. Não use prefixo `NEXT_PUBLIC_` para chaves privadas.

```dotenv
EVOLUTION_API_URL=https://evolution.hotnumbersms.shop
EVOLUTION_API_KEY=CHAVE_COMPARTILHADA_FORTE
EVOLUTION_WEBHOOK_SECRET=SEGREDO_WEBHOOK_DIFERENTE
CRON_SECRET=OUTRO_SEGREDO_FORTE
NEXT_PUBLIC_SITE_URL=https://www.hotnumbersms.shop
```

No Vercel, faça deploy depois de cadastrar essas variáveis. Gere segredos com `openssl rand -hex 32` (um valor novo para cada segredo). A API SyncPay continua usando `SYNCPAY_CLIENT_ID`, `SYNCPAY_CLIENT_SECRET` e `SYNCPAY_WEBHOOK_SECRET` que já existiam.

### Notebook Ubuntu + Cloudflare Tunnel

A pasta `deploy/evolution` contém o Compose com Evolution API **v2.4.0**, PostgreSQL, Redis, armazenamento persistente e cloudflared. A versão 2.4 exige ativação de licença; antes de criar remetentes, abra o Manager da Evolution e conclua a ativação conforme a [publicação oficial da versão 2.4.0](https://github.com/evolution-foundation/evolution-api/releases/tag/2.4.0). Acompanhe a política de licença e atualizações antes de atualizar a imagem.

1. Instale Docker Engine e o plugin Compose no Ubuntu. Crie uma pasta de implantação e copie `deploy/evolution/docker-compose.yml` e `.env.example` para ela como `.env`.
2. Gere `EVOLUTION_API_KEY`, `EVOLUTION_WEBHOOK_SECRET`, `EVOLUTION_DB_PASSWORD` e `EVOLUTION_REDIS_PASSWORD` fortes e únicos. A chave e o segredo de webhook devem ser iguais aos valores correspondentes cadastrados no Vercel.
3. No painel Cloudflare, adicione `hotnumbersms.shop` ao plano gratuito. Antes de trocar nameservers, exporte e salve todos os DNS existentes. Recrie os apontamentos do domínio raiz e `www` para o Vercel e todos os MX, SPF, DKIM e DMARC de e-mail, mantendo os valores atuais. Não remova os registros do site nem de e-mail.
4. Na HostGator, substitua os nameservers pelos dois informados pela Cloudflare. Aguarde a propagação e valide `https://hotnumbersms.shop` e `https://www.hotnumbersms.shop` antes de criar o túnel. Se algo falhar, restaure na HostGator os nameservers anteriores que você salvou.
5. Cloudflare Zero Trust → Networks → Tunnels: crie um túnel, selecione Docker e copie o token para `CLOUDFLARE_TUNNEL_TOKEN` no `.env` do notebook. Adicione uma rota pública `evolution.hotnumbersms.shop` para o serviço `http://evolution-api:8080`. Não abra porta do roteador e não crie rota para o banco/Redis. O compose não publica a porta 8080 na rede externa.
6. Suba com `docker compose up -d`; acompanhe `docker compose ps` e `docker compose logs -f evolution-api cloudflared`. O token do túnel fica somente no notebook.
7. No Manager da Evolution, faça a ativação exigida pela versão e confirme que o endpoint responde pelo hostname. Cadastre os valores da URL e credenciais no Vercel; depois conecte remetentes em **Aquecimento** no painel de uma conta administradora.
8. No Ubuntu, desative suspensão e hibernação e configure a ação ao fechar a tampa como “não fazer nada” em `/etc/systemd/logind.conf` (`HandleLidSwitch=ignore`, `HandleLidSwitchExternalPower=ignore`, `LidSwitchIgnoreInhibited=yes`); então reinicie `systemd-logind`. Mantenha energia e internet estáveis. Docker e o serviço cloudflared são reiniciados pelo Compose após boot; habilite Docker no boot com `sudo systemctl enable --now docker` e adicione `cd /caminho/deploy && docker compose up -d` a uma unidade systemd própria.
9. Faça backup regular dos volumes `evolution_instances`, `evolution_postgres` e `evolution_redis` antes de atualizar. Para atualizar: backup, altere a tag após ler as notas da versão, `docker compose pull && docker compose up -d`, confira logs e teste conexão. Não remova volumes.

**Importante:** a Evolution e os remetentes ficam indisponíveis quando notebook, energia ou conexão caem. Mensagens confirmadas como fila ficam em estado `queued`, usam retry com backoff e só viram `sent` após a Evolution responder com sucesso. Configure um cron externo para chamar os endpoints descritos abaixo a cada minuto; o plano Hobby não deve ser tratado como um worker permanente.

### Fluxo operacional

1. Cliente abre `Aquecimento`, seleciona plano e paga o QR Pix. O webhook SyncPay ativa o plano de forma idempotente.
2. Cliente escolhe país/DDI, informa seu próprio número e marca a autorização. O período começa nesse cadastro.
3. Administrador cria um remetente, lê o QR no WhatsApp → **Aparelhos conectados** → **Conectar aparelho**, e confere status conectado.
4. Gere uma chave em **Aquecimento → Integração Muse → Gerar chave**. Copie uma única vez; o banco guarda somente SHA-256.
5. Muse consulta destinatários/planos/remetentes, envia com `idempotency_key`, verifica o estado da mensagem e busca respostas na inbox. Respostas e pedidos `SAIR` chegam via webhook.

### API Muse

Base URL `https://www.hotnumbersms.shop/api/v1`; enviar `Authorization: Bearer <chave>`. O limite atual é 120 chamadas/minuto por chave. Especificação em [`openapi/muse-v1.yaml`](openapi/muse-v1.yaml).

```bash
export MUSE_KEY='COLE_A_CHAVE_MOSTRADA_UMA_VEZ'
export BASE='https://www.hotnumbersms.shop/api/v1'
curl -H "Authorization: Bearer $MUSE_KEY" "$BASE/plans"
curl -H "Authorization: Bearer $MUSE_KEY" "$BASE/recipients?status=active"
curl -H "Authorization: Bearer $MUSE_KEY" "$BASE/senders?status=connected"
curl -X POST "$BASE/messages" -H "Authorization: Bearer $MUSE_KEY" -H 'Content-Type: application/json' \
  -d '{"recipient_id":"UUID","sender_id":"UUID","text":"Mensagem autorizada do serviço contratado","idempotency_key":"pedido-123-msg-1"}'
curl -H "Authorization: Bearer $MUSE_KEY" "$BASE/inbox?limit=50"
curl -X POST -H "Authorization: Bearer $MUSE_KEY" "$BASE/inbox/UUID/ack"
curl -X POST -H "Authorization: Bearer $MUSE_KEY" "$BASE/recipients/UUID/opt-out"
```

Configure um cron externo a cada minuto:

```bash
curl -H "Authorization: Bearer $CRON_SECRET" https://www.hotnumbersms.shop/api/cron/expire-subscriptions
curl -H "Authorization: Bearer $CRON_SECRET" https://www.hotnumbersms.shop/api/cron/process-messages
```

Não imprima `$CRON_SECRET` em logs do cron; defina-o como segredo no serviço de agendamento.

### Testes

```bash
npm run db:generate
npm test
npx tsc --noEmit
npm run build
```

Os testes automatizados cobrem normalização/validação de telefone, regras de plano e datas, idempotência da confirmação Pix e autenticação básica da API Muse.
