import { supabase } from '../lib/supabase';

const invokePayments = async (body) => {
  const { data, error } = await supabase.functions.invoke('payments', { body });
  if (error) throw error;
  if (data?.error) throw new Error(data.error);
  if (!data) throw new Error('Le service de paiement n’a retourné aucune réponse.');
  return data;
};

export const initiateRentPayment = (dueId, amount, provider) =>
  invokePayments({ action: 'initiate_rent', due_id: dueId, amount, provider });

export const verifyRentPayment = (paymentId) =>
  invokePayments({ action: 'verify_rent', payment_id: paymentId });

export const initiateSubscriptionPayment = (planId, provider) =>
  invokePayments({ action: 'initiate_subscription', plan_id: planId, provider });

export const verifySubscriptionPayment = (invoiceId) =>
  invokePayments({ action: 'verify_subscription', invoice_id: invoiceId });
