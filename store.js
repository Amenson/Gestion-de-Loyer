import React, { createContext, useContext, useEffect, useState, useCallback } from 'react';
import { Linking, Platform } from 'react-native';
import * as WebBrowser from 'expo-web-browser';
import { supabase } from './lib/supabase';

WebBrowser.maybeCompleteAuthSession();

let moneyCurrency = 'XOF';
let numberLocale = 'fr-FR';

const authRedirectTo = () => {
  if (Platform.OS === 'web' && typeof window !== 'undefined') {
    return `${window.location.origin}/auth/callback`;
  }
  return 'https://vyhtnykwuophwdxlsode.supabase.co/auth/callback';
};

const applyFormattingSettings = ({ currency, locale }) => {
  if (!/^[A-Z]{3}$/.test(currency || '')) throw new Error('La devise configurée doit être un code de trois lettres.');
  try {
    new Intl.NumberFormat(locale);
  } catch {
    throw new Error('La langue configurée est invalide.');
  }
  moneyCurrency = currency;
  numberLocale = locale;
};

const getFunctionError = async (error, functionName) => {
  const response = error?.context;
  if (!response || typeof response.clone !== 'function') return error;

  let payload;
  let parseError;
  try {
    payload = await response.clone().json();
  } catch (errorParsingResponse) {
    parseError = errorParsingResponse;
  }
  if (typeof payload?.error === 'string') {
    const code = typeof payload.code === 'string' ? ` (${payload.code})` : '';
    return new Error(`${payload.error}${code}`);
  }

  if (parseError) {
    const body = await response.clone().text().catch(() => '');
    if (body) return new Error(`${functionName} a échoué (HTTP ${response.status}): ${body}`);
  }
  if (response.status) {
    return new Error(`${functionName} a échoué (HTTP ${response.status}). Consultez les journaux de la fonction Supabase.`);
  }
  return error;
};

export const fmt = (n) => {
  const amount = new Intl.NumberFormat(numberLocale, { maximumFractionDigits: 0 }).format(Math.round(n || 0));
  const currencyLabel = ['XOF', 'XAF'].includes(moneyCurrency) ? 'FCFA' : moneyCurrency;
  return `${amount} ${currencyLabel}`;
};

export const iso = (o) => {
  const d = new Date();
  d.setDate(d.getDate() + o);
  const year = d.getFullYear();
  const month = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
};

export const validDate = (value) => {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value || '')) return false;
  const [year, month, day] = value.split('-').map(Number);
  if (month < 1 || month > 12 || day < 1 || day > 31) return false;
  const d = new Date(year, month - 1, day);
  return d.getFullYear() === year && d.getMonth() === month - 1 && d.getDate() === day;
};

export const st = (d) => {
  if (!d) return 'pending';
  const paid = Number(d.paid || 0);
  const amount = Number(d.amount || 0);
  if (paid >= amount) return 'ok';
  const due = new Date(d.due_date || d.due);
  const today = new Date();
  today.setHours(0, 0, 0, 0);
  if (due < today) return 'late';
  if (paid > 0) return 'partial';
  return 'pending';
};

const TYPES = ['Loyer', 'Électricité', 'Eau', 'Wifi', 'Autre'];

const Ctx = createContext(null);
export const useStore = () => {
  const ctx = useContext(Ctx);
  if (!ctx) throw new Error('useStore must be used within a Provider');
  return ctx;
};

