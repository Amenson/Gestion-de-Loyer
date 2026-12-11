import { createClient } from 'npm:@supabase/supabase-js@2';

type JsonRecord = Record<string, unknown>;
type ProviderName = 'fedapay' | 'cinetpay';

const respond = (status: number, body: JsonRecord) => new Response(
  JSON.stringify(body),
  { status, headers: { 'Content-Type': 'application/json' } },
);

const unwrap = (value: JsonRecord): JsonRecord => {
  const nested = value.data;
  return nested && typeof nested === 'object' && !Array.isArray(nested)
    ? nested as JsonRecord
    : value;
};

const verifyTransaction = async (
  provider: ProviderName,
  transactionId: string,
  amount: number,
): Promise<'paid' | 'pending' | 'failed'> => {
  if (provider === 'fedapay') {
    const apiKey = Deno.env.get('FEDAPAY_API_KEY');
    if (!apiKey) throw new Error('FedaPay key is missing.');
    const baseUrl = Deno.env.get('FEDAPAY_ENV') === 'live'
      ? 'https://api.fedapay.com/v1'
      : 'https://sandbox-api.fedapay.com/v1';
    const response = await fetch(`${baseUrl}/transactions/${encodeURIComponent(transactionId)}`, {
      headers: { Authorization: `Bearer ${apiKey}` },
    });
    const transaction = unwrap(await response.json() as JsonRecord);
    if (!response.ok || Number(transaction.amount) !== amount) {
      throw new Error('FedaPay transaction verification failed.');
    }
    const status = String(transaction.status || '').toLowerCase();
    if (['approved', 'successful', 'completed'].includes(status)) return 'paid';
    if (['declined', 'canceled', 'cancelled', 'refunded'].includes(status)) return 'failed';
    return 'pending';
  }

  const apiKey = Deno.env.get('CINETPAY_API_KEY');
  const siteId = Deno.env.get('CINETPAY_SITE_ID');
  if (!apiKey || !siteId) throw new Error('CinetPay credentials are missing.');
  const response = await fetch('https://api-checkout.cinetpay.com/v2/payment/check', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ apikey: apiKey, site_id: siteId, transaction_id: transactionId }),
  });
  const transaction = unwrap(await response.json() as JsonRecord);
  if (!response.ok) throw new Error('CinetPay transaction verification failed.');
  const status = String(transaction.status || '').toUpperCase();
  if (['PAID', 'ACCEPTED'].includes(status)) {
    if (Number(transaction.amount) !== amount) throw new Error('CinetPay amount does not match.');
    return 'paid';
  }
  if (['REFUSED', 'CANCELLED', 'CANCELED', 'EXPIRED'].includes(status)) return 'failed';
  return 'pending';
};

Deno.serve(async (request) => {
  if (request.method !== 'POST') return respond(405, { error: 'Method not allowed.' });
  const providerValue = new URL(request.url).searchParams.get('provider');
  if (providerValue !== 'fedapay' && providerValue !== 'cinetpay') {
    return respond(400, { error: 'Unknown payment provider.' });
  }
  const provider: ProviderName = providerValue;
  const supabaseUrl = Deno.env.get('SUPABASE_URL');
  const serviceRoleKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY');
  if (!supabaseUrl || !serviceRoleKey) return respond(500, { error: 'Server configuration is incomplete.' });

  let body: JsonRecord;
  try {
    body = await request.json() as JsonRecord;
  } catch {
    return respond(400, { error: 'Invalid webhook payload.' });
  }
  const nestedData = body.data && typeof body.data === 'object' ? body.data as JsonRecord : {};
  const nestedObject = nestedData.object && typeof nestedData.object === 'object'
    ? nestedData.object as JsonRecord
    : {};
  const transactionIdValue = provider === 'cinetpay'
    ? body.cpm_trans_id || body.transaction_id || nestedData.cpm_trans_id
    : nestedObject.id || nestedData.id || body.id || body.transaction_id;
  const transactionId = typeof transactionIdValue === 'string' || typeof transactionIdValue === 'number'
    ? String(transactionIdValue)
    : '';
  if (!transactionId) return respond(400, { error: 'Transaction ID is missing.' });

  const serviceClient = createClient(supabaseUrl, serviceRoleKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
  const { data: payment, error: paymentError } = await serviceClient
    .from('payments')
    .select('id, tenant_id, amount, status, mode, transaction_id')
    .eq('transaction_id', transactionId)
    .maybeSingle();
  if (paymentError) return respond(500, { error: 'Could not load payment.' });

  if (payment) {
    const expectedMode = provider === 'fedapay' ? 'feda_pay' : 'cinet_pay';
    if (payment.mode !== expectedMode) return respond(404, { error: 'Transaction not found.' });
    if (payment.status === 'paid') return respond(200, { received: true, status: 'paid' });
    const status = await verifyTransaction(provider, transactionId, Number(payment.amount));
    if (status === 'pending') return respond(200, { received: true, status });
    if (status === 'failed') {
      const { error } = await serviceClient.from('payments')
        .update({ status: 'failed' })
        .eq('id', payment.id)
        .eq('status', 'pending');
      if (error) return respond(500, { error: 'Could not update payment status.' });
      return respond(200, { received: true, status });
    }
    const { data: applied, error: applyError } = await serviceClient.rpc('apply_confirmed_rent_payment', {
      p_payment_id: payment.id,
    });
    if (applyError) return respond(500, { error: 'Could not apply verified payment.' });
    if (!(applied as JsonRecord)?.already_paid) {
      const { error } = await serviceClient.from('user_activity').insert({
        actor_id: payment.tenant_id,
        action: 'payment.confirmed',
        entity_type: 'payments',
        entity_id: payment.id,
      });
      if (error) return respond(500, { error: 'Payment applied; activity log write failed.' });
    }
    return respond(200, { received: true, status: 'paid' });
  }

  const { data: invoice, error: invoiceError } = await serviceClient
    .from('subscription_invoices')
    .select('id, owner_id, amount, status, provider')
    .eq('provider_transaction_id', transactionId)
    .maybeSingle();
  if (invoiceError) return respond(500, { error: 'Could not load subscription invoice.' });
  if (!invoice || invoice.provider !== provider) return respond(404, { error: 'Transaction not found.' });
  if (invoice.status === 'paid') return respond(200, { received: true, status: 'paid' });

  const status = await verifyTransaction(provider, transactionId, Number(invoice.amount));
  if (status === 'pending') return respond(200, { received: true, status });
  if (status === 'failed') {
    const { error } = await serviceClient.from('subscription_invoices')
      .update({ status: 'failed' })
      .eq('id', invoice.id)
      .eq('status', 'pending');
    if (error) return respond(500, { error: 'Could not update subscription invoice status.' });
    return respond(200, { received: true, status });
  }
  const { data: applied, error: applyError } = await serviceClient.rpc('apply_confirmed_subscription_invoice', {
    p_invoice_id: invoice.id,
  });
  if (applyError) return respond(500, { error: 'Could not activate verified subscription.' });
  if (!(applied as JsonRecord)?.already_paid) {
    const { error } = await serviceClient.from('user_activity').insert({
      actor_id: invoice.owner_id,
      action: 'subscription.activated',
      entity_type: 'subscription_invoices',
      entity_id: invoice.id,
    });
    if (error) return respond(500, { error: 'Subscription activated; activity log write failed.' });
  }
  return respond(200, { received: true, status: 'paid' });
});
