import { createClient } from 'npm:@supabase/supabase-js@2';

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};

const respond = (status: number, body: Record<string, unknown>) => new Response(
  JSON.stringify(body),
  { status, headers: { ...corsHeaders, 'Content-Type': 'application/json' } },
);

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
    .select('role, is_active')
    .eq('id', callerId)
    .maybeSingle();
  if (callerError) return respond(500, { error: 'Impossible de vérifier le rôle du compte.' });
  if (caller?.role !== 'admin' || caller.is_active === false) {
    return respond(403, { error: 'Accès réservé aux administrateurs actifs.' });
  }

  let body: Record<string, unknown>;
  try {
    body = await request.json();
  } catch {
    return respond(400, { error: 'Corps JSON invalide.' });
  }

  if (body.action === 'list') {
    const users = [];
    const pageSize = 500;
    for (let offset = 0; ; offset += pageSize) {
      const { data, error } = await serviceClient
        .from('profiles')
        .select('id, email, full_name, phone, role, is_active, deleted_at, created_at')
        .order('created_at', { ascending: false })
        .order('id')
        .range(offset, offset + pageSize - 1);
      if (error) return respond(500, { error: 'Impossible de charger les comptes.' });
      users.push(...(data || []));
      if (!data || data.length < pageSize) break;
    }
    return respond(200, { users });
  }

  if (body.action === 'delete') {
    const targetId = typeof body.user_id === 'string' ? body.user_id : '';
    const confirmationEmail = typeof body.confirm_email === 'string' ? body.confirm_email.trim().toLowerCase() : '';
    if (!targetId || targetId === callerId || !confirmationEmail) {
      return respond(400, { error: 'La confirmation de suppression est invalide.' });
    }

    const { data: target, error: targetError } = await serviceClient
      .from('profiles')
      .select('id, email, full_name, phone, avatar_url, business_name, business_logo_path, role, is_active, deleted_at')
      .eq('id', targetId)
      .maybeSingle();
    if (targetError) return respond(500, { error: 'Impossible de charger le compte cible.' });
    if (!target) return respond(404, { error: 'Compte introuvable.' });
    if (target.deleted_at) return respond(409, { error: 'Ce compte est déjà anonymisé.' });
    if (!target.email || target.email.toLowerCase() !== confirmationEmail) {
      return respond(409, { error: 'L’adresse de confirmation ne correspond pas au compte.' });
    }

    if (target.role === 'admin' && target.is_active !== false) {
      const { count, error } = await serviceClient
        .from('profiles')
        .select('id', { count: 'exact', head: true })
        .eq('role', 'admin')
        .eq('is_active', true);
      if (error) return respond(500, { error: 'Impossible de vérifier les administrateurs actifs.' });
      if ((count || 0) <= 1) {
        return respond(409, { error: 'Le dernier administrateur actif ne peut pas être supprimé.' });
      }
    }

    const { data: linkedTenants, error: tenantsError } = await serviceClient
      .from('tenants')
      .select('id, full_name, email, phone, is_active, management_permissions')
      .eq('user_id', targetId);
    if (tenantsError) return respond(500, { error: 'Impossible de charger les dossiers locataires associés.' });

    const anonymizedEmail = `deleted+${targetId}@example.invalid`;
    const profileSnapshot = {
      email: target.email,
      full_name: target.full_name,
      phone: target.phone,
      avatar_url: target.avatar_url,
      business_name: target.business_name,
      business_logo_path: target.business_logo_path,
      is_active: target.is_active,
      deleted_at: target.deleted_at,
      updated_at: new Date().toISOString(),
    };
    const restoreProfile = async () => {
      const { error } = await serviceClient.from('profiles').update(profileSnapshot).eq('id', targetId);
      return error;
    };
    const restoreTenants = async () => {
      const errors: string[] = [];
      for (const tenant of linkedTenants || []) {
        const { error } = await serviceClient.from('tenants').update({
          full_name: tenant.full_name,
          email: tenant.email,
          phone: tenant.phone,
          is_active: tenant.is_active,
          management_permissions: tenant.management_permissions,
        }).eq('id', tenant.id);
        if (error) errors.push(error.message);
      }
      return errors;
    };

    const { data: anonymizedProfile, error: profileUpdateError } = await serviceClient
      .from('profiles')
      .update({
        email: anonymizedEmail,
        full_name: 'Compte supprimé',
        phone: null,
        avatar_url: null,
        business_name: null,
        business_logo_path: null,
        is_active: false,
        deleted_at: new Date().toISOString(),
        updated_at: new Date().toISOString(),
      })
      .eq('id', targetId)
      .select('id, email, full_name, phone, role, is_active, deleted_at, created_at')
      .single();
    if (profileUpdateError) return respond(500, { error: 'Impossible d’anonymiser le profil.' });

    if (linkedTenants?.length) {
      const { error } = await serviceClient.from('tenants').update({
        full_name: 'Compte supprimé',
        email: anonymizedEmail,
        phone: null,
        is_active: false,
        management_permissions: [],
      }).eq('user_id', targetId);
      if (error) {
        const rollbackError = await restoreProfile();
        return respond(500, {
          error: rollbackError
            ? 'L’anonymisation a échoué et le profil nécessite une vérification manuelle.'
            : 'Impossible d’anonymiser les dossiers locataires associés; le profil a été restauré.',
        });
      }
    }

    const authAttributes: { ban_duration: string; user_metadata: Record<string, unknown>; email?: string; email_confirm?: boolean } = {
      ban_duration: '876000h',
      user_metadata: { full_name: 'Compte supprimé' },
    };
    if (target.email) {
      authAttributes.email = anonymizedEmail;
      authAttributes.email_confirm = true;
    }
    const { error: authUpdateError } = await serviceClient.auth.admin.updateUserById(targetId, authAttributes);
    if (authUpdateError) {
      const rollbackErrors: string[] = [];
      const profileRollbackError = await restoreProfile();
      if (profileRollbackError) rollbackErrors.push(`profil: ${profileRollbackError.message}`);
      rollbackErrors.push(...await restoreTenants());
      return respond(500, {
        error: rollbackErrors.length
          ? 'Supabase Auth a refusé la suppression et la restauration des données a échoué.'
          : `Supabase Auth a refusé la suppression; les données ont été restaurées. ${authUpdateError.message}`,
        rollback_errors: rollbackErrors,
      });
    }

    const warnings: string[] = [];
    const { error: auditError } = await serviceClient.from('user_activity').insert({
      actor_id: callerId,
      action: 'account.anonymized',
      entity_type: 'profiles',
      entity_id: targetId,
    });
    if (auditError) warnings.push(`Journal d’activité: ${auditError.message}`);
    if (target.role === 'owner') {
      const { error: subscriptionError } = await serviceClient
        .from('subscriptions')
        .update({ status: 'canceled', updated_at: new Date().toISOString() })
        .eq('owner_id', targetId)
        .in('status', ['pending', 'active', 'past_due']);
      if (subscriptionError) warnings.push(`Annulation de l’abonnement: ${subscriptionError.message}`);
    }
    if (target.business_logo_path) {
      const { error: logoError } = await serviceClient.storage
        .from('professional-logos')
        .remove([target.business_logo_path]);
      if (logoError) warnings.push(`Suppression de l’ancien logo: ${logoError.message}`);
    }
    return respond(200, { user: anonymizedProfile, warnings });
  }

  if (body.action !== 'update') return respond(400, { error: 'Action non reconnue.' });
  const targetId = typeof body.user_id === 'string' ? body.user_id : '';
  const requestedRole = body.role;
  const requestedActive = body.is_active;
  if (!targetId || targetId === callerId || (requestedRole !== undefined &&
      !['owner', 'tenant', 'admin'].includes(String(requestedRole))) ||
      (requestedActive !== undefined && typeof requestedActive !== 'boolean') ||
      (requestedRole === undefined && requestedActive === undefined)) {
    return respond(400, { error: 'Les modifications de compte sont invalides.' });
  }

  const { data: target, error: targetError } = await serviceClient
    .from('profiles')
    .select('id, role, is_active, deleted_at')
    .eq('id', targetId)
    .maybeSingle();
  if (targetError) return respond(500, { error: 'Impossible de charger le compte cible.' });
  if (!target) return respond(404, { error: 'Compte introuvable.' });
  if (target.deleted_at) return respond(409, { error: 'Un compte anonymisé ne peut plus être modifié.' });

  const nextRole = requestedRole === undefined ? target.role : String(requestedRole);
  const nextActive = requestedActive === undefined ? target.is_active !== false : requestedActive === true;
  if (target.role === 'owner' && nextRole !== 'owner') {
    const { count, error } = await serviceClient
      .from('properties')
      .select('id', { count: 'exact', head: true })
      .eq('owner_id', targetId);
    if (error) return respond(500, { error: 'Impossible de vérifier les logements du propriétaire.' });
    if ((count || 0) > 0) {
      return respond(409, { error: 'Ce propriétaire doit transférer ou supprimer ses logements avant de changer de rôle.' });
    }
    const { count: activeSubscriptions, error: subscriptionError } = await serviceClient
      .from('subscriptions')
      .select('id', { count: 'exact', head: true })
      .eq('owner_id', targetId)
      .eq('status', 'active');
    if (subscriptionError) return respond(500, { error: 'Impossible de vérifier les abonnements du propriétaire.' });
    if ((activeSubscriptions || 0) > 0) {
      return respond(409, { error: 'Un propriétaire avec un abonnement actif ne peut pas changer de rôle.' });
    }
  }

  if (target.role === 'admin' && (nextRole !== 'admin' || !nextActive)) {
    const { count, error } = await serviceClient
      .from('profiles')
      .select('id', { count: 'exact', head: true })
      .eq('role', 'admin')
      .eq('is_active', true);
    if (error) return respond(500, { error: 'Impossible de vérifier les administrateurs actifs.' });
    if ((count || 0) <= 1) {
      return respond(409, { error: 'Le dernier administrateur actif ne peut pas être rétrogradé ou désactivé.' });
    }
  }

  const { data: updated, error: profileUpdateError } = await serviceClient
    .from('profiles')
    .update({ role: nextRole, is_active: nextActive, updated_at: new Date().toISOString() })
    .eq('id', targetId)
    .select('id, email, full_name, phone, role, is_active, deleted_at, created_at')
    .single();
  if (profileUpdateError) return respond(500, { error: 'Impossible de mettre à jour le profil.' });

  const { error: authUpdateError } = await serviceClient.auth.admin.updateUserById(targetId, {
    ban_duration: nextActive ? 'none' : '876000h',
  });
  if (authUpdateError) {
    const { error: rollbackError } = await serviceClient
      .from('profiles')
      .update({ role: target.role, is_active: target.is_active })
      .eq('id', targetId);
    return respond(500, {
      error: rollbackError
        ? 'Le compte Auth n’a pas été modifié et le profil nécessite une vérification manuelle.'
        : 'Supabase Auth n’a pas accepté le changement; le profil a été restauré.',
    });
  }

  const { error: auditError } = await serviceClient.from('user_activity').insert({
    actor_id: callerId,
    action: 'account.updated',
    entity_type: 'profiles',
    entity_id: targetId,
  });
  if (auditError) return respond(500, { error: 'Le compte a été modifié, mais le journal d’activité n’a pas pu être écrit.' });
  return respond(200, { user: updated });
});