export function Provider({ children }) {
  const [profile, setProfile] = useState(null);
  const [tenantManagements, setTenantManagements] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const [passwordRecovery, setPasswordRecovery] = useState(false);
  const [invitationSetup, setInvitationSetup] = useState(false);
  const [passwordRecoveryError, setPasswordRecoveryError] = useState('');
  const [appSettings, setAppSettings] = useState(null);
  const [appSettingsError, setAppSettingsError] = useState(null);
  const loadProfile = useCallback(async (userId) => {
    const { data: prof, error: profileError } = await supabase
      .from('profiles')
      .select('*')
      .eq('id', userId)
      .maybeSingle();
    if (profileError) throw profileError;
    if (!prof) throw new Error('Profil introuvable. Contactez le support AHOE.');
    return prof;
  }, []);
  const loadActiveProfile = useCallback(async (userId) => {
    const prof = await loadProfile(userId);
    if (prof.is_active === false) {
      const { error: signOutError } = await supabase.auth.signOut();
      if (signOutError) throw signOutError;
      throw new Error('Ce compte a été désactivé. Contactez l’administrateur.');
    }
    return prof;
  }, [loadProfile]);

  const fetchPublicAppSettings = useCallback(async () => {
    const { data, error: settingsError } = await supabase.rpc('get_public_app_settings');
    if (settingsError) throw settingsError;
    const settings = Array.isArray(data) ? data[0] || null : data;
    if (settings) applyFormattingSettings(settings);
    setAppSettings(settings);
    setAppSettingsError(null);
    return settings;
  }, []);

  useEffect(() => {
    let active = true;
    fetchPublicAppSettings().catch((settingsError) => {
      if (active) setAppSettingsError(settingsError);
    });
    return () => { active = false; };
  }, [fetchPublicAppSettings]);

  useEffect(() => {
    let active = true;
    const processAuthUrl = async (url) => {
      let params;
      try {
        const parsed = new URL(url);
        params = new URLSearchParams(parsed.search);
        new URLSearchParams(parsed.hash.replace(/^#/, '')).forEach((value, key) => params.set(key, value));
      } catch {
        return;
      }
      const type = params.get('type');
      if (!['recovery', 'signup', 'invite'].includes(type)) return;

      const linkError = params.get('error_description') || params.get('error');
      if (type === 'invite' && active) {
        setInvitationSetup(true);
        setPasswordRecovery(true);
        setPasswordRecoveryError(linkError || '');
      }
      if (Platform.OS === 'web') {
        if (type === 'recovery' && linkError && active) {
          setPasswordRecovery(true);
          setPasswordRecoveryError(linkError);
        }
        return;
      }

      if (type === 'signup' || type === 'invite') {
        try {
          if (linkError) throw new Error(linkError);
          const code = params.get('code');
          if (code) {
            const { error: sessionError } = await supabase.auth.exchangeCodeForSession(code);
            if (sessionError) throw sessionError;
          } else {
            const accessToken = params.get('access_token');
            const refreshToken = params.get('refresh_token');
            if (!accessToken || !refreshToken) {
              throw new Error('Le lien de confirmation est invalide ou expiré.');
            }
            const { error: sessionError } = await supabase.auth.setSession({
              access_token: accessToken,
              refresh_token: refreshToken,
            });
            if (sessionError) throw sessionError;
          }
          if (active) {
            setError(null);
            if (type === 'invite') setPasswordRecoveryError('');
          }
        } catch (confirmationError) {
          if (active) {
            setError(confirmationError);
            if (type === 'invite') setPasswordRecoveryError(confirmationError.message);
          }
        }
        return;
      }

      setPasswordRecovery(true);
      try {
        if (linkError) throw new Error(linkError);
        const code = params.get('code');
        let sessionError;
        if (code) {
          ({ error: sessionError } = await supabase.auth.exchangeCodeForSession(code));
        } else {
          const accessToken = params.get('access_token');
          const refreshToken = params.get('refresh_token');
          if (!accessToken || !refreshToken) {
            throw new Error('Le lien est invalide ou expiré. Demandez-en un nouveau.');
          }
          ({ error: sessionError } = await supabase.auth.setSession({
            access_token: accessToken,
            refresh_token: refreshToken,
          }));
        }
        if (sessionError) throw sessionError;
        if (active) setPasswordRecoveryError('');
      } catch (recoveryError) {
        if (active) {
          setPasswordRecoveryError(recoveryError.message || 'Le lien de récupération est invalide ou expiré.');
        }
      }
    };

    if (Platform.OS === 'web' && typeof window !== 'undefined') {
      processAuthUrl(window.location.href);
      return () => { active = false; };
    }

    const subscription = Linking.addEventListener('url', ({ url }) => {
      processAuthUrl(url);
    });
    Linking.getInitialURL().then((url) => {
      if (url) return processAuthUrl(url);
      return undefined;
    }).catch((recoveryError) => {
      if (active) setPasswordRecoveryError(recoveryError.message || 'Impossible de lire le lien de récupération.');
    });
    return () => {
      active = false;
      subscription.remove();
    };
  }, []);

  useEffect(() => {
    let active = true;

    const resolveSession = async (session) => {
      if (!session?.user) {
        if (active) {
          setProfile(null);
          setError(null);
          setLoading(false);
        }
        return;
      }

      try {
        const prof = await loadActiveProfile(session.user.id);
        if (active) {
          setProfile(prof);
          setError(null);
        }
      } catch (authError) {
        if (active) {
          setProfile(null);
          setError(authError);
        }
      } finally {
        if (active) setLoading(false);
      }
    };

    const { data: { subscription } } = supabase.auth.onAuthStateChange((event, session) => {
      if (event === 'SIGNED_IN') {
        Promise.resolve()
          .then(() => supabase.rpc('log_auth_event', { event_name: 'login' }))
          .then(({ error: auditError }) => {
            if (active && auditError) setError(auditError);
          })
          .catch((auditError) => {
            if (active) setError(auditError);
          });
      }
      if (event === 'PASSWORD_RECOVERY') {
        setPasswordRecovery(true);
        setPasswordRecoveryError('');
      }
      if (event === 'SIGNED_OUT') {
        setPasswordRecovery(false);
        setPasswordRecoveryError('');
      }
      setLoading(true);
      Promise.resolve().then(() => resolveSession(session));
    });

    supabase.auth.getSession()
      .then(({ data, error: sessionError }) => {
        if (sessionError) throw sessionError;
        return resolveSession(data.session);
      })
      .catch((sessionError) => {
        if (active) {
          setProfile(null);
          setError(sessionError);
          setLoading(false);
        }
      });

    return () => {
      active = false;
      subscription.unsubscribe();
    };
  }, [loadActiveProfile]);

  useEffect(() => {
    let active = true;
    setTenantManagements([]);
    if (profile?.role !== 'tenant') return () => { active = false; };

    supabase
      .from('tenants')
      .select('management_permissions, properties(owner_id)')
      .eq('user_id', profile.id)
      .eq('is_active', true)
      .then(({ data, error: managementError }) => {
        if (!active) return;
        if (managementError) throw managementError;
        const scopes = (data || []).map((membership) => {
          const property = Array.isArray(membership.properties)
            ? membership.properties[0]
            : membership.properties;
          return {
            owner_id: property?.owner_id,
            permissions: membership.management_permissions || [],
          };
        }).filter((scope) => scope.owner_id);
        setTenantManagements(scopes);
        setError(null);
      })
      .catch((managementError) => {
        if (active) setError(managementError);
      });

    return () => { active = false; };
  }, [profile]);

  const canManage = useCallback((permission) => {
    if (profile?.role === 'owner') return true;
    return profile?.role === 'tenant' &&
      tenantManagements.some((scope) => scope.permissions.includes(permission));
  }, [profile, tenantManagements]);
  const managedOwnerIds = [...new Set(tenantManagements.map((scope) => scope.owner_id))];
  const ownerId = profile?.role === 'owner' ? profile.id : null;
  const resolveOwnerId = useCallback((permission, requestedOwnerId) => {
    if (profile?.role === 'owner') return profile.id;
    if (profile?.role !== 'tenant') throw new Error('Accès réservé au propriétaire ou au locataire autorisé.');
    const scopes = tenantManagements.filter((scope) => scope.permissions.includes(permission));
    if (requestedOwnerId && scopes.some((scope) => scope.owner_id === requestedOwnerId)) return requestedOwnerId;
    if (!requestedOwnerId && scopes.length === 1) return scopes[0].owner_id;
    if (!scopes.length) throw new Error('Le propriétaire ne vous a pas attribué ce droit.');
    throw new Error('Sélectionnez le propriétaire concerné.');
  }, [profile, tenantManagements]);

  const completePasswordRecovery = useCallback(async (password, profileUpdates) => {
    const { data, error: err } = await supabase.auth.updateUser({ password });
    if (err) throw err;
    if (!data.user) throw new Error('Supabase n’a pas confirmé le changement du mot de passe.');
    if (profileUpdates) {
      const { error: profileError } = await supabase
        .from('profiles')
        .update(profileUpdates)
        .eq('id', data.user.id);
      if (profileError) throw profileError;
    }
    setPasswordRecoveryError('');
    const prof = await loadActiveProfile(data.user.id);
    setProfile(prof);
    setError(null);
    return data;
  }, [loadActiveProfile]);

  const finishPasswordRecovery = useCallback(() => {
    setPasswordRecovery(false);
    setInvitationSetup(false);
    setPasswordRecoveryError('');
  }, []);

  const signUp = useCallback(async (email, password, fullName, phone) => {
    const { data, error: err } = await supabase.auth.signUp({
      email,
      password,
      options: {
        data: { full_name: fullName, phone: phone || null },
        emailRedirectTo: authRedirectTo(),
      },
    });
    if (err) throw err;
    if (data.session) {
      const prof = await loadActiveProfile(data.session.user.id);
      setProfile(prof);
      setError(null);
    }
    return data;
  }, [loadActiveProfile]);

  const signIn = useCallback(async (email, password) => {
    const { data, error: err } = await supabase.auth.signInWithPassword({ email, password });
    if (err) throw err;
    if (!data.session) throw new Error('Supabase n’a pas établi de session. Vérifiez le compte et la confirmation de l’adresse e-mail.');
    const prof = await loadActiveProfile(data.session.user.id);
    setProfile(prof);
    setError(null);
    return data;
  }, [loadActiveProfile]);

  const signInWithProvider = useCallback(async (provider) => {
    if (!['google', 'apple'].includes(provider)) throw new Error('Fournisseur de connexion non pris en charge.');
    const redirectTo = authRedirectTo();
    const { data, error: oauthError } = await supabase.auth.signInWithOAuth({
      provider,
      options: {
        redirectTo,
        skipBrowserRedirect: Platform.OS !== 'web',
      },
    });
    if (oauthError) throw oauthError;
    if (Platform.OS === 'web') return data;
    if (!data.url) throw new Error('Supabase n’a pas fourni l’URL de connexion.');

    const result = await WebBrowser.openAuthSessionAsync(data.url, redirectTo);
    if (result.type === 'cancel' || result.type === 'dismiss') {
      throw new Error('Connexion annulée.');
    }
    if (result.type !== 'success' || !result.url) {
      throw new Error('La connexion avec le fournisseur n’a pas abouti.');
    }

    const callback = new URL(result.url);
    const params = new URLSearchParams(callback.search);
    new URLSearchParams(callback.hash.replace(/^#/, '')).forEach((value, key) => params.set(key, value));
    const providerError = params.get('error_description') || params.get('error');
    if (providerError) throw new Error(providerError);

    let sessionData;
    let sessionError;
    const code = params.get('code');
    if (code) {
      ({ data: sessionData, error: sessionError } = await supabase.auth.exchangeCodeForSession(code));
    } else {
      const accessToken = params.get('access_token');
      const refreshToken = params.get('refresh_token');
      if (!accessToken || !refreshToken) throw new Error('Le fournisseur n’a pas retourné de session valide.');
      ({ data: sessionData, error: sessionError } = await supabase.auth.setSession({
        access_token: accessToken,
        refresh_token: refreshToken,
      }));
    }
    if (sessionError) throw sessionError;
    if (!sessionData?.user) throw new Error('Supabase n’a pas confirmé la connexion.');
    const prof = await loadActiveProfile(sessionData.user.id);
    setProfile(prof);
    setError(null);
    return sessionData;
  }, [loadActiveProfile]);

  const signOut = useCallback(async () => {
    const { error: auditError } = await supabase.rpc('log_auth_event', { event_name: 'logout' });
    const { error: err } = await supabase.auth.signOut();
    if (err) throw err;
    setProfile(null);
    if (auditError) throw auditError;
  }, []);

  const updateProfile = useCallback(async (updates) => {
    if (!profile) throw new Error('Non connecté');
    const { data, error: err } = await supabase
      .from('profiles')
      .update(updates)
      .eq('id', profile.id)
      .select()
      .single();
    if (err) throw err;
    setProfile(data);
    return data;
  }, [profile]);

  // ---------- PROPERTIES ----------
  const fetchProperties = useCallback(async () => {
    let query = supabase.from('properties').select('*').order('unit');
    const hasManagementAccess = [
      'properties_tenants',
      'leases_dues',
      'payments',
      'expenses_reports',
      'maintenance',
      'announcements_messages',
    ].some(canManage);
    if (profile?.role === 'tenant' && !hasManagementAccess) {
      query = query.eq('tenant_id', profile.id);
    }
    const { data, error } = await query;
    if (error) throw error;
    return data || [];
  }, [profile, canManage]);

  const addProperty = useCallback(async (property) => {
    if (!profile || !canManage('properties_tenants')) throw new Error('Accès refusé');
    const propertyOwnerId = resolveOwnerId('properties_tenants', property.owner_id);
    const { data, error } = await supabase
      .from('properties')
      .insert({ ...property, owner_id: propertyOwnerId })
      .select()
      .single();
    if (error) throw error;
    return data;
  }, [profile, canManage, resolveOwnerId]);

  const updateProperty = useCallback(async (id, updates) => {
    if (!profile || !canManage('properties_tenants')) throw new Error('Accès refusé');
    const { data, error } = await supabase
      .from('properties')
      .update({ ...updates, updated_at: new Date().toISOString() })
      .eq('id', id)
      .select()
      .single();
    if (error) throw error;
    return data;
  }, [profile, canManage]);

  const removeProperty = useCallback(async (id) => {
    if (!profile || !canManage('properties_tenants')) throw new Error('Accès refusé');
    const { error } = await supabase.from('properties').delete().eq('id', id);
    if (error) throw error;
  }, [profile, canManage]);

  // ---------- TENANTS ----------
  const fetchTenants = useCallback(async () => {
    if (!profile || (
      !canManage('properties_tenants') &&
      !canManage('leases_dues') &&
      !canManage('payments') &&
      !canManage('maintenance') &&
      !canManage('announcements_messages')
    )) throw new Error('Accès refusé');
    const { data, error } = await supabase
      .from('tenants')
      .select('*, properties(*)')
      .order('full_name');
    if (error) throw error;
    return data || [];
  }, [profile, canManage]);

  const fetchCommunicationContacts = useCallback(async () => {
    if (!profile || !canManage('announcements_messages')) throw new Error('Accès refusé');
    return fetchTenants();
  }, [profile, canManage, fetchTenants]);

  const addTenant = useCallback(async (tenant) => {
    if (!profile || !canManage('properties_tenants')) throw new Error('Accès refusé');
    const { data, error } = await supabase.functions.invoke('invite-tenant', {
      body: { ...tenant, redirect_to: authRedirectTo() },
    });
    if (error) throw await getFunctionError(error, 'La création du lien d’invitation');
    if (!data?.tenant || !data?.invite_url) throw new Error('Supabase n’a pas retourné le lien d’invitation.');
    return data;
  }, [profile, canManage]);

  const updateTenantPermissions = useCallback(async (tenantId, permissions) => {
    if (!profile || profile.role !== 'owner') throw new Error('Seul le propriétaire peut attribuer les droits.');
    const allowed = new Set([
      'properties_tenants',
      'leases_dues',
      'payments',
      'expenses_reports',
      'maintenance',
      'announcements_messages',
    ]);
    if (!Array.isArray(permissions) || permissions.some((permission) => !allowed.has(permission))) {
      throw new Error('La liste de droits contient une valeur invalide.');
    }
    const { data, error } = await supabase
      .from('tenants')
      .update({ management_permissions: [...new Set(permissions)], updated_at: new Date().toISOString() })
      .eq('id', tenantId)
      .select('id, management_permissions')
      .single();
    if (error) throw error;
    return data;
  }, [profile]);

  const updateTenant = useCallback(async (tenantId, updates) => {
    if (!profile || !canManage('properties_tenants')) throw new Error('Accès refusé');
    const fullName = String(updates.full_name || '').trim();
    const phone = String(updates.phone || '').trim();
    const day = Number(updates.day);
    if (!fullName || !Number.isInteger(day) || day < 1 || day > 28) {
      throw new Error('Vérifiez le nom complet et le jour d’échéance (1 à 28).');
    }
    const { data, error } = await supabase.rpc('manage_owner_tenant', {
      target_tenant_id: tenantId,
      new_full_name: fullName,
      new_phone: phone || null,
      new_day: day,
      target_property_id: updates.property_id || null,
      archive_tenant: updates.is_active === false,
    });
    if (error) throw error;
    return data;
  }, [profile, canManage]);

  const fetchTenantOwnerContact = useCallback(async () => {
    if (!profile || profile.role !== 'tenant') throw new Error('Accès réservé aux locataires');
    const { data, error } = await supabase.rpc('get_tenant_owner_contact');
    if (error) throw error;
    return data?.[0] || null;
  }, [profile]);

  const fetchProfessionalProfiles = useCallback(async () => {
    if (!profile) throw new Error('Connectez-vous pour consulter l’annuaire professionnel.');
    const { data, error } = await supabase.rpc('get_public_professional_profiles');
    if (error) throw error;
    return Promise.all((data || []).map(async (owner) => {
      if (!owner.business_logo_path) return { ...owner, business_logo_url: null };
      const { data: logo, error: logoError } = await supabase
        .storage
        .from('professional-logos')
        .createSignedUrl(owner.business_logo_path, 3600);
      if (logoError) throw logoError;
      return { ...owner, business_logo_url: logo.signedUrl };
    }));
  }, [profile]);

  const startOwnerConversation = useCallback(async () => {
    if (!profile || profile.role !== 'tenant') throw new Error('Accès réservé aux locataires');
    const { data, error } = await supabase.rpc('get_or_create_owner_conversation');
    if (error) throw error;
    if (!data) throw new Error('Impossible de créer la conversation avec le propriétaire.');
    return data;
  }, [profile]);

  const startTenantConversation = useCallback(async (tenantUserId) => {
    if (!profile || !canManage('announcements_messages')) throw new Error('Accès refusé');
    const { data, error } = await supabase.rpc('get_or_create_tenant_conversation', {
      target_tenant_id: tenantUserId,
    });
    if (error) throw error;
    if (!data) throw new Error('Impossible de créer la conversation avec le locataire.');
    return data;
  }, [profile, canManage]);

  const startAdminOwnerConversation = useCallback(async (ownerId) => {
    if (!profile || profile.role !== 'admin') throw new Error('Accès réservé aux administrateurs');
    const { data, error } = await supabase.rpc('admin_get_or_create_owner_conversation', {
      target_owner_id: ownerId,
    });
    if (error) throw error;
    if (!data) throw new Error('Impossible de créer la conversation avec le propriétaire.');
    return data;
  }, [profile]);

  const canAccessConversation = useCallback(async (conversationId) => {
    const { data, error } = await supabase
      .from('conversations')
      .select('id')
      .eq('id', conversationId)
      .maybeSingle();
    if (error) throw error;
    return !!data;
  }, []);

  const fetchAdminAccounts = useCallback(async () => {
    if (!profile || profile.role !== 'admin') throw new Error('Accès réservé aux administrateurs');
    const { data, error } = await supabase.functions.invoke('admin-accounts', {
      body: { action: 'list' },
    });
    if (error) throw await getFunctionError(error, 'Le chargement des comptes');
    if (data?.error) throw new Error(data.error);
    return data?.users || [];
  }, [profile]);

  const updateAdminAccount = useCallback(async (userId, updates) => {
    if (!profile || profile.role !== 'admin') throw new Error('Accès réservé aux administrateurs');
    const { data, error } = await supabase.functions.invoke('admin-accounts', {
      body: { action: 'update', user_id: userId, ...updates },
    });
    if (error) throw error;
    if (data?.error) throw new Error(data.error);
    if (!data?.user) throw new Error('La mise à jour du compte n’a pas abouti.');
    return data.user;
  }, [profile]);

  const deleteAdminAccount = useCallback(async (userId, confirmationEmail) => {
    if (!profile || profile.role !== 'admin') throw new Error('Accès réservé aux administrateurs');
    const { data, error } = await supabase.functions.invoke('admin-accounts', {
      body: { action: 'delete', user_id: userId, confirm_email: confirmationEmail },
    });
    if (error) throw await getFunctionError(error, 'La suppression du compte');
    if (data?.error) throw new Error(data.error);
    if (!data?.user) throw new Error('Le compte n’a pas été anonymisé.');
    return data;
  }, [profile]);

  const fetchUserActivity = useCallback(async (limit = 100) => {
    if (!profile || profile.role !== 'admin') throw new Error('Accès réservé aux administrateurs');
    const { data, error } = await supabase
      .from('user_activity')
      .select('id, action, entity_type, entity_id, created_at, actor:profiles(full_name, email)')
      .order('created_at', { ascending: false })
      .limit(Math.min(Math.max(Number(limit) || 100, 1), 200));
    if (error) throw error;
    return data || [];
  }, [profile]);

  const fetchSubscriptions = useCallback(async () => {
    if (!profile || !['owner', 'admin'].includes(profile.role)) throw new Error('Accès refusé');
    const subscriptions = [];
    const pageSize = 500;
    for (let offset = 0; ; offset += pageSize) {
      const { data, error } = await supabase
        .from('subscriptions')
        .select('*, subscription_plans(name, price, billing_interval), owner:profiles(full_name, email, phone, is_active, deleted_at)')
        .order('created_at', { ascending: false })
        .order('id')
        .range(offset, offset + pageSize - 1);
      if (error) throw error;
      subscriptions.push(...(data || []));
      if (!data || data.length < pageSize) break;
    }
    return subscriptions;
  }, [profile]);

  const fetchSubscriptionInvoices = useCallback(async () => {
    if (!profile || !['owner', 'admin'].includes(profile.role)) throw new Error('Accès refusé');
    const invoices = [];
    const pageSize = 500;
    for (let offset = 0; ; offset += pageSize) {
      const { data, error } = await supabase
        .from('subscription_invoices')
        .select('*, subscription_plans(name), owner:profiles(full_name, email)')
        .order('created_at', { ascending: false })
        .order('id')
        .range(offset, offset + pageSize - 1);
      if (error) throw error;
      invoices.push(...(data || []));
      if (!data || data.length < pageSize) break;
    }
    return invoices;
  }, [profile]);

  const fetchActiveSubscriptionPlans = useCallback(async () => {
    if (!profile || profile.role !== 'owner') throw new Error('Accès réservé aux propriétaires');
    const { data, error } = await supabase
      .from('subscription_plans')
      .select('*')
      .eq('is_active', true)
      .order('sort_order')
      .order('name');
    if (error) throw error;
    return data || [];
  }, [profile]);

  // ---------- ADMIN SETTINGS ----------
  const fetchAppSettings = useCallback(async () => {
    if (!profile || profile.role !== 'admin') throw new Error('Accès réservé aux administrateurs');
    const { data, error } = await supabase
      .from('app_settings')
      .select('*')
      .eq('singleton', true)
      .single();
    if (error) throw error;
    return data;
  }, [profile]);

  const saveAppSettings = useCallback(async (updates) => {
    if (!profile || profile.role !== 'admin') throw new Error('Accès réservé aux administrateurs');
    const { data, error } = await supabase
      .from('app_settings')
      .update({ ...updates, updated_by: profile.id, updated_at: new Date().toISOString() })
      .eq('singleton', true)
      .select()
      .single();
    if (error) throw error;
    applyFormattingSettings(data);
    setAppSettings(data);
    setAppSettingsError(null);
    return data;
  }, [profile]);

  const fetchSubscriptionPlans = useCallback(async () => {
    if (!profile || profile.role !== 'admin') throw new Error('Accès réservé aux administrateurs');
    const { data, error } = await supabase
      .from('subscription_plans')
      .select('*')
      .order('sort_order')
      .order('name');
    if (error) throw error;
    return data || [];
  }, [profile]);

  const addSubscriptionPlan = useCallback(async (plan) => {
    if (!profile || profile.role !== 'admin') throw new Error('Accès réservé aux administrateurs');
    const { data, error } = await supabase
      .from('subscription_plans')
      .insert(plan)
      .select()
      .single();
    if (error) throw error;
    return data;
  }, [profile]);

  const setSubscriptionPlanActive = useCallback(async (id, active) => {
    if (!profile || profile.role !== 'admin') throw new Error('Accès réservé aux administrateurs');
    const { data, error } = await supabase
      .from('subscription_plans')
      .update({ is_active: active, updated_at: new Date().toISOString() })
      .eq('id', id)
      .select()
      .single();
    if (error) throw error;
    return data;
  }, [profile]);

  // ---------- LEASES ----------
  const fetchLeases = useCallback(async () => {
    let query = supabase.from('leases').select('*, properties(*), tenants:profiles(full_name)');
    if (profile?.role === 'tenant' && !canManage('leases_dues')) {
      query = query.eq('tenant_id', profile.id);
    }
    const { data, error } = await query.order('created_at', { ascending: false });
    if (error) throw error;
    return data || [];
  }, [profile, canManage]);

  const addLease = useCallback(async (lease) => {
    if (!profile || !canManage('leases_dues')) throw new Error('Accès refusé');
    const { data, error } = await supabase
      .from('leases')
      .insert({ ...lease, status: 'active' })
      .select()
      .single();
    if (error) throw error;
    return data;
  }, [profile, canManage]);

  const updateLease = useCallback(async (leaseId, updates) => {
    if (!profile || !canManage('leases_dues')) throw new Error('Accès refusé');
    const allowedUpdates = {};
    if (updates.status !== undefined) allowedUpdates.status = updates.status;
    if (updates.end_date !== undefined) allowedUpdates.end_date = updates.end_date;
    if (!Object.keys(allowedUpdates).length) throw new Error('Aucune modification de bail à enregistrer.');
    const { data, error } = await supabase
      .from('leases')
      .update({ ...allowedUpdates, updated_at: new Date().toISOString() })
      .eq('id', leaseId)
      .select()
      .single();
    if (error) throw error;
    return data;
  }, [profile, canManage]);

  const renewLease = useCallback(async (leaseId, renewal) => {
    if (!profile || !canManage('leases_dues')) throw new Error('Accès refusé');
    const { data, error } = await supabase.rpc('renew_owner_lease', {
      target_lease_id: leaseId,
      renewal_start_date: renewal.start_date,
      renewal_end_date: renewal.end_date || null,
      renewal_monthly_rent: renewal.monthly_rent,
      renewal_due_day: renewal.due_day,
    });
    if (error) throw error;
    return data;
  }, [profile, canManage]);

  const uploadLeaseDocument = useCallback(async (leaseId, asset) => {
    if (!profile || !canManage('leases_dues')) throw new Error('Accès refusé');
    const mimeType = asset?.mimeType;
    if (!['application/pdf', 'image/jpeg', 'image/png'].includes(mimeType)) {
      throw new Error('Choisissez un fichier PDF, JPEG ou PNG.');
    }
    if (asset.size && asset.size > 10485760) throw new Error('Le document doit peser au maximum 10 Mo.');

    const { data: lease, error: leaseError } = await supabase
      .from('leases')
      .select('id, document_path, properties(owner_id)')
      .eq('id', leaseId)
      .single();
    if (leaseError) throw leaseError;
    const ownerId = lease.properties?.owner_id;
    if (!ownerId) throw new Error('Le propriétaire du logement est introuvable.');

    const response = await fetch(asset.uri);
    if (!response.ok) throw new Error('Impossible de lire le document sélectionné.');
    const file = await response.arrayBuffer();
    if (file.byteLength > 10485760) throw new Error('Le document doit peser au maximum 10 Mo.');
    const extension = mimeType === 'application/pdf' ? 'pdf' : mimeType.split('/')[1];
    const safeName = String(asset.name || 'document')
      .replace(/\.[^.]+$/, '')
      .replace(/[^a-zA-Z0-9._-]/g, '_')
      .slice(-80) || 'document';
    const path = `${ownerId}/${leaseId}/${Date.now()}-${safeName}.${extension}`;
    const { error: uploadError } = await supabase.storage
      .from('lease-documents')
      .upload(path, file, { contentType: mimeType, upsert: false });
    if (uploadError) throw uploadError;

    const { error: updateError } = await supabase
      .from('leases')
      .update({ document_path: path, updated_at: new Date().toISOString() })
      .eq('id', leaseId);
    if (updateError) {
      const { error: cleanupError } = await supabase.storage.from('lease-documents').remove([path]);
      if (cleanupError) {
        throw new Error(`${updateError.message} Le fichier importé n’a pas pu être supprimé : ${cleanupError.message}`);
      }
      throw updateError;
    }
    let cleanupWarning = '';
    if (lease.document_path && lease.document_path !== path) {
      const { error: removeError } = await supabase.storage.from('lease-documents').remove([lease.document_path]);
      if (removeError) cleanupWarning = removeError.message;
    }
    return { path, cleanupWarning };
  }, [profile, canManage]);

  const getLeaseDocumentUrl = useCallback(async (path) => {
    if (!profile || !path) throw new Error('Document de bail indisponible.');
    const { data, error } = await supabase.storage.from('lease-documents').createSignedUrl(path, 3600);
    if (error) throw error;
    return data.signedUrl;
  }, [profile]);

  // ---------- DUES ----------
  const fetchDues = useCallback(async () => {
    let query = supabase.from('dues').select('*, properties(unit), tenants:profiles(full_name)').order('due_date');
    if (profile?.role === 'tenant' && !canManage('leases_dues') && !canManage('payments')) {
      query = query.eq('tenant_id', profile.id);
    }
    const { data, error } = await query;
    if (error) throw error;
    return data || [];
  }, [profile, canManage]);

  const addDue = useCallback(async (due) => {
    if (!profile || !canManage('leases_dues')) throw new Error('Accès refusé');
    if (!TYPES.includes(due.type)) throw new Error('Type invalide');
    const { data, error } = await supabase
      .from('dues')
      .insert({ ...due, paid: 0, status: 'pending' })
      .select()
      .single();
    if (error) throw error;
    return data;
  }, [profile, canManage]);

  const updateDue = useCallback(async (id, updates) => {
    if (!profile || !canManage('leases_dues')) throw new Error('Accès refusé');
    const { data, error } = await supabase
      .from('dues')
      .update({ ...updates, updated_at: new Date().toISOString(), status: st(updates) })
      .eq('id', id)
      .select()
      .single();
    if (error) throw error;
    return data;
  }, [profile, canManage]);

  const genMonthlyDues = useCallback(async () => {
    if (!profile || !canManage('leases_dues')) throw new Error('Accès refusé');
    const { data, error } = await supabase.rpc('generate_monthly_rent_dues');
    if (error) throw error;
    return Number(data || 0);
  }, [profile, canManage]);

  // ---------- PAYMENTS ----------
  const fetchPayments = useCallback(async () => {
    let query = supabase.from('payments').select('*, dues(*), tenants:profiles(full_name)').order('paid_at', { ascending: false });
    if (profile?.role === 'tenant' && !canManage('payments')) {
      query = query.eq('tenant_id', profile.id);
    }
    const { data, error } = await query;
    if (error) throw error;
    return data || [];
  }, [profile, canManage]);

  const addPayment = useCallback(async (payment) => {
    if (!profile || (profile.role === 'tenant' && !canManage('payments')) ||
      !['owner', 'tenant'].includes(profile.role)) throw new Error('Accès refusé');
    if (['feda_pay', 'cinet_pay'].includes(payment.mode)) {
      throw new Error('Les paiements FedaPay et CinetPay doivent être confirmés côté serveur.');
    }
    const { data, error } = await supabase
      .from('payments')
      .insert({ ...payment, paid_at: new Date().toISOString() })
      .select()
      .single();
    if (error) throw error;
    return data;
  }, [profile, canManage]);

  // ---------- MAINTENANCE ----------
  const fetchMaintenance = useCallback(async () => {
    let query = supabase.from('maintenance_requests').select('*, properties(*), tenants:profiles(full_name)').order('created_at', { ascending: false });
    if (profile?.role === 'tenant' && !canManage('maintenance')) {
      query = query.eq('tenant_id', profile.id);
    }
    const { data, error } = await query;
    if (error) throw error;
    return data || [];
  }, [profile, canManage]);

  const addMaintenance = useCallback(async (req) => {
    if (!profile) throw new Error('Connectez-vous pour créer une demande.');
    if (profile.role === 'tenant' && !canManage('maintenance') && req.tenant_id !== profile.id) {
      throw new Error('Accès refusé');
    }
    if (profile?.role === 'tenant') {
      req = { ...req, tenant_id: req.tenant_id || profile.id };
    }
    const { data, error } = await supabase
      .from('maintenance_requests')
      .insert({ ...req })
      .select()
      .single();
    if (error) throw error;
    return data;
  }, [profile, canManage]);

  const updateMaintenance = useCallback(async (id, updates) => {
    if (!profile || !canManage('maintenance')) throw new Error('Accès refusé');
    const { data, error } = await supabase
      .from('maintenance_requests')
      .update({ ...updates, updated_at: new Date().toISOString() })
      .eq('id', id)
      .select()
      .single();
    if (error) throw error;
    return data;
  }, [profile, canManage]);

  // ---------- EXPENSES ----------
  const fetchExpenses = useCallback(async () => {
    if (!profile || !canManage('expenses_reports')) throw new Error('Accès refusé');
    const { data, error } = await supabase
      .from('expenses')
      .select('*, properties(unit)')
      .order('date', { ascending: false });
    if (error) throw error;
    return data || [];
  }, [profile, canManage]);

  const addExpense = useCallback(async (expense) => {
    if (!profile || !canManage('expenses_reports')) throw new Error('Accès refusé');
    if (profile.role === 'tenant' && !expense.property_id) {
      throw new Error('Sélectionnez le logement concerné par cette dépense.');
    }
    const { data, error } = await supabase
      .from('expenses')
      .insert({ ...expense, created_by: profile.id })
      .select()
      .single();
    if (error) throw error;
    return data;
  }, [profile, canManage]);

  // ---------- ANNOUNCEMENTS ----------
  const fetchAnnouncements = useCallback(async () => {
    if (!profile) return [];
    const audiences = profile.role === 'owner'
      ? 'target_role.eq.all,target_role.eq.owner,target_role.eq.tenant'
      : `target_role.eq.all,target_role.eq.${profile.role}`;
    const { data, error } = await supabase
      .from('announcements')
      .select('*')
      .or(audiences)
      .order('is_pinned', { ascending: false })
      .order('created_at', { ascending: false });
    if (error) throw error;
    return data || [];
  }, [profile]);

  const addAnnouncement = useCallback(async (announcement) => {
    if (!profile || !canManage('announcements_messages')) throw new Error('Accès refusé');
    const announcementOwnerId = resolveOwnerId('announcements_messages', announcement.owner_id);
    const { data, error } = await supabase
      .from('announcements')
      .insert({ ...announcement, author_id: profile.id, owner_id: announcementOwnerId })
      .select()
      .single();
    if (error) throw error;
    return data;
  }, [profile, canManage, resolveOwnerId]);

  const setAnnouncementPinned = useCallback(async (id, isPinned) => {
    if (!profile || !canManage('announcements_messages')) throw new Error('Accès refusé');
    const { data, error } = await supabase
      .from('announcements')
      .update({ is_pinned: isPinned })
      .eq('id', id)
      .select()
      .single();
    if (error) throw error;
    return data;
  }, [profile, canManage]);

  // ---------- MESSAGES / CONVERSATIONS ----------
  const fetchConversations = useCallback(async () => {
    if (!profile) return [];
    const { data, error } = await supabase
      .from('conversations')
      .select('*, participant_a_profile:profiles!conversations_participant_a_fkey(full_name), participant_b_profile:profiles!conversations_participant_b_fkey(full_name)')
      .or(`participant_a.eq.${profile.id},participant_b.eq.${profile.id}`)
      .order('updated_at', { ascending: false });
    if (error) throw error;
    return data || [];
  }, [profile]);

  const fetchMessages = useCallback(async (conversationId) => {
    const { data, error } = await supabase
      .from('messages')
      .select('*, sender:profiles(full_name, role)')
      .eq('conversation_id', conversationId)
      .order('created_at', { ascending: true });
    if (error) throw error;
    return data || [];
  }, []);

  const sendMessage = useCallback(async (conversationId, text, receiverId, paymentId) => {
    if (!profile) throw new Error('Non connecté');
    const { data, error } = await supabase
      .from('messages')
      .insert({
        conversation_id: conversationId,
        sender_id: profile.id,
        receiver_id,
        text,
        payment_id: paymentId || null,
      })
      .select()
      .single();
    if (error) throw error;
    return data;
  }, [profile]);

  const markConversationRead = useCallback(async (conversationId) => {
    if (!profile) return;
    const { error } = await supabase
      .from('messages')
      .update({ is_read: true })
      .eq('conversation_id', conversationId)
      .neq('sender_id', profile.id);
    if (error) throw error;
  }, [profile]);

  // ---------- DASHBOARD STATS ----------
  const fetchDashboardStats = useCallback(async () => {
    if (!profile) return null;
    if (profile.role === 'admin') {
      const { data, error } = await supabase.rpc('get_admin_dashboard_stats');
      if (error) throw error;
      if (!data) throw new Error('Les statistiques administrateur sont indisponibles.');
      return data;
    }
    const reportOwnerIds = profile.role === 'owner'
      ? [profile.id]
      : [...new Set(tenantManagements
        .filter((scope) => scope.permissions.includes('expenses_reports'))
        .map((scope) => scope.owner_id))];
    if (!reportOwnerIds.length) return null;

    const results = await Promise.all(reportOwnerIds.map(async (targetOwnerId) => {
      const { data, error } = await supabase.rpc('get_owner_dashboard_stats', {
        target_owner_id: targetOwnerId,
      });
      if (error) throw error;
      if (!data) throw new Error('Les statistiques de gestion sont indisponibles.');
      return data;
    }));
    const totals = ['collected', 'expected', 'late', 'vacant', 'tenantsCount', 'propertiesCount', 'maintenanceOpen', 'expensesTotal']
      .reduce((summary, key) => {
        summary[key] = results.reduce((sum, result) => sum + Number(result[key] || 0), 0);
        return summary;
      }, {});
    return {
      ...totals,
      periodStart: results[0].periodStart,
      net: totals.collected - totals.expensesTotal,
    };
  }, [profile, tenantManagements]);

  const value = {
    profile,
    loading,
    error,
    passwordRecovery,
    invitationSetup,
    passwordRecoveryError,
    appSettings,
    appSettingsError,
    setError,
    // Alias d'état pour rétrocompatibilité avec les écrans
    s: {
      profile,
      tenantManagements,
      ownerId,
      managedOwnerIds,
      permissions: [...new Set(tenantManagements.flatMap((scope) => scope.permissions))],
      loading,
      error,
      passwordRecovery,
      invitationSetup,
      passwordRecoveryError,
      appSettings,
      appSettingsError,
      isAuthenticated: !!profile,
      isOwner: profile?.role === 'owner',
      isAdmin: profile?.role === 'admin',
      isTenant: profile?.role === 'tenant',
      canManage,
      // Actions
      signUp,
      signIn,
      signInWithProvider,
      completePasswordRecovery,
      finishPasswordRecovery,
      signOut,
      updateProfile,
      fetchProperties,
      addProperty,
      updateProperty,
      removeProperty,
      fetchTenants,
      fetchCommunicationContacts,
      addTenant,
      updateTenant,
      updateTenantPermissions,
      fetchTenantOwnerContact,
      fetchProfessionalProfiles,
      startOwnerConversation,
      startTenantConversation,
      startAdminOwnerConversation,
      canAccessConversation,
      fetchAdminAccounts,
      updateAdminAccount,
      deleteAdminAccount,
      fetchUserActivity,
      fetchSubscriptions,
      fetchSubscriptionInvoices,
      fetchActiveSubscriptionPlans,
      fetchAppSettings,
      fetchPublicAppSettings,
      saveAppSettings,
      fetchSubscriptionPlans,
      addSubscriptionPlan,
      setSubscriptionPlanActive,
      fetchLeases,
      addLease,
      updateLease,
      renewLease,
      uploadLeaseDocument,
      getLeaseDocumentUrl,
      fetchDues,
      addDue,
      updateDue,
      genMonthlyDues,
      fetchPayments,
      addPayment,
      fetchMaintenance,
      addMaintenance,
      updateMaintenance,
      fetchExpenses,
      addExpense,
      fetchAnnouncements,
      addAnnouncement,
      setAnnouncementPinned,
      fetchConversations,
      fetchMessages,
      sendMessage,
      markConversationRead,
      fmt,
      st,
      iso,
      validDate,
      TYPES,
      fetchDashboardStats,
    },
    // Auth
    signUp,
    signIn,
    signInWithProvider,
    completePasswordRecovery,
    finishPasswordRecovery,
    signOut,
    updateProfile,
    isAuthenticated: !!profile,
    isOwner: profile?.role === 'owner',
    isAdmin: profile?.role === 'admin',
    isTenant: profile?.role === 'tenant',
    tenantManagements,
    ownerId,
    managedOwnerIds,
    permissions: [...new Set(tenantManagements.flatMap((scope) => scope.permissions))],
    canManage,
    // Properties
    fetchProperties,
    addProperty,
    updateProperty,
    removeProperty,
    // Tenants
    fetchTenants,
    fetchCommunicationContacts,
    addTenant,
    updateTenant,
    updateTenantPermissions,
    fetchTenantOwnerContact,
    fetchProfessionalProfiles,
    startOwnerConversation,
    startTenantConversation,
    startAdminOwnerConversation,
    canAccessConversation,
    fetchAdminAccounts,
    updateAdminAccount,
    deleteAdminAccount,
    fetchUserActivity,
    fetchSubscriptions,
    fetchSubscriptionInvoices,
    fetchActiveSubscriptionPlans,
    fetchAppSettings,
    fetchPublicAppSettings,
    saveAppSettings,
    fetchSubscriptionPlans,
    addSubscriptionPlan,
    setSubscriptionPlanActive,
    // Leases
    fetchLeases,
    addLease,
    updateLease,
    renewLease,
    uploadLeaseDocument,
    getLeaseDocumentUrl,
    // Dues
    fetchDues,
    addDue,
    updateDue,
    genMonthlyDues,
    // Payments
    fetchPayments,
    addPayment,
    // Maintenance
    fetchMaintenance,
    addMaintenance,
    updateMaintenance,
    // Expenses
    fetchExpenses,
    addExpense,
    // Announcements
    fetchAnnouncements,
    addAnnouncement,
    setAnnouncementPinned,
    // Messages
    fetchConversations,
    fetchMessages,
    sendMessage,
    markConversationRead,
    // Utils
    fmt,
    st,
    iso,
    validDate,
    TYPES,
    // Dashboard
    fetchDashboardStats,
  };

  return (
    <Ctx.Provider value={value}>
      {children}
    </Ctx.Provider>
  );
}
