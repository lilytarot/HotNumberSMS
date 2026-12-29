import { readFile, writeFile } from 'node:fs/promises';

const base = 'https://api.syncpayments.com.br';
const clientId = process.env.SYNCPAY_CLIENT_ID?.trim();
const clientSecret = process.env.SYNCPAY_CLIENT_SECRET?.trim();
const webhookUrl = process.env.SYNCPAY_WEBHOOK_URL?.trim();

if (!clientId || !clientSecret || !webhookUrl) {
  console.error('Preencha SYNCPAY_CLIENT_ID, SYNCPAY_CLIENT_SECRET e SYNCPAY_WEBHOOK_URL no .env.local.');
  process.exit(1);
}
if (!webhookUrl.startsWith('https://')) {
  console.error('SYNCPAY_WEBHOOK_URL precisa ser um endereço HTTPS público.');
  process.exit(1);
}

async function post(path, body, token) {
  const response = await fetch(`${base}${path}`, {
    method: 'POST',
    headers: {
      Accept: 'application/json',
      'Content-Type': 'application/json',
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
    },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(20_000),
  });
  const data = await response.json().catch(() => null);
  if (!response.ok) {
    const message = typeof data?.message === 'string' ? data.message : `HTTP ${response.status}`;
    throw new Error(`SyncPay respondeu ${response.status}: ${message}`);
  }
  return data;
}

try {
  const auth = await post('/api/partner/v1/auth-token', { client_id: clientId, client_secret: clientSecret });
  if (typeof auth.access_token !== 'string') throw new Error('A SyncPay não retornou access_token.');
  const created = await post('/api/partner/v1/webhooks', {
    title: 'HotNumber · confirmação Pix',
    url: webhookUrl,
    event: 'transaction',
    trigger_all_products: true,
  }, auth.access_token);
  if (typeof created.token !== 'string' || created.token.length < 16) throw new Error('Webhook criado, mas a SyncPay não retornou o segredo de assinatura. Confira o painel SyncPay.');

  const envPath = '.env.local';
  let envText = await readFile(envPath, 'utf8').catch(() => '');
  const secretLine = `SYNCPAY_WEBHOOK_SECRET=${created.token}`;
  if (/^SYNCPAY_WEBHOOK_SECRET=.*$/m.test(envText)) envText = envText.replace(/^SYNCPAY_WEBHOOK_SECRET=.*$/m, secretLine);
  else envText = `${envText.trimEnd()}\n${secretLine}\n`;
  await writeFile(envPath, envText, { mode: 0o600 });

  console.log('Webhook criado na SyncPay.');
  console.log(`URL: ${webhookUrl}`);
  console.log(`Evento: ${created.event || 'transaction'} (PIX e cartão; a loja processa apenas PIX)`);
  console.log(`Teste automático: ${created.test_delivery?.status || 'sem resultado'}${created.test_delivery?.http_code ? ` · HTTP ${created.test_delivery.http_code}` : ''}`);
  console.log('Segredo de assinatura salvo em SYNCPAY_WEBHOOK_SECRET no .env.local (não foi exibido).');
  console.log('Agora adicione o valor de SYNCPAY_WEBHOOK_SECRET nas variáveis da Vercel e faça um novo deploy.');
} catch (error) {
  console.error(error instanceof Error ? error.message : 'Falha ao criar o webhook.');
  process.exit(1);
}
