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
  if (!supabaseUrl || !anonKey || !serviceRoleKey) {
    return respond(500, { error: 'Configuration serveur Supabase incomplète.' });
  }

  const authorization = request.headers.get('Authorization');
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

  let body: Record<string, unknown>;
  try {
    body = await request.json();
  } catch {
    return respond(400, { error: 'Corps JSON invalide.' });
  }

  const fullName = typeof body.full_name === 'string' ? body.full_name.trim() : '';
  const email = typeof body.email === 'string' ? body.email.trim().toLowerCase() : '';
  const phone = typeof body.phone === 'string' ? body.phone.trim() : '';
  const propertyId = typeof body.property_id === 'string' ? body.property_id : '';
  const redirectTo = typeof body.redirect_to === 'string' ? body.redirect_to : undefined;
  const rent = Number(body.rent);
  const day = Number(body.day);
  let validRedirectTo = redirectTo === undefined;
  if (redirectTo) {
    try {
      const redirectUrl = new URL(redirectTo);
      validRedirectTo = redirectUrl.protocol === 'https:' ||
        (redirectUrl.protocol === 'http:' &&
          ['localhost', '127.0.0.1', '::1', '[::1]'].includes(redirectUrl.hostname)) ||
        (redirectUrl.protocol === 'ahoe:' && redirectUrl.hostname === 'auth');
    } catch {
      validRedirectTo = false;
    }
  }
  if (!fullName || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) ||
    !/^\+[1-9]\d{7,14}$/.test(phone) || !propertyId ||
    !Number.isFinite(rent) || rent <= 0 || !Number.isInteger(day) || day < 1 || day > 28 ||
    !validRedirectTo) {
    return respond(400, {
      error: 'Les informations du locataire ou l’URL de retour sont invalides.',
      code: 'INVALID_INVITATION_INPUT',
    });
  }

  const { data: callerProfile, error: callerError } = await serviceClient
    .from('profiles')
    .select('role, is_active')
    .eq('id', callerId)
    .single();
  if (callerError) return respond(500, { error: 'Impossible de vérifier le rôle du compte.' });
  if (callerProfile.is_active === false) return respond(403, { error: 'Ce compte est désactivé.' });

  const { data: property, error: propertyError } = await serviceClient
    .from('properties')
    .select('id, owner_id, tenant_id, is_active')
    .eq('id', propertyId)
    .maybeSingle();
  if (propertyError) return respond(500, { error: 'Impossible de vérifier le logement.' });
  if (!property || property.is_active === false) return respond(404, { error: 'Logement introuvable ou inactif.' });

  const { data: propertyOwner, error: propertyOwnerError } = await serviceClient
    .from('profiles')
    .select('role, is_active, deleted_at')
    .eq('id', property.owner_id)
    .maybeSingle();
  if (propertyOwnerError) return respond(500, { error: 'Impossible de vérifier le compte propriétaire.' });
  if (propertyOwner?.role !== 'owner' || propertyOwner.is_active === false || propertyOwner.deleted_at) {
    return respond(403, { error: 'Le compte propriétaire de ce logement est désactivé.' });
  }

  let canManageProperty = callerProfile.role === 'owner' && property.owner_id === callerId;
  if (callerProfile.role === 'tenant') {
    const { data: memberships, error: membershipsError } = await serviceClient
      .from('tenants')
      .select('management_permissions, properties(owner_id)')
      .eq('user_id', callerId)
      .eq('is_active', true);
    if (membershipsError) return respond(500, { error: 'Impossible de vérifier les droits du locataire.' });
    canManageProperty = (memberships || []).some((membership) => {
      const membershipProperty = Array.isArray(membership.properties)
        ? membership.properties[0]
        : membership.properties;
      return membershipProperty?.owner_id === property.owner_id &&
        membership.management_permissions?.includes('properties_tenants');
    });
  }
  if (!canManageProperty) {
    return respond(403, { error: 'Vous ne disposez pas des droits pour gérer les locataires de ce propriétaire.' });
  }
  if (property.tenant_id) return respond(409, { error: 'Ce logement est déjà associé à un locataire.' });

  const { data: existingProfile, error: existingProfileError } = await serviceClient
    .from('profiles')
    .select('id')
    .eq('email', email)
    .maybeSingle();
  if (existingProfileError) return respond(500, { error: 'Impossible de vérifier l’adresse e-mail.' });
  if (existingProfile) return respond(409, { error: 'Cette adresse possède déjà un compte. Utilisez son compte existant ou une autre adresse.' });

  const { data: invitation, error: inviteError } = await serviceClient.auth.admin.generateLink({
    type: 'invite',
    email,
    options: {
      data: { full_name: fullName, phone },
      ...(redirectTo ? { redirectTo } : {}),
    },
  });
  if (inviteError) return respond(400, { error: inviteError.message });
  const invitedUser = invitation.user;
  if (!invitedUser) return respond(500, { error: 'Supabase n’a pas retourné le compte invité.' });
  const removeInvitedUser = async () => {
    const errors: string[] = [];
    const { error: profileDeleteError } = await serviceClient
      .from('profiles')
      .delete()
      .eq('id', invitedUser.id);
    if (profileDeleteError) errors.push(`suppression du profil: ${profileDeleteError.message}`);
    const { error: userDeleteError } = await serviceClient.auth.admin.deleteUser(invitedUser.id);
    if (userDeleteError) errors.push(`suppression du compte Auth: ${userDeleteError.message}`);
    return errors;
  };
  const inviteUrl = invitation.properties?.action_link;
  if (!inviteUrl) {
    const cleanupErrors = await removeInvitedUser();
    return respond(500, {
      error: cleanupErrors.length
        ? 'Supabase n’a pas généré le lien et le compte temporaire nécessite une vérification.'
        : 'Supabase n’a pas généré le lien d’invitation.',
      rollback_errors: cleanupErrors,
    });
  }
  let parsedInviteUrl: URL;
  try {
    parsedInviteUrl = new URL(inviteUrl);
  } catch {
    const cleanupErrors = await removeInvitedUser();
    return respond(500, {
      error: 'Supabase a généré un lien d’invitation invalide.',
      rollback_errors: cleanupErrors,
    });
  }
  if (parsedInviteUrl.origin !== new URL(supabaseUrl).origin ||
      parsedInviteUrl.pathname !== '/auth/v1/verify' ||
      parsedInviteUrl.searchParams.get('type') !== 'invite' ||
      !parsedInviteUrl.searchParams.get('token')) {
    const cleanupErrors = await removeInvitedUser();
    return respond(500, {
      error: cleanupErrors.length
        ? 'Le lien généré est invalide et le compte temporaire nécessite une vérification.'
        : 'Supabase a généré un lien d’invitation invalide.',
      rollback_errors: cleanupErrors,
    });
  }

  let propertyClaimed = false;
  let tenantId: string | null = null;
  const rollback = async () => {
    const errors: string[] = [];
    if (tenantId) {
      const { error } = await serviceClient.from('tenants').delete().eq('id', tenantId);
      if (error) errors.push(`suppression de la fiche locataire: ${error.message}`);
    }
    if (propertyClaimed) {
      const { error } = await serviceClient
        .from('properties')
        .update({ tenant_id: null })
        .eq('id', propertyId)
        .eq('tenant_id', invitedUser.id);
      if (error) errors.push(`libération du logement: ${error.message}`);
    }
    const cleanupErrors = await removeInvitedUser();
    errors.push(...cleanupErrors);
    return errors;
  };

  const { error: profileError } = await serviceClient
    .from('profiles')
    .update({ role: 'tenant', phone, full_name: fullName })
    .eq('id', invitedUser.id);
  if (profileError) {
    const rollbackErrors = await rollback();
    return respond(500, { error: 'Impossible d’attribuer le rôle locataire.', rollback_errors: rollbackErrors });
  }

  const { data: claimed, error: claimError } = await serviceClient
    .from('properties')
    .update({ tenant_id: invitedUser.id, rent })
    .eq('id', propertyId)
    .is('tenant_id', null)
    .select('id')
    .maybeSingle();
  if (claimError || !claimed) {
    const rollbackErrors = await rollback();
    return respond(claimError ? 500 : 409, {
      error: claimError?.message || 'Ce logement vient d’être affecté à un autre locataire.',
      rollback_errors: rollbackErrors,
    });
  }
  propertyClaimed = true;

  const { data: tenant, error: tenantError } = await serviceClient
    .from('tenants')
    .insert({
      user_id: invitedUser.id,
      property_id: propertyId,
      full_name: fullName,
      email,
      phone,
      day,
      is_active: true,
    })
    .select()
    .single();
  if (tenantError) {
    const rollbackErrors = await rollback();
    return respond(500, { error: tenantError.message, rollback_errors: rollbackErrors });
  }
  tenantId = tenant.id;

  return respond(200, {
    tenant,
    invite_url: inviteUrl,
    message: 'Lien d’invitation créé. Partagez-le avec le locataire pour activer son compte.',
  });
});
