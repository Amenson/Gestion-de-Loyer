import { createClient } from 'npm:@supabase/supabase-js@2';

type JsonRecord = Record<string, unknown>;
type ProviderName = 'fedapay' | 'cinetpay';

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};

const respond = (status: number, body: JsonRecord) => new Response(
  JSON.stringify(body),
  { status, headers: { ...corsHeaders, 'Content-Type': 'application/json' } },
);

const unwrap = (value: JsonRecord): JsonRecord => {
  const nested = value.data;
  return nested && typeof nested === 'object' && !Array.isArray(nested)
    ? nested as JsonRecord
    : value;
};

const isProviderName = (value: unknown): value is ProviderName =>
  value === 'fedapay' || value === 'cinetpay';

const createProviderCheckout = async ({
  provider,
  amount,
  customer,
  description,
  metadata,
}: {
  provider: ProviderName;
  amount: number;
  customer: { email: string; fullName: string; phone: string };
  description: string;
  metadata: JsonRecord;
}): Promise<{ transactionId: string; checkoutUrl: string }> => {
  const returnUrl = Deno.env.get('PAYMENT_RETURN_URL');

  if (provider === 'fedapay') {
    const apiKey = Deno.env.get('FEDAPAY_API_KEY');
    if (!apiKey) throw new Error('La clé FedaPay n’est pas configurée côté serveur.');
    const webhookUrl = Deno.env.get('FEDAPAY_WEBHOOK_URL') ||
      `${Deno.env.get('SUPABASE_URL')}/functions/v1/payment-webhook?provider=fedapay`;
    const baseUrl = Deno.env.get('FEDAPAY_ENV') === 'live'
      ? 'https://api.fedapay.com/v1'
      : 'https://sandbox-api.fedapay.com/v1';
    const createResponse = await fetch(`${baseUrl}/transactions`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${apiKey}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        description,
        amount,
        currency: { iso: 'XOF' },
        callback_url: webhookUrl,
        custom_metadata: metadata,
        customer: {
          email: customer.email,
          firstname: customer.fullName.split(/\s+/)[0] || 'Client',
          lastname: customer.fullName.split(/\s+/).slice(1).join(' ') || 'AHOE',
        },
      }),
    });
    const transaction = unwrap(await createResponse.json() as JsonRecord);
    if (!createResponse.ok || transaction.id === undefined) {
      throw new Error(typeof transaction.message === 'string'
        ? transaction.message
        : 'FedaPay n’a pas pu créer la transaction.');
    }

    const transactionId = String(transaction.id);
    const tokenResponse = await fetch(`${baseUrl}/transactions/${encodeURIComponent(transactionId)}/token`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${apiKey}` },
    });
    const token = unwrap(await tokenResponse.json() as JsonRecord);
    if (!tokenResponse.ok || typeof token.url !== 'string') {
      throw new Error(typeof token.message === 'string'
        ? token.message
        : 'FedaPay n’a pas fourni de lien de paiement.');
    }
    return { transactionId, checkoutUrl: token.url };
  }

  const apiKey = Deno.env.get('CINETPAY_API_KEY');
  const siteId = Deno.env.get('CINETPAY_SITE_ID');
  const notifyUrl = Deno.env.get('CINETPAY_NOTIFY_URL');
  if (!apiKey || !siteId || !notifyUrl) {
    throw new Error('CINETPAY_API_KEY, CINETPAY_SITE_ID et CINETPAY_NOTIFY_URL doivent être configurées côté serveur.');
  }
  if (!returnUrl || new URL(returnUrl).protocol !== 'https:') {
    throw new Error('PAYMENT_RETURN_URL doit être une URL publique HTTPS pour CinetPay.');
  }
  if (!/^\+[1-9]\d{7,14}$/.test(customer.phone)) {
    throw new Error('Un numéro de téléphone au format international est requis pour CinetPay.');
  }
  if (amount % 5 !== 0) throw new Error('CinetPay accepte les montants par multiples de 5 XOF.');

  const transactionId = `AHOE${Date.now()}${crypto.randomUUID().replaceAll('-', '').slice(0, 8)}`;
  const createResponse = await fetch('https://api-checkout.cinetpay.com/v2/payment', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      apikey: apiKey,
      site_id: siteId,
      transaction_id: transactionId,
      amount,
      currency: 'XOF',
      description,
      notify_url: notifyUrl,
      return_url: returnUrl,
      customer_name: customer.fullName || 'Client',
      customer_surname: 'AHOE',
      customer_email: customer.email,
      customer_phone_number: customer.phone,
      customer_address: 'Togo',
      customer_city: 'Lomé',
      customer_country: 'TG',
      customer_state: 'TG',
      customer_zip_code: '00000',
    }),
  });
  const checkoutResponse = await createResponse.json() as JsonRecord;
  const checkout = unwrap(checkoutResponse);
  const checkoutUrl = checkout.payment_url;
  if (!createResponse.ok || checkoutResponse.code !== '201' || typeof checkoutUrl !== 'string') {
    throw new Error(typeof checkout.message === 'string'
      ? checkout.message
      : 'CinetPay n’a pas pu créer la transaction.');
  }
  return { transactionId, checkoutUrl };
};

const verifyProviderPayment = async (
  provider: ProviderName,
  transactionId: string,
  expectedAmount: number,
): Promise<'paid' | 'pending' | 'failed'> => {
  if (provider === 'fedapay') {
    const apiKey = Deno.env.get('FEDAPAY_API_KEY');
    if (!apiKey) throw new Error('La clé FedaPay n’est pas configurée côté serveur.');
    const baseUrl = Deno.env.get('FEDAPAY_ENV') === 'live'
      ? 'https://api.fedapay.com/v1'
      : 'https://sandbox-api.fedapay.com/v1';
    const response = await fetch(`${baseUrl}/transactions/${encodeURIComponent(transactionId)}`, {
      headers: { Authorization: `Bearer ${apiKey}` },
    });
    const transaction = unwrap(await response.json() as JsonRecord);
    if (!response.ok) throw new Error('Impossible de vérifier le paiement FedaPay.');
    if (Number(transaction.amount) !== expectedAmount) {
      throw new Error('Le montant confirmé par FedaPay ne correspond pas à la facture.');
    }
    const status = String(transaction.status || '').toLowerCase();
    if (['approved', 'successful', 'completed'].includes(status)) return 'paid';
    if (['declined', 'canceled', 'cancelled', 'refunded'].includes(status)) return 'failed';
    return 'pending';
  }

  const apiKey = Deno.env.get('CINETPAY_API_KEY');
  const siteId = Deno.env.get('CINETPAY_SITE_ID');
  if (!apiKey || !siteId) throw new Error('Les identifiants CinetPay ne sont pas configurés côté serveur.');
  const response = await fetch('https://api-checkout.cinetpay.com/v2/payment/check', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      apikey: apiKey,
      site_id: siteId,
      transaction_id: transactionId,
    }),
  });
  const result = unwrap(await response.json() as JsonRecord);
  if (!response.ok) throw new Error('Impossible de vérifier le paiement CinetPay.');
  const status = String(result.status || '').toUpperCase();
  if (['PAID', 'ACCEPTED'].includes(status)) {
    if (Number(result.amount) !== expectedAmount) {
      throw new Error('Le montant confirmé par CinetPay ne correspond pas à la facture.');
    }
    return 'paid';
  }
  if (['REFUSED', 'CANCELLED', 'CANCELED', 'EXPIRED'].includes(status)) return 'failed';
  return 'pending';
};

Deno.serve(async (request) => {
  if (request.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders });
  if (request.method !== 'POST') return respond(405, { error: 'Méthode non autorisée.' });

  const supabaseUrl = Deno.env.get('SUPABASE_URL');
  const anonKey = Deno.env.get('SUPABASE_ANON_KEY');
  const serviceRoleKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY');
  const authorization = request.headers.get('Authorization');
  if (!supabaseUrl || !anonKey || !serviceRoleKey) {
    return respond(500, { error: 'Configuration serveur Supabase incomplète.' });
  }
  if (!authorization) return respond(401, { error: 'Authentification requise.' });

  const userClient = createClient(supabaseUrl, anonKey, {
    global: { headers: { Authorization: authorization } },
    auth: { persistSession: false, autoRefreshToken: false },
  });
  const serviceClient = createClient(supabaseUrl, serviceRoleKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
  const { data: authData, error: authError } = await userClient.auth.getUser();
  if (authError || !authData.user) return respond(401, { error: 'Session invalide ou expirée.' });

  const callerId = authData.user.id;
  const { data: caller, error: callerError } = await serviceClient
    .from('profiles')
    .select('role, is_active, email, full_name, phone')
    .eq('id', callerId)
    .maybeSingle();
  if (callerError) return respond(500, { error: 'Impossible de vérifier le compte.' });
  if (!caller || caller.is_active === false) return respond(403, { error: 'Ce compte est inactif.' });

  let body: JsonRecord;
  try {
    body = await request.json() as JsonRecord;
  } catch {
    return respond(400, { error: 'Corps JSON invalide.' });
  }

  const action = body.action;
  if (action !== 'initiate_rent' && action !== 'verify_rent' &&
      action !== 'initiate_subscription' && action !== 'verify_subscription') {
    return respond(400, { error: 'Action de paiement inconnue.' });
  }
  const provider = isProviderName(body.provider) ? body.provider : null;
  if (action.startsWith('initiate_') && !provider) {
    return respond(400, { error: 'Fournisseur de paiement non reconnu.' });
  }

  if (action === 'initiate_rent') {
    if (caller.role !== 'tenant') return respond(403, { error: 'Seul le locataire peut initier le paiement de son échéance.' });
    const dueId = typeof body.due_id === 'string' ? body.due_id : '';
    const amount = Number(body.amount);
    if (!dueId || !Number.isSafeInteger(amount) || amount <= 0) {
      return respond(400, { error: 'Échéance ou montant invalide.' });
    }

    const { data: settings, error: settingsError } = await serviceClient
      .from('app_settings')
      .select('currency, payment_providers')
      .eq('singleton', true)
      .single();
    if (settingsError) return respond(500, { error: 'Impossible de charger la configuration de paiement.' });
    if (settings.currency !== 'XOF') return respond(400, { error: 'Les paiements en ligne sont configurés uniquement en XOF.' });
    if (!(settings.payment_providers as JsonRecord)?.[provider!]) {
      return respond(403, { error: 'Ce moyen de paiement est désactivé par l’administrateur.' });
    }

    const { data: due, error: dueError } = await serviceClient
      .from('dues')
      .select('id, tenant_id, type, amount, paid, due_date')
      .eq('id', dueId)
      .eq('tenant_id', callerId)
      .maybeSingle();
    if (dueError) return respond(500, { error: 'Impossible de charger l’échéance.' });
    if (!due) return respond(404, { error: 'Échéance introuvable.' });
    if (amount > Number(due.amount) - Number(due.paid || 0)) {
      return respond(400, { error: 'Le montant dépasse le solde de l’échéance.' });
    }

    const paymentId = crypto.randomUUID();
    const { error: paymentInsertError } = await serviceClient.from('payments').insert({
      id: paymentId,
      due_id: due.id,
      tenant_id: callerId,
      amount,
      mode: provider === 'fedapay' ? 'feda_pay' : 'cinet_pay',
      status: 'pending',
      paid_at: null,
    });
    if (paymentInsertError) return respond(500, { error: 'Impossible de créer le paiement en attente.' });

    try {
      const checkout = await createProviderCheckout({
        provider: provider!,
        amount,
        customer: {
          email: caller.email || '',
          fullName: caller.full_name || 'Locataire',
          phone: caller.phone || '',
        },
        description: `${due.type} · échéance ${due.id}`,
        metadata: { payment_id: paymentId, due_id: due.id },
      });
      const { error: updateError } = await serviceClient
        .from('payments')
        .update({
          transaction_id: checkout.transactionId,
          receipt_url: checkout.checkoutUrl,
          reference: checkout.transactionId,
        })
        .eq('id', paymentId);
      if (updateError) return respond(500, { error: 'Paiement créé chez le prestataire, mais son suivi local a échoué.' });
      const { error: auditError } = await serviceClient.from('user_activity').insert({
        actor_id: callerId,
        action: 'payment.initiated',
        entity_type: 'payments',
        entity_id: paymentId,
      });
      if (auditError) return respond(500, { error: 'Paiement initié, mais le journal d’activité n’a pas pu être écrit.' });
      return respond(200, {
        payment_id: paymentId,
        transaction_id: checkout.transactionId,
        checkout_url: checkout.checkoutUrl,
        status: 'pending',
      });
    } catch (providerError) {
      const { error: updateError } = await serviceClient.from('payments')
        .update({ status: 'failed' })
        .eq('id', paymentId);
      if (updateError) return respond(500, { error: 'Le prestataire a refusé la transaction et le statut local n’a pas pu être actualisé.' });
      return respond(502, {
        error: providerError instanceof Error ? providerError.message : 'Le prestataire n’a pas pu initier le paiement.',
      });
    }
  }

  if (action === 'verify_rent') {
    if (caller.role !== 'tenant') return respond(403, { error: 'Accès réservé au locataire.' });
    const paymentId = typeof body.payment_id === 'string' ? body.payment_id : '';
    const { data: payment, error: paymentError } = await serviceClient
      .from('payments')
      .select('id, tenant_id, amount, status, mode, transaction_id')
      .eq('id', paymentId)
      .eq('tenant_id', callerId)
      .maybeSingle();
    if (paymentError) return respond(500, { error: 'Impossible de charger le paiement.' });
    if (!payment || !payment.transaction_id) return respond(404, { error: 'Paiement introuvable.' });
    if (payment.status === 'paid') return respond(200, { status: 'paid' });
    const paymentProvider = payment.mode === 'feda_pay' ? 'fedapay' : payment.mode === 'cinet_pay' ? 'cinetpay' : null;
    if (!paymentProvider) return respond(400, { error: 'Ce paiement ne relève pas d’une passerelle en ligne.' });
    const status = await verifyProviderPayment(paymentProvider, payment.transaction_id, Number(payment.amount));
    if (status === 'pending') return respond(200, { status });
    if (status === 'failed') {
      const { error: updateError } = await serviceClient.from('payments')
        .update({ status: 'failed' })
        .eq('id', payment.id)
        .eq('status', 'pending');
      if (updateError) return respond(500, { error: 'Impossible de mettre à jour le statut du paiement.' });
      return respond(200, { status });
    }

    const { data: applied, error: applyError } = await serviceClient.rpc('apply_confirmed_rent_payment', {
      p_payment_id: payment.id,
    });
    if (applyError) return respond(500, { error: 'Le paiement est confirmé, mais sa comptabilisation a échoué.' });
    if (!(applied as JsonRecord)?.already_paid) {
      const { error: auditError } = await serviceClient.from('user_activity').insert({
        actor_id: callerId,
        action: 'payment.confirmed',
        entity_type: 'payments',
        entity_id: payment.id,
      });
      if (auditError) return respond(500, { error: 'Paiement comptabilisé, mais le journal d’activité n’a pas pu être écrit.' });
    }
    return respond(200, { status: 'paid' });
  }

  if (action === 'initiate_subscription') {
    if (caller.role !== 'owner') return respond(403, { error: 'Seul un propriétaire peut souscrire à une offre.' });
    const planId = typeof body.plan_id === 'string' ? body.plan_id : '';
    const provider = isProviderName(body.provider) ? body.provider : null;
    if (!planId) return respond(400, { error: 'Offre invalide.' });

    const { data: plan, error: planError } = await serviceClient
      .from('subscription_plans')
      .select('id, name, price, billing_interval, is_active')
      .eq('id', planId)
      .maybeSingle();
    if (planError) return respond(500, { error: 'Impossible de charger l’offre.' });
    if (!plan || !plan.is_active) return respond(404, { error: 'Cette offre n’est pas disponible.' });
    const price = Number(plan.price);
    if (!Number.isSafeInteger(price) || price < 0) return respond(400, { error: 'Le prix de l’offre doit être un montant entier en XOF.' });
    if (price > 0 && !provider) return respond(400, { error: 'Fournisseur de paiement non reconnu.' });
    if (price > 0 && provider === 'cinetpay' && price % 5 !== 0) {
      return respond(400, { error: 'Le prix doit être un multiple de 5 XOF pour CinetPay.' });
    }
    if (price > 0) {
      const { data: settings, error: settingsError } = await serviceClient
        .from('app_settings')
        .select('currency, payment_providers')
        .eq('singleton', true)
        .single();
      if (settingsError) return respond(500, { error: 'Impossible de charger la configuration de paiement.' });
      if (settings.currency !== 'XOF') return respond(400, { error: 'Les abonnements en ligne sont configurés uniquement en XOF.' });
      if (!(settings.payment_providers as JsonRecord)?.[provider!]) {
        return respond(403, { error: 'Ce moyen de paiement est désactivé par l’administrateur.' });
      }
    }

    const { data: previous, error: previousError } = await serviceClient
      .from('subscriptions')
      .select('id, status, current_period_end, created_at')
      .eq('owner_id', callerId)
      .in('status', ['pending', 'active', 'past_due'])
      .maybeSingle();
    if (previousError) return respond(500, { error: 'Impossible de vérifier l’abonnement existant.' });
    const today = new Date().toISOString().slice(0, 10);
    const pendingExpired = previous?.status === 'pending' &&
      Date.now() - new Date(previous.created_at).getTime() > 24 * 60 * 60 * 1000;
    const periodExpired = previous && ['active', 'past_due'].includes(previous.status) &&
      previous.current_period_end < today;
    if (previous && (pendingExpired || periodExpired)) {
      const { error } = await serviceClient
        .from('subscriptions')
        .update({ status: pendingExpired ? 'canceled' : 'expired' })
        .eq('id', previous.id);
      if (error) return respond(500, { error: 'Impossible de clôturer l’abonnement expiré.' });
      if (pendingExpired) {
        const { error: invoiceUpdateError } = await serviceClient
          .from('subscription_invoices')
          .update({ status: 'canceled' })
          .eq('subscription_id', previous.id)
          .eq('status', 'pending');
        if (invoiceUpdateError) return respond(500, { error: 'Abonnement expiré, mais sa facture en attente n’a pas pu être clôturée.' });
      }
    } else if (previous) {
      return respond(409, { error: previous.status === 'pending'
        ? 'Un paiement d’abonnement est déjà en attente.'
        : 'Un abonnement est déjà actif. Contactez l’administrateur pour le modifier.' });
    }

    const start = new Date(`${today}T00:00:00.000Z`);
    const end = new Date(start);
    const day = start.getUTCDate();
    end.setUTCDate(1);
    if (plan.billing_interval === 'yearly') end.setUTCFullYear(end.getUTCFullYear() + 1);
    else end.setUTCMonth(end.getUTCMonth() + 1);
    const lastDay = new Date(Date.UTC(end.getUTCFullYear(), end.getUTCMonth() + 1, 0)).getUTCDate();
    end.setUTCDate(Math.min(day, lastDay));
    const periodEnd = end.toISOString().slice(0, 10);

    const { data: subscription, error: subscriptionError } = await serviceClient
      .from('subscriptions')
      .insert({
        owner_id: callerId,
        plan_id: plan.id,
        status: price === 0 ? 'active' : 'pending',
        current_period_start: today,
        current_period_end: periodEnd,
      })
      .select('id')
      .single();
    if (subscriptionError) return respond(500, { error: 'Impossible de créer l’abonnement.' });

    const { data: invoice, error: invoiceError } = await serviceClient
      .from('subscription_invoices')
      .insert({
        subscription_id: subscription.id,
        owner_id: callerId,
        plan_id: plan.id,
        amount: price,
        currency: 'XOF',
        period_start: today,
        period_end: periodEnd,
        status: price === 0 ? 'paid' : 'pending',
        provider: price === 0 ? null : provider,
        paid_at: price === 0 ? new Date().toISOString() : null,
      })
      .select('id')
      .single();
    if (invoiceError) {
      const { error: rollbackError } = await serviceClient.from('subscriptions').delete().eq('id', subscription.id);
      if (rollbackError) return respond(500, { error: 'La facture n’a pas été créée et l’abonnement en attente doit être vérifié manuellement.' });
      return respond(500, { error: 'Impossible de créer la facture de l’abonnement.' });
    }

    if (price === 0) {
      const { error: auditError } = await serviceClient.from('user_activity').insert({
        actor_id: callerId,
        action: 'subscription.activated',
        entity_type: 'subscriptions',
        entity_id: subscription.id,
      });
      if (auditError) return respond(500, { error: 'Abonnement activé, mais le journal d’activité n’a pas pu être écrit.' });
      return respond(200, { subscription_id: subscription.id, invoice_id: invoice.id, status: 'active' });
    }

    if (!provider) return respond(400, { error: 'Fournisseur de paiement non reconnu.' });
    try {
      const checkout = await createProviderCheckout({
        provider,
        amount: price,
        customer: {
          email: caller.email || '',
          fullName: caller.full_name || 'Propriétaire',
          phone: caller.phone || '',
        },
        description: `Abonnement ${plan.name}`,
        metadata: { invoice_id: invoice.id, subscription_id: subscription.id },
      });
      const { error: updateError } = await serviceClient
        .from('subscription_invoices')
        .update({
          provider_transaction_id: checkout.transactionId,
          checkout_url: checkout.checkoutUrl,
        })
        .eq('id', invoice.id);
      if (updateError) return respond(500, { error: 'Paiement créé, mais son suivi local a échoué.' });
      const { error: auditError } = await serviceClient.from('user_activity').insert({
        actor_id: callerId,
        action: 'subscription.payment_initiated',
        entity_type: 'subscription_invoices',
        entity_id: invoice.id,
      });
      if (auditError) return respond(500, { error: 'Paiement initié, mais le journal d’activité n’a pas pu être écrit.' });
      return respond(200, {
        subscription_id: subscription.id,
        invoice_id: invoice.id,
        transaction_id: checkout.transactionId,
        checkout_url: checkout.checkoutUrl,
        status: 'pending',
      });
    } catch (providerError) {
      const { error: invoiceUpdateError } = await serviceClient.from('subscription_invoices')
        .update({ status: 'failed' })
        .eq('id', invoice.id);
      const { error: subscriptionUpdateError } = await serviceClient.from('subscriptions')
        .update({ status: 'canceled' })
        .eq('id', subscription.id);
      if (invoiceUpdateError || subscriptionUpdateError) {
        return respond(500, { error: 'Le prestataire a refusé la transaction et l’état local nécessite une vérification.' });
      }
      return respond(502, {
        error: providerError instanceof Error ? providerError.message : 'Le prestataire n’a pas pu initier le paiement.',
      });
    }
  }

  if (action === 'verify_subscription') {
    if (caller.role !== 'owner') return respond(403, { error: 'Accès réservé aux propriétaires.' });
    const invoiceId = typeof body.invoice_id === 'string' ? body.invoice_id : '';
    const { data: invoice, error: invoiceError } = await serviceClient
      .from('subscription_invoices')
      .select('id, owner_id, amount, status, provider, provider_transaction_id')
      .eq('id', invoiceId)
      .eq('owner_id', callerId)
      .maybeSingle();
    if (invoiceError) return respond(500, { error: 'Impossible de charger la facture.' });
    if (!invoice || !invoice.provider_transaction_id || !invoice.provider) {
      return respond(404, { error: 'Facture de paiement introuvable.' });
    }
    if (invoice.status === 'paid') return respond(200, { status: 'paid' });
    const status = await verifyProviderPayment(invoice.provider, invoice.provider_transaction_id, Number(invoice.amount));
    if (status === 'pending') return respond(200, { status });
    if (status === 'failed') {
      const { error: updateError } = await serviceClient.from('subscription_invoices')
        .update({ status: 'failed' })
        .eq('id', invoice.id)
        .eq('status', 'pending');
      if (updateError) return respond(500, { error: 'Impossible de mettre à jour le statut de la facture.' });
      return respond(200, { status });
    }

    const { data: applied, error: applyError } = await serviceClient.rpc('apply_confirmed_subscription_invoice', {
      p_invoice_id: invoice.id,
    });
    if (applyError) return respond(500, { error: 'Paiement confirmé, mais l’activation de l’abonnement a échoué.' });
    if (!(applied as JsonRecord)?.already_paid) {
      const { error: auditError } = await serviceClient.from('user_activity').insert({
        actor_id: callerId,
        action: 'subscription.activated',
        entity_type: 'subscriptions',
        entity_id: invoice.id,
      });
      if (auditError) return respond(500, { error: 'Abonnement activé, mais le journal d’activité n’a pas pu être écrit.' });
    }
    return respond(200, { status: 'paid' });
  }

  return respond(400, { error: 'Action de paiement inconnue.' });
});
