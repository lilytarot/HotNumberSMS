# HotNumber — revenda de ativações SMS

Aplicação Next.js para Vercel, com cadastro/login de clientes, catálogo de ofertas da loja, compra de ativações, consulta de OTP, cancelamento e carteira pré-paga. A integração de pagamento Pix ficou para a próxima etapa, conforme combinado. O saldo pode ser ajustado manualmente por um administrador no Supabase enquanto o gateway não está integrado.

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

A vitrine mostra apenas WhatsApp e Telegram. Os preços SmsFull são retornados em reais; a margem configurada no perfil do cliente é aplicada no servidor.

## Deploy na Vercel

1. Importe este repositório na Vercel.
2. Cadastre `SMSFULL_API_KEY`, `DATABASE_URL`, `DIRECT_URL`, `JWT_SECRET`, `NEXT_PUBLIC_DEMO_MODE=false`, `NEXT_PUBLIC_SITE_URL`, `SMTP_HOST=smtp.gmail.com`, `SMTP_PORT=465`, `SMTP_USER=hotnumbersms@gmail.com`, `SMTP_FROM_EMAIL=hotnumbersms@gmail.com`, `SMTP_FROM_NAME=HotNumber` e `SMTP_APP_PASSWORD` em **Project Settings → Environment Variables**.
3. Faça deploy, crie a primeira conta e promova-a a administradora usando a instrução SQL anterior.

O cadastro exige confirmação do e-mail do cliente por um link de uso único válido por 24 horas. A recuperação de senha envia ao mesmo e-mail cadastrado um link de uso único válido por 30 minutos. Ambos são enviados por `hotnumbersms@gmail.com` via SMTP Gmail. A área Admin credita saldo e grava o histórico por uma rota protegida pela sessão JWT e pelo perfil administrador. O sistema usa transações Prisma para debitar o saldo e gravar a ativação em uma única operação atômica. Cancelamentos elegíveis devolvem o valor debitado. O token e os identificadores da integração ficam no servidor; o cliente recebe apenas catálogo e valores da loja.

## Estado do Pix

A carteira já existe e o histórico registra ajustes e compras, mas não cria cobranças Pix nesta versão. A integração SigiloPay será adicionada depois que a documentação da API for fornecida. Não configure credenciais de gateway no navegador.
