import React, { useState, useEffect } from 'react';
import {
  View,
  Text,
  Image,
  Pressable,
  FlatList,
  ScrollView,
  Alert,
  Linking,
  KeyboardAvoidingView,
  Platform,
  Switch,
  ActivityIndicator,
  Share,
} from 'react-native';
import { FontAwesome5 } from '@expo/vector-icons';
import * as Print from 'expo-print';
import * as Sharing from 'expo-sharing';
import * as ImagePicker from 'expo-image-picker';
import * as DocumentPicker from 'expo-document-picker';
import * as Clipboard from 'expo-clipboard';
import { useStore, st, iso, validDate, fmt } from './store';
import { supabase } from './lib/supabase';
import {
  initiateRentPayment,
  verifyRentPayment,
  initiateSubscriptionPayment,
  verifySubscriptionPayment,
} from './services/payments';
import { c, Card, Btn, BrandMark, Chip, Tag, Field, Page, Row } from './ui';

const TYPES = ['Loyer', 'Électricité', 'Eau', 'Wifi', 'Autre'];
const TENANT_PERMISSIONS = [
  ['properties_tenants', 'Logements et locataires'],
  ['leases_dues', 'Baux et échéances'],
  ['payments', 'Paiements et reçus'],
  ['expenses_reports', 'Dépenses et rapports'],
  ['maintenance', 'Maintenance'],
  ['announcements_messages', 'Annonces et messages'],
];
const managedOwnersFor = (s, permission) => [...new Set(
  (s.tenantManagements || [])
    .filter((scope) => scope.permissions.includes(permission))
    .map((scope) => scope.owner_id),
)];
const currencyText = (settings) => ['XOF', 'XAF'].includes(settings?.currency) ? 'FCFA' : settings?.currency || 'FCFA';
const fmtXof = (amount) => `${new Intl.NumberFormat('fr-FR', { maximumFractionDigits: 0 }).format(Math.round(Number(amount) || 0))} FCFA`;
const PAY_MODES = [
  { key: 'mobile_money', label: 'Mobile Money' },
  { key: 'cash', label: 'Espèces' },
  { key: 'bank_transfer', label: 'Virement' },
  { key: 'feda_pay', label: 'FedaPay' },
  { key: 'cinet_pay', label: 'CinetPay' },
];

const openContact = async (phone, channel) => {
  const value = String(phone || '').trim();
  if (!value) {
    Alert.alert('Numéro manquant', 'Aucun numéro de téléphone n’est renseigné.');
    return;
  }
  if (channel === 'whatsapp' && !/^\+[1-9]\d{7,14}$/.test(value)) {
    Alert.alert('Format international requis', 'Enregistrez le numéro avec son indicatif international, par exemple +22890123456.');
    return;
  }
  const digits = value.replace(/\D/g, '');
  const url = channel === 'whatsapp' ? `https://wa.me/${digits}` : `tel:${value.replace(/[^\d+]/g, '')}`;
  try {
    await Linking.openURL(url);
  } catch (error) {
    Alert.alert('Contact indisponible', error.message || 'Impossible d’ouvrir cette application de contact.');
  }
};

const openEmail = async (email) => {
  const value = String(email || '').trim();
  if (!value) {
    Alert.alert('Adresse manquante', 'Aucune adresse e-mail n’est renseignée.');
    return;
  }
  try {
    await Linking.openURL(`mailto:${value}`);
  } catch (error) {
    Alert.alert('E-mail indisponible', error.message || 'Impossible d’ouvrir votre application de messagerie.');
  }
};

const shareDueReminder = async (tenant, due) => {
  const remaining = Math.max(Number(due.amount || 0) - Number(due.paid || 0), 0);
  const message = `Bonjour ${tenant?.full_name || due.tenants?.full_name || 'Locataire'}, votre échéance « ${due.type} » de ${fmt(remaining)} était due le ${due.due_date}. Merci de régulariser ou de contacter votre propriétaire.`;
  try {
    await Share.share({ title: 'Rappel d’échéance', message });
  } catch (error) {
    Alert.alert('Partage impossible', error.message || 'Impossible d’ouvrir le partage du rappel.');
  }
};

// ============================================
// SPLASH SCREEN (page de présentation)
// ============================================
export function Splash({ navigation }) {
  const { s } = useStore();
  const [autoLogin, setAutoLogin] = useState(false);
  const [logoFailed, setLogoFailed] = useState(false);

  useEffect(() => {
    const timer = setTimeout(() => {
      setAutoLogin(true);
    }, 2500);
    return () => clearTimeout(timer);
  }, []);

  useEffect(() => {
    if (!autoLogin || s.loading) return;
    if (s.passwordRecovery) {
      navigation.replace('ResetPassword');
    } else if (s.appSettings?.maintenance_mode && s.profile?.role !== 'admin') {
      navigation.replace('SiteMaintenance');
    } else if (s.profile) {
      navigation.replace('Tabs');
    } else {
      navigation.replace('Login');
    }
  }, [autoLogin, s.profile, s.appSettings, s.passwordRecovery, s.loading, navigation]);

  return (
    <View style={{ flex: 1, backgroundColor: c.bg, alignItems: 'center', justifyContent: 'center' }}>
      <View style={{ alignItems: 'center' }}>
        {s.appSettings?.logo_url && !logoFailed ? (
          <Image
            source={{ uri: s.appSettings.logo_url }}
            onError={() => setLogoFailed(true)}
            style={{ width: 104, height: 104, borderRadius: 24 }}
            resizeMode="contain"
          />
        ) : <BrandMark size={104} />}
        <Text style={{ fontSize: 36, fontWeight: '900', color: c.ink, letterSpacing: 1, marginTop: 18 }}>{s.appSettings?.site_name || 'AHOE'}</Text>
        <Text style={{ color: c.mute, marginTop: 8, fontSize: 14 }}>Votre gestion locative, simplement.</Text>
      </View>
      <View style={{ position: 'absolute', bottom: 40, alignItems: 'center', width: '100%' }}>
        <ActivityIndicator size="large" color={c.ink} style={{ marginBottom: 12 }} />
        <Text style={{ color: c.mute, fontSize: 12 }}>{s.loading ? 'Chargement...' : 'Bienvenue'}</Text>
      </View>
    </View>
  );
}

export function SiteMaintenance({ navigation }) {
  const { s } = useStore();
  return (
    <Page title="Maintenance en cours" sub={s.appSettings?.site_name || 'AHOE'}>
      <Card style={{ alignItems: 'center' }}>
        <BrandMark size={82} />
        <Text style={{ color: c.ink, fontSize: 18, fontWeight: '900', marginTop: 12, textAlign: 'center' }}>Le service sera bientôt de retour.</Text>
        <Text style={{ color: c.mute, marginTop: 8, textAlign: 'center' }}>L’accès est temporairement réservé à l’administration.</Text>
        {s.appSettings?.support_email ? <Text style={{ color: c.mute, marginTop: 10 }}>Support : {s.appSettings.support_email}</Text> : null}
        {s.appSettings?.support_phone ? (
          <Btn small kind="line" t={`Appeler le support · ${s.appSettings.support_phone}`} onPress={() => openContact(s.appSettings.support_phone, 'call')} />
        ) : null}
        <Btn t="Connexion administrateur" onPress={() => navigation.navigate('Login')} />
        {s.profile && s.profile.role !== 'admin' ? <Btn small kind="line" t="Se déconnecter" onPress={s.signOut} /> : null}
      </Card>
    </Page>
  );
}

const nameFor = (s, id) => {
  if (!id) return '—';
  const p = s.profile;
  if (p.id === id) return p.full_name || 'Utilisateur';
  return id;
};

const tenantLabel = (s, t) => (t?.full_name || t?.user_id || 'Inconnu') + (t?.property_id ? ' · ' : '');

const shareReceipt = async (p, t) => {
  try {
    const html = `
      <html><body style="font-family:Helvetica;padding:32px">
        <h1 style="color:#172338">Reçu de paiement</h1>
        <p><strong>N° :</strong> ${(p.id || '').slice(0, 8)}</p>
        <p><strong>Locataire :</strong> ${t?.full_name || '—'} — ${t?.property_id || '—'}</p>
        <p><strong>Objet :</strong> ${p.label || p.type || 'Paiement'}</p>
        <h2 style="color:#2563EB">${fmt(p.amount)}</h2>
        <p><strong>Mode :</strong> ${p.mode} ${p.reference ? '· Réf. ' + p.reference : ''}</p>
        <p><strong>Date :</strong> ${new Date(p.paid_at || p.at || Date.now()).toLocaleDateString('fr-FR')}</p>
        <p style="font-size:11;color:#667085;margin-top:24">AHOE — Reçu généré automatiquement</p>
      </body></html>
    `;
    const { uri } = await Print.printToFileAsync({ html });
    await Sharing.shareAsync(uri);
  } catch (error) {
    console.error('Impossible de générer le reçu.', error);
    Alert.alert('Reçu indisponible', 'Le PDF n’a pas pu être généré ou partagé.');
  }
};

// ============================================
// LOGIN
// ============================================
export function Login({ navigation }) {
  const { signIn, signInWithProvider } = useStore();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [loading, setLoading] = useState(false);
  const [loginError, setLoginError] = useState('');
  const [recoveryMessage, setRecoveryMessage] = useState('');
  const [recoveryLoading, setRecoveryLoading] = useState(false);
  const [oauthLoading, setOauthLoading] = useState('');

  const handleLogin = async () => {
    if (oauthLoading) return;
    setLoginError('');
    if (!email.trim() || !password) {
      setLoginError('Saisissez votre adresse e-mail et votre mot de passe.');
      return;
    }
    setLoading(true);
    try {
      const data = await signIn(email.trim(), password);
      if (!data.session) setLoginError('Connexion sans session. Vérifiez la configuration Auth du projet.');
    } catch (err) {
      setLoginError(err.message || 'Identifiants invalides.');
    } finally {
      setLoading(false);
    }
  };

  const handleProviderLogin = async (provider) => {
    if (loading || oauthLoading) return;
    setLoginError('');
    setOauthLoading(provider);
    try {
      await signInWithProvider(provider);
    } catch (err) {
      setLoginError(err.message || `Connexion ${provider} impossible.`);
    } finally {
      setOauthLoading('');
    }
  };

  const handleForgotPassword = async () => {
    setRecoveryMessage('');
    if (!email.trim()) {
      setRecoveryMessage('Saisissez votre adresse e-mail avant de demander un lien.');
      return;
    }
    setRecoveryLoading(true);
    try {
      const redirectTo = Platform.OS === 'web' && typeof window !== 'undefined'
        ? window.location.origin
        : 'ahoe://';
      const { error } = await supabase.auth.resetPasswordForEmail(email.trim(), {
        redirectTo,
      });
      if (error) throw error;
      setRecoveryMessage('Si un compte correspond à cette adresse, un lien de réinitialisation a été envoyé. Vérifiez aussi vos courriers indésirables.');
    } catch (err) {
      setRecoveryMessage(err.message || 'Impossible d’envoyer le lien de réinitialisation.');
    } finally {
      setRecoveryLoading(false);
    }
  };

  return (
    <KeyboardAvoidingView style={{ flex: 1, backgroundColor: c.bg }} behavior={Platform.OS === 'ios' ? 'padding' : undefined} keyboardVerticalOffset={Platform.OS === 'ios' ? 0 : 60}>
      <ScrollView contentContainerStyle={{ flexGrow: 1, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 24, paddingVertical: 32 }} keyboardShouldPersistTaps="handled">
        <View style={{ width: '100%', maxWidth: 440 }}>
          <View style={{ alignItems: 'center', marginBottom: 26 }}>
            <BrandMark size={68} />
            <Text style={{ fontSize: 30, fontWeight: '900', color: c.ink, letterSpacing: 1, marginTop: 12 }}>AHOE</Text>
            <Text style={{ color: c.mute, fontSize: 14, marginTop: 4 }}>Gestion locative, en toute simplicité</Text>
          </View>
          <Card>
            <Text style={{ color: c.ink, fontSize: 21, fontWeight: '800', marginBottom: 4 }}>Content de vous revoir</Text>
            <Text style={{ color: c.mute, fontSize: 14, marginBottom: 20 }}>Connectez-vous à votre espace.</Text>
            <Field label="Adresse e-mail" value={email} onChangeText={setEmail} keyboardType="email-address" autoCapitalize="none" autoCorrect={false} autoComplete="email" />
            <Field label="Mot de passe" value={password} onChangeText={setPassword} secureTextEntry autoComplete="current-password" />
            {loginError ? (
              <Text accessibilityRole="alert" style={{ color: c.coral, fontSize: 13, marginBottom: 12 }}>{loginError}</Text>
            ) : null}
            <Btn small kind="line" t={recoveryLoading ? 'Envoi en cours...' : 'Mot de passe oublié ?'} onPress={handleForgotPassword} style={{ alignSelf: 'flex-end', marginBottom: 8 }} />
            {recoveryMessage ? (
              <Text accessibilityRole="alert" style={{ color: recoveryMessage.startsWith('Si un compte') ? c.green : c.coral, fontSize: 13, marginBottom: 12 }}>{recoveryMessage}</Text>
            ) : null}
            {loading ? (
              <ActivityIndicator size="large" color={c.green} style={{ marginVertical: 12 }} />
            ) : (
              <Btn t="Se connecter" onPress={handleLogin} style={{ width: '100%' }} />
            )}
            <Text style={{ color: c.mute, fontSize: 13, textAlign: 'center', marginVertical: 14 }}>Ou continuer avec</Text>
            <View style={{ flexDirection: 'row', gap: 8 }}>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="Continuer avec Google"
                onPress={() => handleProviderLogin('google')}
                style={({ pressed }) => ({
                  flex: 1,
                  minHeight: 44,
                  flexDirection: 'row',
                  alignItems: 'center',
                  justifyContent: 'center',
                  gap: 8,
                  backgroundColor: c.card,
                  borderWidth: 1,
                  borderColor: c.line,
                  borderRadius: 12,
                  paddingHorizontal: 10,
                  opacity: pressed ? 0.78 : 1,
                })}
              >
                <FontAwesome5 name="google" brand size={17} color="#4285F4" />
                <Text style={{ color: c.ink, fontWeight: '700', fontSize: 13 }}>
                  {oauthLoading === 'google' ? 'Ouverture...' : 'Google'}
                </Text>
              </Pressable>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="Continuer avec Apple"
                onPress={() => handleProviderLogin('apple')}
                style={({ pressed }) => ({
                  flex: 1,
                  minHeight: 44,
                  flexDirection: 'row',
                  alignItems: 'center',
                  justifyContent: 'center',
                  gap: 8,
                  backgroundColor: c.card,
                  borderWidth: 1,
                  borderColor: c.line,
                  borderRadius: 12,
                  paddingHorizontal: 10,
                  opacity: pressed ? 0.78 : 1,
                })}
              >
                <FontAwesome5 name="apple" brand size={19} color="#000000" />
                <Text style={{ color: c.ink, fontWeight: '700', fontSize: 13 }}>
                  {oauthLoading === 'apple' ? 'Ouverture...' : 'Apple'}
                </Text>
              </Pressable>
            </View>
          </Card>
          <View style={{ flexDirection: 'row', justifyContent: 'center', alignItems: 'center', gap: 8, marginTop: 18 }}>
            <Text style={{ color: c.mute, fontSize: 14 }}>Nouveau sur AHOE ?</Text>
            <Btn small kind="line" t="Créer un compte" onPress={() => navigation.navigate('SignUp')} />
          </View>
        </View>
      </ScrollView>
    </KeyboardAvoidingView>
  );
}

export function ResetPassword() {
  const { s, completePasswordRecovery, finishPasswordRecovery } = useStore();
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [fullName, setFullName] = useState('');
  const [phone, setPhone] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [success, setSuccess] = useState(false);

  useEffect(() => {
    if (s.invitationSetup && s.profile) {
      setFullName(s.profile.full_name || '');
      setPhone(s.profile.phone || '');
    }
  }, [s.invitationSetup, s.profile?.id]);

  const handleUpdate = async () => {
    setError('');
    if (s.invitationSetup && (!fullName.trim() || !/^\+[1-9]\d{7,14}$/.test(phone.trim()))) {
      setError('Saisissez votre nom complet et un téléphone au format international, par exemple +22890123456.');
      return;
    }
    if (password.length < 8) {
      setError('Choisissez un mot de passe d’au moins 8 caractères.');
      return;
    }
    if (password !== confirmPassword) {
      setError('Les deux mots de passe ne correspondent pas.');
      return;
    }
    setBusy(true);
    try {
      const profileUpdates = s.invitationSetup
        ? { full_name: fullName.trim(), phone: phone.trim() }
        : undefined;
      await completePasswordRecovery(password, profileUpdates);
      setSuccess(true);
    } catch (updateError) {
      setError(updateError.message || 'Impossible de modifier le mot de passe. Demandez un nouveau lien de récupération.');
    } finally {
      setBusy(false);
    }
  };

  if (!s.passwordRecovery && !success) {
    return (
      <Page title="Lien de récupération invalide">
        <Text style={{ color: c.mute }}>Ce lien est expiré ou a déjà été utilisé. Demandez-en un nouveau depuis la page de connexion.</Text>
      </Page>
    );
  }
  if (s.passwordRecoveryError) {
    return (
      <Page title={s.invitationSetup ? 'Lien d’invitation invalide' : 'Lien de récupération invalide'}>
        <Text style={{ color: c.mute, marginBottom: 12 }}>{s.passwordRecoveryError}</Text>
        <Btn t="Retour à la connexion" onPress={finishPasswordRecovery} />
      </Page>
    );
  }

  return (
    <Page
      title={s.invitationSetup ? 'Activer votre compte locataire' : 'Nouveau mot de passe'}
      sub={s.invitationSetup ? 'Vérifiez vos coordonnées et créez votre mot de passe' : 'Choisissez un mot de passe sécurisé'}
    >
      <Card>
        {success ? (
          <>
            <Text style={{ color: c.green, fontWeight: '800', marginBottom: 12 }}>
              {s.invitationSetup ? 'Votre compte est activé et vos informations sont enregistrées.' : 'Votre mot de passe a été modifié.'}
            </Text>
            <Btn t="Continuer vers mon espace" onPress={finishPasswordRecovery} />
          </>
        ) : (
          <>
            {s.invitationSetup ? (
              <>
                <Field label="Nom complet" value={fullName} onChangeText={setFullName} autoComplete="name" />
                <Field label="Téléphone (format international)" value={phone} onChangeText={setPhone} keyboardType="phone-pad" />
              </>
            ) : null}
            <Field label="Nouveau mot de passe" value={password} onChangeText={setPassword} secureTextEntry autoComplete="new-password" />
            <Field label="Confirmer le mot de passe" value={confirmPassword} onChangeText={setConfirmPassword} secureTextEntry autoComplete="new-password" />
            {error ? <Text accessibilityRole="alert" style={{ color: c.coral, marginBottom: 12 }}>{error}</Text> : null}
            <Btn t={busy ? 'Mise à jour...' : 'Enregistrer le nouveau mot de passe'} onPress={handleUpdate} />
          </>
        )}
      </Card>
    </Page>
  );
}

// ============================================
// SIGN UP
// ============================================
export function SignUp({ navigation }) {
  const { signUp } = useStore();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [fullName, setFullName] = useState('');
  const [phone, setPhone] = useState('');
  const [loading, setLoading] = useState(false);

  const handleSignUp = async () => {
    if (!email.trim() || !password || !fullName.trim()) return Alert.alert('Champs requis', 'Remplissez tous les champs.');
    if (password !== confirmPassword) return Alert.alert('Mots de passe différents', 'Vérifiez la confirmation du mot de passe.');
    if (phone.trim() && !/^\+[1-9]\d{7,14}$/.test(phone.trim())) {
      return Alert.alert('Téléphone invalide', 'Saisissez le numéro au format international, par exemple +22890123456.');
    }
    setLoading(true);
    try {
      const { session } = await signUp(email.trim(), password, fullName.trim(), phone.trim());
      Alert.alert(
        session ? 'Compte créé' : 'Confirmez votre adresse e-mail',
        session ? 'Votre espace propriétaire est prêt.' : 'Un lien de confirmation vient de vous être envoyé. Ouvrez-le pour confirmer votre adresse et revenir dans AHOE.',
      );
    } catch (err) {
      Alert.alert('Erreur', err.message || 'Impossible de créer le compte.');
    } finally {
      setLoading(false);
    }
  };

  return (
    <Page title="Créer votre espace" sub="Démarrez votre gestion locative avec AHOE." brand>
      <Card>
        <Field label="Nom complet" value={fullName} onChangeText={setFullName} autoComplete="name" />
        <Field label="Adresse e-mail" value={email} onChangeText={setEmail} keyboardType="email-address" autoCapitalize="none" autoCorrect={false} autoComplete="email" />
        <Field label="Téléphone (facultatif, format international)" value={phone} onChangeText={setPhone} keyboardType="phone-pad" />
        <Field label="Mot de passe" value={password} onChangeText={setPassword} secureTextEntry autoComplete="new-password" />
        <Field label="Confirmer le mot de passe" value={confirmPassword} onChangeText={setConfirmPassword} secureTextEntry autoComplete="new-password" />
        {loading ? (
          <View style={{ alignItems: 'center', marginVertical: 16 }}>
            <ActivityIndicator size="large" color={c.green} />
          </View>
        ) : (
          <Btn t="Créer mon espace propriétaire" onPress={handleSignUp} />
        )}
      </Card>
      <View style={{ flexDirection: 'row', justifyContent: 'center', alignItems: 'center', gap: 8 }}>
        <Text style={{ color: c.mute, fontSize: 14 }}>Vous avez déjà un compte ?</Text>
        <Btn small kind="line" t="Se connecter" onPress={() => navigation.goBack()} />
      </View>
    </Page>
  );
}

// ============================================
// HOME (Owner/Tenant Dashboard)
// ============================================
export function Home({ navigation }) {
  const { s, fetchDues, fetchPayments, fetchTenants, genMonthlyDues, fetchTenantOwnerContact, startOwnerConversation } = useStore();
  const [dues, setDues] = useState([]);
  const [payments, setPayments] = useState([]);
  const [tenants, setTenants] = useState([]);
  const [ownerContact, setOwnerContact] = useState(null);
  const [refreshing, setRefreshing] = useState(false);
  const own = s.isOwner;

  useEffect(() => {
    let mounted = true;
    (async () => {
      try {
        const [d, p, contact, tenantRows] = await Promise.all([
          fetchDues(),
          fetchPayments(),
          own ? Promise.resolve(null) : fetchTenantOwnerContact(),
          own ? fetchTenants() : Promise.resolve([]),
        ]);
        if (mounted) { setDues(d); setPayments(p); setOwnerContact(contact); setTenants(tenantRows); }
      } catch (error) {
        if (mounted) Alert.alert('Chargement impossible', error.message || 'Impossible de charger le tableau de bord.');
      }
    })();
    return () => { mounted = false; };
  }, [fetchDues, fetchPayments, fetchTenants, fetchTenantOwnerContact, own]);

  const D = own ? dues : dues.filter((d) => d.tenant_id === s.profile?.id);
  const P = own ? payments : payments.filter((p) => p.tenant_id === s.profile?.id);
  const got = P.reduce((a, d) => a + Number(d.amount || 0), 0);
  const tot = D.reduce((a, d) => a + Number(d.amount || 0), 0);
  const late = D.filter((d) => st(d) === 'late');
  const next = D.filter((d) => st(d) !== 'ok').sort((a, b) => (a.due_date > b.due_date ? 1 : -1));

  const handleRefresh = async () => {
    setRefreshing(true);
    try {
      const [d, p, contact, tenantRows] = await Promise.all([
        fetchDues(),
        fetchPayments(),
        own ? Promise.resolve(null) : fetchTenantOwnerContact(),
        own ? fetchTenants() : Promise.resolve([]),
      ]);
      setDues(d);
      setPayments(p);
      setOwnerContact(contact);
      setTenants(tenantRows);
    } catch (error) {
      Alert.alert('Actualisation impossible', error.message || 'Impossible d’actualiser le tableau de bord.');
    } finally {
      setRefreshing(false);
    }
  };

  return (
    <Page
      title={`Bonjour, ${s.profile?.full_name?.split(' ')[0] || (own ? 'propriétaire' : 'locataire')}`}
      sub={new Date().toLocaleDateString('fr-FR', { weekday: 'long', day: 'numeric', month: 'long' })}
      right={<Btn small kind="line" t="Déconnexion" onPress={s.signOut} />}
    >
      <Card style={{ backgroundColor: c.green }}>
        <Text style={{ color: c.lime, fontWeight: '800' }}>{own ? 'Encaissé' : 'Déjà réglé'}</Text>
        <Text style={{ color: '#fff', fontSize: 32, fontWeight: '900' }}>{fmt(got)}</Text>
        <View style={{ height: 10, borderRadius: 9, backgroundColor: '#1E40AF', marginTop: 10 }}>
          <View style={{ height: 10, borderRadius: 9, backgroundColor: c.card, width: `${tot ? Math.min(100, (got / tot) * 100) : 0}%` }} />
        </View>
        <View style={{ borderTopWidth: 2, borderStyle: 'dashed', borderColor: c.lime, marginVertical: 12 }} />
        <Text style={{ color: '#fff' }}>{own ? `Attendu : ${fmt(tot)}` : `Reste à payer : ${fmt(tot - got)}`}</Text>
      </Card>

      {own ? (
        <>
          <View style={{ flexDirection: 'row', gap: 12 }}>
            <Card style={{ flex: 1 }}>
              <Text style={{ color: c.mute }}>Impayés</Text>
              <Text style={{ fontWeight: '900', fontSize: 18, color: c.ink }}>{fmt(late.reduce((a, d) => a + Number(d.amount - d.paid || 0), 0))}</Text>
            </Card>
            <Card style={{ flex: 1 }}>
              <Text style={{ color: c.mute }}>Locataires</Text>
              <Text style={{ fontWeight: '900', fontSize: 18, color: c.ink }}>{tenants.filter((tenant) => tenant.is_active !== false).length}</Text>
            </Card>
          </View>
          <Card>
            <Text style={{ fontWeight: '900', fontSize: 17, color: c.ink }}>À relancer</Text>
            {late.length ? (
              late.map((d) => (
                <Row
                  key={d.id}
                  a={d.tenants?.full_name || 'Locataire'}
                  b={`${d.type} · ${fmt(Number(d.amount) - Number(d.paid || 0))}`}
                  right={
                    <Btn small kind="coral" t="Envoyer un rappel" onPress={() => {
                      const tenant = tenants.find((item) => item.user_id === d.tenant_id);
                      shareDueReminder(tenant, d);
                    }} />
                  }
                />
              ))
            ) : (
              <Text style={{ color: c.mute, marginTop: 6 }}>Aucun retard. 👌</Text>
            )}
          </Card>
          <View style={{ flexDirection: 'row', gap: 8 }}>
            <Btn small kind="lime" style={{ flex: 1 }} t="+ Facture" onPress={() => navigation.navigate('AddDue')} />
            <Btn small kind="lime" style={{ flex: 1 }} t="Annonce" onPress={() => navigation.navigate('Announcement')} />
            <Btn small kind="lime" style={{ flex: 1 }} t="Générer" onPress={async () => {
              const n = await genMonthlyDues();
              Alert.alert('Échéances', n ? `${n} loyer(s) créé(s).` : 'Rien à générer.');
              handleRefresh();
            }} />
          </View>
          <Btn small kind="line" t="Mon abonnement plateforme" onPress={() => navigation.navigate('Subscription')} />
          <Card>
            <Text style={{ fontWeight: '900', fontSize: 17, color: c.ink, marginBottom: 10 }}>Gérer mes logements</Text>
            <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
              <Btn small kind="line" t="Logements" onPress={() => navigation.navigate('AdminProperties')} />
              <Btn small kind="line" t="Baux" onPress={() => navigation.navigate('Leases')} />
              <Btn small kind="line" t="Maintenance" onPress={() => navigation.navigate('Maintenance')} />
              <Btn small kind="line" t="Dépenses" onPress={() => navigation.navigate('Expenses')} />
              <Btn small kind="line" t="Rapports" onPress={() => navigation.navigate('Reports')} />
              {s.isOwner ? <Btn small kind="lime" t="Gérer les locataires" onPress={() => navigation.navigate('Tenants')} /> : null}
            </View>
          </Card>
        </>
      ) : (
        <>
          <Card>
            <Text style={{ fontWeight: '900', fontSize: 17, color: c.ink }}>À payer</Text>
            {next.length ? (
              next.map((d) => (
                <Row
                  key={d.id}
                  a={d.type}
                  b={`Avant le ${d.due_date} · reste ${fmt(Number(d.amount) - Number(d.paid || 0))}`}
                  right={<Btn small t="Payer" onPress={() => navigation.navigate('Pay', { did: d.id })} />}
                />
              ))
            ) : (
              <Text style={{ color: c.mute, marginTop: 6 }}>Tout est réglé. 🎉</Text>
            )}
          </Card>
          <Btn kind="line" t="Consulter mon bail" onPress={() => navigation.navigate('Leases')} />
          <Card>
            <Text style={{ fontWeight: '900', fontSize: 17, color: c.ink }}>Votre propriétaire</Text>
            <Text style={{ color: c.mute, marginTop: 6 }}>
              {ownerContact?.owner_name || 'Coordonnées disponibles après association à un logement'}
            </Text>
            {ownerContact?.property_unit ? <Text style={{ color: c.mute }}>Logement : {ownerContact.property_unit}</Text> : null}
            {ownerContact?.owner_phone ? (
              <View style={{ flexDirection: 'row', gap: 8, marginTop: 12 }}>
                <Btn small style={{ flex: 1 }} t="Appeler" onPress={() => openContact(ownerContact.owner_phone, 'call')} />
                <Btn small kind="lime" style={{ flex: 1 }} t="WhatsApp" onPress={() => openContact(ownerContact.owner_phone, 'whatsapp')} />
              </View>
            ) : null}
            <Btn kind="line" t="Message dans AHOE" onPress={async () => {
              try {
                const conversationId = await startOwnerConversation();
                navigation.navigate('Chat', { k: conversationId });
              } catch (error) {
                Alert.alert('Conversation indisponible', error.message || 'Impossible de contacter le propriétaire.');
              }
            }} />
          </Card>
        </>
      )}
      {!own && s.permissions.length ? (
        <Card>
          <Text style={{ fontWeight: '900', fontSize: 17, color: c.ink }}>Outils de gestion attribués</Text>
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginTop: 8 }}>
            {s.canManage('properties_tenants') ? <Btn small kind="line" t="Logements" onPress={() => navigation.navigate('AdminProperties')} /> : null}
            {s.canManage('properties_tenants') || s.canManage('leases_dues') || s.canManage('payments') || s.canManage('maintenance') || s.canManage('announcements_messages')
              ? <Btn small kind="line" t="Locataires" onPress={() => navigation.navigate('Tenants')} />
              : null}
            {s.canManage('leases_dues') ? <Btn small kind="line" t="Baux" onPress={() => navigation.navigate('Leases')} /> : null}
            {s.canManage('maintenance') ? <Btn small kind="line" t="Maintenance" onPress={() => navigation.navigate('Maintenance')} /> : null}
            {s.canManage('expenses_reports') ? <Btn small kind="line" t="Dépenses" onPress={() => navigation.navigate('Expenses')} /> : null}
            {s.canManage('expenses_reports') ? <Btn small kind="line" t="Rapports" onPress={() => navigation.navigate('Reports')} /> : null}
            {s.canManage('announcements_messages') ? <Btn small kind="line" t="Annonces" onPress={() => navigation.navigate('Announcement')} /> : null}
          </View>
        </Card>
      ) : null}
      <Btn kind="line" t="Annuaire des propriétaires" onPress={() => navigation.navigate('ProfessionalDirectory')} />
    </Page>
  );
}

export function About() {
  const { s } = useStore();
  const settings = s.appSettings || {};
  if (!s.profile || s.isAdmin) {
    return <Page title="À propos"><Text style={{ color: c.mute }}>Cette page est réservée aux propriétaires et aux locataires.</Text></Page>;
  }
  const paragraphs = String(settings.about_content || '').trim().split(/\n{2,}/).filter(Boolean);

  return (
    <Page title={settings.about_title || `À propos de ${settings.site_name || 'AHOE'}`} sub={settings.site_name || 'AHOE'}>
      <Card style={{ alignItems: 'center' }}>
        {settings.logo_url ? <Image source={{ uri: settings.logo_url }} style={{ width: 88, height: 88, borderRadius: 18 }} resizeMode="contain" /> : <BrandMark size={72} />}
        <Text style={{ color: c.ink, fontWeight: '900', fontSize: 22, marginTop: 12 }}>{settings.site_name || 'AHOE'}</Text>
      </Card>
      <Card>
        {paragraphs.map((paragraph, index) => (
          <Text key={index} style={{ color: c.ink, fontSize: 15, lineHeight: 23, marginBottom: index === paragraphs.length - 1 ? 0 : 12 }}>
            {paragraph}
          </Text>
        ))}
        {!paragraphs.length ? <Text style={{ color: c.mute }}>La présentation de l’application n’a pas encore été configurée.</Text> : null}
      </Card>
      {settings.support_email || settings.support_phone ? <Card>
        <Text style={{ color: c.ink, fontWeight: '900', fontSize: 17, marginBottom: 8 }}>Support</Text>
        {settings.support_email ? <Btn kind="line" t={`Écrire au support · ${settings.support_email}`} onPress={() => openEmail(settings.support_email)} /> : null}
        {settings.support_phone ? <Btn kind="line" t={`Appeler le support · ${settings.support_phone}`} onPress={() => openContact(settings.support_phone, 'call')} /> : null}
      </Card> : null}
    </Page>
  );
}

// ============================================
// ADMIN HOME
// ============================================
export function AdminHome({ navigation }) {
  const { s, fetchDashboardStats } = useStore();
  const [stats, setStats] = useState(null);
  const [refreshing, setRefreshing] = useState(false);
  const [statsError, setStatsError] = useState('');

  useEffect(() => {
    let mounted = true;
    fetchDashboardStats()
      .then((result) => { if (mounted) setStats(result); })
      .catch((error) => { if (mounted) setStatsError(error.message || 'Impossible de charger les statistiques.'); });
    return () => { mounted = false; };
  }, [fetchDashboardStats]);

  const handleRefresh = async () => {
    setRefreshing(true);
    try {
      const result = await fetchDashboardStats();
      setStats(result);
      setStatsError('');
    } catch (error) {
      setStatsError(error.message || 'Impossible de charger les statistiques.');
    } finally {
      setRefreshing(false);
    }
  };

  if (statsError && !stats) {
    return <Page title="Administration"><Text style={{ color: c.coral }}>{statsError}</Text><Btn t="Réessayer" onPress={handleRefresh} /></Page>;
  }
  if (!stats) return <Page title="Chargement..." />;

  return (
    <Page
      title="Administration"
      sub="Contrôle de la plateforme et des abonnements"
      right={<View style={{ flexDirection: 'row', gap: 6 }}><Btn small kind="line" t={refreshing ? 'Actualisation...' : 'Actualiser'} onPress={handleRefresh} /><Btn small kind="line" t="Déconnexion" onPress={s.signOut} /></View>}
    >
      <View style={{ flexDirection: 'row', gap: 10 }}>
        <Card style={{ flex: 1 }}>
          <Text style={{ color: c.mute }}>Comptes actifs</Text>
          <Text style={{ fontSize: 22, fontWeight: '900', color: c.ink }}>{stats.activeAccountsCount}</Text>
        </Card>
        <Card style={{ flex: 1 }}>
          <Text style={{ color: c.mute }}>Propriétaires</Text>
          <Text style={{ fontSize: 22, fontWeight: '900', color: c.ink }}>{stats.ownersCount}</Text>
        </Card>
      </View>
      <View style={{ flexDirection: 'row', gap: 10 }}>
        <Card style={{ flex: 1 }}>
          <Text style={{ color: c.mute }}>Locataires</Text>
          <Text style={{ fontSize: 22, fontWeight: '900', color: c.ink }}>{stats.tenantsCount}</Text>
        </Card>
        <Card style={{ flex: 1 }}>
          <Text style={{ color: c.mute }}>Abonnements actifs</Text>
          <Text style={{ fontSize: 22, fontWeight: '900', color: c.ink }}>{stats.activeSubscriptions}</Text>
        </Card>
      </View>
      <View style={{ flexDirection: 'row', gap: 10 }}>
        <Card style={{ flex: 1 }}>
          <Text style={{ color: c.mute }}>Revenus d’abonnement · 30 j</Text>
          <Text style={{ fontSize: 22, fontWeight: '900', color: c.ink }}>{fmtXof(stats.subscriptionRevenue)}</Text>
        </Card>
        <Card style={{ flex: 1 }}>
          <Text style={{ color: c.mute }}>Tous les comptes</Text>
          <Text style={{ fontSize: 22, fontWeight: '900', color: c.ink }}>{stats.accountsCount}</Text>
        </Card>
      </View>
      <Card>
        <Text style={{ fontSize: 17, fontWeight: '900', color: c.ink }}>Nouveaux abonnements · 6 derniers mois</Text>
        {(stats.subscriberTrend || []).map((item) => (
          <Row
            key={item.month}
            a={item.month}
            b={`${item.newSubscriptions} ${item.newSubscriptions === 1 ? 'nouvel abonnement' : 'nouveaux abonnements'}`}
          />
        ))}
      </Card>
      {statsError ? <Text style={{ color: c.coral }}>{statsError}</Text> : null}
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
        <Btn small kind="lime" t="Comptes" onPress={() => navigation.navigate('AdminUsers')} />
        <Btn small kind="lime" t="Paramètres du site" onPress={() => navigation.navigate('AdminSettings')} />
        <Btn small kind="lime" t="Facturation" onPress={() => navigation.navigate('AdminBilling')} />
        <Btn small kind="lime" t="Journal d’activité" onPress={() => navigation.navigate('AdminActivity')} />
      </View>
    </Page>
  );
}

// ============================================
// ADMIN SETTINGS
// ============================================
export function AdminSettings({ navigation }) {
  const {
    s,
    profile,
    fetchAppSettings,
    saveAppSettings,
    fetchSubscriptionPlans,
    addSubscriptionPlan,
    setSubscriptionPlanActive,
  } = useStore();
  const [settings, setSettings] = useState(null);
  const [plans, setPlans] = useState([]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [planName, setPlanName] = useState('');
  const [planPrice, setPlanPrice] = useState('');
  const [planLimit, setPlanLimit] = useState('');
  const [billingInterval, setBillingInterval] = useState('monthly');
  const [logoAsset, setLogoAsset] = useState(null);

  useEffect(() => {
    let mounted = true;
    Promise.all([fetchAppSettings(), fetchSubscriptionPlans()])
      .then(([siteSettings, subscriptionPlans]) => {
        if (mounted) {
          setSettings(siteSettings);
          setPlans(subscriptionPlans);
        }
      })
      .catch((error) => Alert.alert('Chargement impossible', error.message || 'Impossible de charger les paramètres.'))
      .finally(() => { if (mounted) setLoading(false); });
    return () => { mounted = false; };
  }, [fetchAppSettings, fetchSubscriptionPlans]);

  if (profile?.role !== 'admin') {
    return <Page title="Accès refusé"><Text style={{ color: c.mute }}>Réservé aux administrateurs.</Text></Page>;
  }
  if (loading || !settings) return <Page title="Paramètres"><ActivityIndicator color={c.green} /></Page>;

  const updateSetting = (key, value) => setSettings((current) => ({ ...current, [key]: value }));
  const updateProvider = (provider, enabled) => setSettings((current) => ({
    ...current,
    payment_providers: { ...current.payment_providers, [provider]: enabled },
  }));
  const chooseSiteLogo = async () => {
    try {
      const permission = await ImagePicker.requestMediaLibraryPermissionsAsync();
      if (!permission.granted) {
        Alert.alert('Accès aux photos refusé', 'Autorisez l’accès aux photos pour choisir le logo du site.');
        return;
      }
      const selection = await ImagePicker.launchImageLibraryAsync({
        mediaTypes: ['images'],
        allowsEditing: true,
        aspect: [1, 1],
        quality: 0.8,
      });
      if (selection.canceled) return;
      const asset = selection.assets?.[0];
      if (!asset) throw new Error('Aucune image n’a été sélectionnée.');
      const fileName = String(asset.fileName || asset.uri).toLowerCase();
      const mimeType = asset.mimeType || (
        fileName.endsWith('.png') ? 'image/png'
          : fileName.endsWith('.webp') ? 'image/webp'
            : fileName.endsWith('.jpg') || fileName.endsWith('.jpeg') ? 'image/jpeg'
              : null
      );
      if (!['image/jpeg', 'image/png', 'image/webp'].includes(mimeType)) {
        throw new Error('Choisissez une image JPEG, PNG ou WebP.');
      }
      if (asset.fileSize && asset.fileSize > 2097152) throw new Error('Le logo doit peser au maximum 2 Mo.');
      setLogoAsset({ ...asset, mimeType });
    } catch (error) {
      Alert.alert('Image non sélectionnée', error.message || 'Impossible de choisir cette image.');
    }
  };
  const handleSave = async () => {
    const currency = settings.currency.trim().toUpperCase();
    const locale = settings.locale.trim();
    const aboutTitle = String(settings.about_title || '').trim();
    const aboutContent = String(settings.about_content || '').trim();
    if (!aboutTitle || !aboutContent) {
      Alert.alert('Présentation requise', 'Saisissez un titre et une présentation pour la page À propos.');
      return;
    }
    if (!/^[A-Z]{3}$/.test(currency)) {
      Alert.alert('Devise invalide', 'Utilisez un code devise de trois lettres, par exemple XOF, XAF ou EUR.');
      return;
    }
    if (currency !== 'XOF' &&
      Object.values(settings.payment_providers || {}).some((enabled) => enabled)) {
      Alert.alert('Devise incompatible', 'Les passerelles de paiement configurées ici sont disponibles uniquement en XOF.');
      return;
    }
    try {
      new Intl.NumberFormat(locale);
    } catch {
      Alert.alert('Langue invalide', 'Saisissez une locale reconnue, par exemple fr-TG.');
      return;
    }
    setSaving(true);
    let uploadedPath = null;
    try {
      let logoUrl = settings.logo_url || null;
      if (logoAsset) {
        const response = await fetch(logoAsset.uri);
        if (!response.ok) throw new Error('Impossible de lire l’image sélectionnée.');
        const image = await response.arrayBuffer();
        if (image.byteLength > 2097152) throw new Error('Le logo doit peser au maximum 2 Mo.');
        const extension = logoAsset.mimeType === 'image/jpeg' ? 'jpg' : logoAsset.mimeType.split('/')[1];
        uploadedPath = `site-logo/${Date.now()}.${extension}`;
        const { error: uploadError } = await supabase.storage
          .from('site-assets')
          .upload(uploadedPath, image, { contentType: logoAsset.mimeType, upsert: false });
        if (uploadError) throw uploadError;
        const { data: publicUrl } = supabase.storage.from('site-assets').getPublicUrl(uploadedPath);
        logoUrl = `${publicUrl.publicUrl}?v=${Date.now()}`;
      }
      const saved = await saveAppSettings({
        site_name: settings.site_name,
        logo_url: logoUrl,
        support_email: settings.support_email || null,
        support_phone: settings.support_phone || null,
        about_title: aboutTitle,
        about_content: aboutContent,
        currency,
        locale,
        maintenance_mode: settings.maintenance_mode,
        payment_providers: settings.payment_providers,
      });
      setSettings(saved);
      setLogoAsset(null);
      Alert.alert('Paramètres enregistrés', 'La configuration du site a été mise à jour.');
    } catch (error) {
      let message = error.message || 'Les paramètres n’ont pas été enregistrés.';
      if (uploadedPath) {
        const { error: cleanupError } = await supabase.storage.from('site-assets').remove([uploadedPath]);
        if (cleanupError) message += ` L’image importée n’a pas pu être supprimée : ${cleanupError.message}`;
      }
      Alert.alert('Enregistrement impossible', message);
    } finally {
      setSaving(false);
    }
  };
  const handleAddPlan = async () => {
    const price = Number(planPrice);
    const maxProperties = planLimit.trim() ? Number(planLimit) : null;
    const code = planName.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().trim().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
    if (!planName.trim() || !code || !Number.isSafeInteger(price) || price < 0 ||
      (maxProperties !== null && (!Number.isInteger(maxProperties) || maxProperties < 1))) {
      Alert.alert('Vérifiez les champs', 'Saisissez un nom, un prix positif ou nul et une limite entière supérieure à zéro.');
      return;
    }
    try {
      const plan = await addSubscriptionPlan({
        code,
        name: planName.trim(),
        price,
        billing_interval: billingInterval,
        max_properties: maxProperties,
        sort_order: plans.length,
      });
      setPlans((current) => [...current, plan]);
      setPlanName('');
      setPlanPrice('');
      setPlanLimit('');
    } catch (error) {
      Alert.alert('Création impossible', error.message || 'Impossible de créer cette offre.');
    }
  };
  const handlePlanToggle = async (plan) => {
    try {
      const updated = await setSubscriptionPlanActive(plan.id, !plan.is_active);
      setPlans((current) => current.map((item) => item.id === updated.id ? updated : item));
    } catch (error) {
      Alert.alert('Mise à jour impossible', error.message || 'Impossible de modifier cette offre.');
    }
  };

  return (
    <Page title="Paramètres du site" sub="Configuration générale et offres">
      <Card>
        <Text style={{ fontWeight: '900', fontSize: 17, color: c.ink }}>Page À propos</Text>
        <Text style={{ color: c.mute, marginTop: 4 }}>Visible depuis la barre supérieure des espaces propriétaire et locataire.</Text>
        <Field label="Titre" value={settings.about_title || ''} onChangeText={(value) => updateSetting('about_title', value)} />
        <Field label="Présentation de l’application" value={settings.about_content || ''} onChangeText={(value) => updateSetting('about_content', value)} multiline numberOfLines={6} textAlignVertical="top" />
      </Card>
      <Card>
        <Text style={{ fontWeight: '900', fontSize: 17, color: c.ink }}>Identité et support</Text>
        <Field label="Nom du site" value={settings.site_name} onChangeText={(value) => updateSetting('site_name', value)} />
        {(logoAsset?.uri || settings.logo_url) ? (
          <Image
            source={{ uri: logoAsset?.uri || settings.logo_url }}
            style={{ width: 88, height: 88, borderRadius: 12, marginVertical: 8 }}
            resizeMode="contain"
          />
        ) : null}
        <Btn small kind="line" t="Choisir le logo depuis une image" onPress={chooseSiteLogo} />
        <Text style={{ color: c.mute, fontSize: 12, marginTop: 4 }}>Image JPEG, PNG ou WebP, 2 Mo maximum. Le transfert s’effectue lors de l’enregistrement.</Text>
        <Field label="URL du logo (facultatif)" value={settings.logo_url || ''} onChangeText={(value) => updateSetting('logo_url', value)} autoCapitalize="none" keyboardType="url" />
        <Field label="E-mail du support" value={settings.support_email || ''} onChangeText={(value) => updateSetting('support_email', value)} keyboardType="email-address" autoCapitalize="none" />
        <Field label="Téléphone du support (format + indicatif)" value={settings.support_phone || ''} onChangeText={(value) => updateSetting('support_phone', value)} keyboardType="phone-pad" />
      </Card>
      <Card>
        <Text style={{ fontWeight: '900', fontSize: 17, color: c.ink }}>Langue et devise</Text>
        <Field label="Locale (ex. fr-TG)" value={settings.locale} onChangeText={(value) => updateSetting('locale', value)} autoCapitalize="none" />
        <Field label="Devise (ex. XOF, XAF, EUR)" value={settings.currency} onChangeText={(value) => updateSetting('currency', value.toUpperCase())} autoCapitalize="characters" />
      </Card>
      <Card>
        <Text style={{ fontWeight: '900', fontSize: 17, color: c.ink }}>Paiements</Text>
        <Text style={{ color: c.mute, marginBottom: 8 }}>Les clés restent dans les secrets Supabase Edge Functions. Les paiements en ligne sont disponibles en XOF; commencez par configurer les identifiants sandbox côté serveur.</Text>
        {[
          ['fedapay', 'FedaPay'],
          ['cinetpay', 'CinetPay'],
        ].map(([provider, label]) => (
          <View key={provider} style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingVertical: 6 }}>
            <Text style={{ color: c.ink, fontWeight: '700' }}>{label}</Text>
            <Switch value={Boolean(settings.payment_providers?.[provider])} onValueChange={(enabled) => updateProvider(provider, enabled)} />
          </View>
        ))}
      </Card>
      <Card>
        <Text style={{ fontWeight: '900', fontSize: 17, color: c.ink }}>Maintenance</Text>
        <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
          <Text style={{ color: c.ink, flex: 1 }}>Mode maintenance</Text>
          <Switch value={settings.maintenance_mode} onValueChange={(enabled) => updateSetting('maintenance_mode', enabled)} />
        </View>
        <Text style={{ color: c.mute, fontSize: 12 }}>Le réglage est enregistré; son application aux visiteurs doit être gérée par le déploiement web.</Text>
      </Card>
      <Card>
        <Text style={{ fontWeight: '900', fontSize: 17, color: c.ink }}>Offres et abonnements</Text>
        {plans.map((plan) => (
          <View key={plan.id} style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', borderBottomWidth: 1, borderColor: c.line, paddingVertical: 8 }}>
            <View style={{ flex: 1 }}>
              <Text style={{ color: c.ink, fontWeight: '800' }}>{plan.name} · {fmtXof(plan.price)} / {plan.billing_interval === 'yearly' ? 'an' : 'mois'}</Text>
              <Text style={{ color: c.mute, fontSize: 12 }}>{plan.max_properties ? `${plan.max_properties} logements maximum` : 'Logements illimités'} · {plan.is_active ? 'Actif' : 'Inactif'}</Text>
            </View>
            <Switch value={plan.is_active} onValueChange={() => handlePlanToggle(plan)} />
          </View>
        ))}
        <Field label="Nom de l’offre" value={planName} onChangeText={setPlanName} />
        <Field label="Prix (XOF pour les paiements en ligne)" keyboardType="numeric" value={planPrice} onChangeText={setPlanPrice} />
        <Field label="Nombre maximal de logements (laisser vide = illimité)" keyboardType="numeric" value={planLimit} onChangeText={setPlanLimit} />
        <View style={{ flexDirection: 'row', gap: 8 }}>
          <Btn small kind={billingInterval === 'monthly' ? 'lime' : 'line'} style={{ flex: 1 }} t="Mensuel" onPress={() => setBillingInterval('monthly')} />
          <Btn small kind={billingInterval === 'yearly' ? 'lime' : 'line'} style={{ flex: 1 }} t="Annuel" onPress={() => setBillingInterval('yearly')} />
        </View>
        <Btn kind="line" t="Créer l’offre" onPress={handleAddPlan} />
      </Card>
      <Card>
        <Text style={{ fontWeight: '900', fontSize: 17, color: c.ink }}>Comptes et rôles</Text>
        <Text style={{ color: c.mute, marginVertical: 8 }}>Connecté : {profile?.email || profile?.full_name} · administrateur</Text>
        <Text style={{ color: c.mute, marginBottom: 8 }}>Les rôles et la suspension des comptes passent par une fonction serveur sécurisée. La création du tout premier administrateur reste une opération de confiance dans Supabase.</Text>
        <Btn small kind="line" t="Gérer les comptes" onPress={() => navigation.navigate('AdminUsers')} />
      </Card>
      <Btn t={saving ? 'Enregistrement...' : 'Enregistrer les paramètres'} onPress={handleSave} />
    </Page>
  );
}

// ============================================
// ADMIN USERS
// ============================================
export function AdminUsers({ navigation }) {
  const {
    s,
    fetchAdminAccounts,
    updateAdminAccount,
    deleteAdminAccount,
    startAdminOwnerConversation,
    fetchSubscriptions,
  } = useStore();
  const [users, setUsers] = useState([]);
  const [subscriptions, setSubscriptions] = useState([]);
  const [search, setSearch] = useState('');
  const [ownerFilter, setOwnerFilter] = useState(false);
  const [loading, setLoading] = useState(true);
  const [savingUserId, setSavingUserId] = useState(null);

  useEffect(() => {
    let mounted = true;
    Promise.all([fetchAdminAccounts(), fetchSubscriptions()])
      .then(([accounts, accountSubscriptions]) => {
        if (mounted) {
          setUsers(accounts);
          setSubscriptions(accountSubscriptions);
        }
      })
      .catch((error) => Alert.alert('Chargement impossible', error.message || 'Impossible de charger les comptes.'))
      .finally(() => { if (mounted) setLoading(false); });
    return () => { mounted = false; };
  }, [fetchAdminAccounts, fetchSubscriptions]);

  if (s.profile?.role !== 'admin') {
    return <Page title="Accès refusé"><Text style={{ color: c.mute }}>Réservé à l’administration.</Text></Page>;
  }

  const updateAccount = async (user, updates) => {
    setSavingUserId(user.id);
    try {
      const saved = await updateAdminAccount(user.id, updates);
      setUsers((current) => current.map((item) => item.id === saved.id ? saved : item));
    } catch (error) {
      Alert.alert('Mise à jour impossible', error.message || 'Le compte n’a pas été modifié.');
    } finally {
      setSavingUserId(null);
    }
  };
  const openOwnerConversation = async (user) => {
    try {
      const conversationId = await startAdminOwnerConversation(user.id);
      navigation.navigate('Chat', { k: conversationId });
    } catch (error) {
      Alert.alert('Conversation indisponible', error.message || 'Impossible de contacter ce propriétaire.');
    }
  };
  const confirmAnonymization = (user) => {
    Alert.alert(
      'Anonymiser définitivement ce compte ?',
      'Le compte ne pourra plus se connecter. Les logements, baux, paiements, messages et factures seront conservés; les données personnelles du profil seront remplacées.',
      [
        { text: 'Annuler', style: 'cancel' },
        {
          text: 'Anonymiser',
          style: 'destructive',
          onPress: async () => {
            setSavingUserId(user.id);
            try {
              const result = await deleteAdminAccount(user.id, user.email);
              setUsers((current) => current.map((item) => item.id === user.id ? result.user : item));
              const warnings = result.warnings || [];
              if (user.role === 'owner' && !warnings.some((warning) => warning.startsWith('Annulation de l’abonnement:'))) {
                setSubscriptions((current) => current.map((subscription) =>
                  subscription.owner_id === user.id && ['pending', 'active', 'past_due'].includes(subscription.status)
                    ? { ...subscription, status: 'canceled' }
                    : subscription));
              }
              const warning = warnings.join('\n');
              Alert.alert(
                'Compte anonymisé',
                warning || 'Les données personnelles ont été masquées et les dossiers associés ont été conservés.',
              );
            } catch (error) {
              Alert.alert('Suppression impossible', error.message || 'Le compte n’a pas été anonymisé.');
            } finally {
              setSavingUserId(null);
            }
          },
        },
      ],
    );
  };
  const filteredUsers = users.filter((user) =>
    (!ownerFilter || user.role === 'owner') &&
    `${user.full_name || ''} ${user.email || ''} ${user.phone || ''}`.toLowerCase().includes(search.trim().toLowerCase()));

  return (
    <Page title="Comptes" sub={`${users.length} compte(s) · propriétaires, rôles et accès`}>
      <Field label="" placeholder="Rechercher nom, e-mail ou téléphone" value={search} onChangeText={setSearch} />
      <View style={{ flexDirection: 'row', flexWrap: 'wrap' }}>
        <Tag t="Tous les comptes" on={ownerFilter === false} onPress={() => setOwnerFilter(false)} />
        <Tag t="Propriétaires seulement" on={ownerFilter} onPress={() => setOwnerFilter(true)} />
      </View>
      {loading ? <ActivityIndicator color={c.green} /> : null}
      <Card>
        <Text style={{ fontSize: 17, fontWeight: '900', color: c.ink }}>
          {ownerFilter ? 'Comptes propriétaires' : 'Comptes utilisateurs'}
        </Text>
        {filteredUsers.map((user) => {
          const canEdit = user.id !== s.profile?.id && !user.deleted_at && savingUserId !== user.id;
          const ownerSubscription = user.role === 'owner'
            ? subscriptions.find((subscription) => subscription.owner_id === user.id &&
              ['active', 'pending', 'past_due'].includes(subscription.status)) ||
              subscriptions.find((subscription) => subscription.owner_id === user.id)
            : null;
          return (
            <View key={user.id} style={{ borderBottomWidth: 1, borderColor: c.line, paddingVertical: 12 }}>
              <Text style={{ fontWeight: '900', color: c.ink }}>{user.full_name || 'Sans nom'}</Text>
              <Text style={{ color: c.mute, fontSize: 12 }}>
                {user.email || 'Sans e-mail'} · {user.phone || 'Sans téléphone'} · {user.deleted_at ? 'Anonymisé' : user.is_active === false ? 'Suspendu' : 'Actif'}
              </Text>
              {user.role === 'owner' ? (
                <Text style={{ color: c.mute, fontSize: 12, marginTop: 3 }}>
                  Abonnement : {ownerSubscription
                    ? `${ownerSubscription.subscription_plans?.name || 'Offre'} · ${ownerSubscription.status} · fin ${ownerSubscription.current_period_end}`
                    : 'aucun'}
                </Text>
              ) : null}
              <View style={{ flexDirection: 'row', flexWrap: 'wrap', marginTop: 6 }}>
                {['owner', 'tenant', 'admin'].map((role) => (
                  <Tag
                    key={role}
                    t={role === 'owner' ? 'Propriétaire' : role === 'tenant' ? 'Locataire' : 'Admin'}
                    on={user.role === role}
                    onPress={canEdit && user.role !== role ? () => updateAccount(user, { role }) : undefined}
                  />
                ))}
              </View>
              <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginTop: 4 }}>
                <Text style={{ color: c.mute, fontSize: 12 }}>
                  {user.id === s.profile?.id ? 'Votre compte' : user.deleted_at ? 'Données personnelles anonymisées' : 'Activer ou suspendre le compte'}
                </Text>
                <Switch
                  value={user.is_active !== false}
                  disabled={!canEdit}
                  onValueChange={(active) => updateAccount(user, { is_active: active })}
                  trackColor={{ false: '#A9AEA9', true: c.green }}
                  thumbColor={user.is_active !== false ? c.lime : '#f4f3f4'}
                  accessibilityLabel={`Activer ${user.full_name || user.email || 'le compte'}`}
                />
              </View>
              {user.role === 'owner' && !user.deleted_at ? (
                <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6, marginTop: 8 }}>
                  <Btn small kind="line" t="Message" onPress={() => openOwnerConversation(user)} />
                </View>
              ) : null}
              {user.id !== s.profile?.id && !user.deleted_at && user.email ? (
                <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6, marginTop: 8 }}>
                  <Btn
                    small
                    kind="line"
                    t={savingUserId === user.id ? 'Traitement...' : 'Anonymiser le compte'}
                    onPress={savingUserId === user.id ? undefined : () => confirmAnonymization(user)}
                  />
                </View>
              ) : null}
            </View>
          );
        })}
        {!loading && filteredUsers.length === 0 ? <Text style={{ color: c.mute, marginTop: 8 }}>Aucun compte correspondant.</Text> : null}
      </Card>
      <Text style={{ fontSize: 12, color: c.mute }}>
        Les comptes peuvent être suspendus; l’anonymisation conserve les dossiers locatifs et de facturation, masque les coordonnées et met fin aux abonnements actifs. Le dernier administrateur actif ne peut pas être supprimé ou désactivé.
      </Text>
    </Page>
  );
}

// ============================================
// PLATFORM SUBSCRIPTIONS
// ============================================
export function Subscription({ navigation }) {
  const { s, fetchActiveSubscriptionPlans, fetchSubscriptions, fetchSubscriptionInvoices } = useStore();
  const [plans, setPlans] = useState([]);
  const [subscriptions, setSubscriptions] = useState([]);
  const [invoices, setInvoices] = useState([]);
  const [loading, setLoading] = useState(true);
  const [busyPlanId, setBusyPlanId] = useState(null);
  const [error, setError] = useState('');

  const refresh = async () => {
    const [availablePlans, ownerSubscriptions, ownerInvoices] = await Promise.all([
      fetchActiveSubscriptionPlans(),
      fetchSubscriptions(),
      fetchSubscriptionInvoices(),
    ]);
    setPlans(availablePlans);
    setSubscriptions(ownerSubscriptions);
    setInvoices(ownerInvoices);
  };

  useEffect(() => {
    let mounted = true;
    Promise.all([fetchActiveSubscriptionPlans(), fetchSubscriptions(), fetchSubscriptionInvoices()])
      .then(([availablePlans, ownerSubscriptions, ownerInvoices]) => {
        if (!mounted) return;
        setPlans(availablePlans);
        setSubscriptions(ownerSubscriptions);
        setInvoices(ownerInvoices);
      })
      .catch((loadError) => { if (mounted) setError(loadError.message || 'Impossible de charger les abonnements.'); })
      .finally(() => { if (mounted) setLoading(false); });
    return () => { mounted = false; };
  }, [fetchActiveSubscriptionPlans, fetchSubscriptions, fetchSubscriptionInvoices]);

  if (s.profile?.role !== 'owner') {
    return <Page title="Abonnements"><Text style={{ color: c.mute }}>Cette page est réservée aux propriétaires.</Text></Page>;
  }
  if (loading) return <Page title="Abonnements"><ActivityIndicator color={c.green} /></Page>;

  const currentSubscription = subscriptions.find((item) => item.status === 'active' || item.status === 'pending');
  const pendingInvoice = invoices.find((invoice) => invoice.status === 'pending');
  const providers = [
    ...(s.appSettings?.payment_providers?.fedapay ? [['fedapay', 'FedaPay']] : []),
    ...(s.appSettings?.payment_providers?.cinetpay ? [['cinetpay', 'CinetPay']] : []),
  ];

  const startSubscription = async (plan, provider) => {
    setBusyPlanId(plan.id);
    setError('');
    try {
      const result = await initiateSubscriptionPayment(plan.id, provider);
      if (result.status === 'active') {
        await refresh();
        Alert.alert('Abonnement activé', 'Votre offre est maintenant active.');
      } else {
        await Linking.openURL(result.checkout_url);
        Alert.alert('Paiement initié', 'Terminez le paiement chez le prestataire, puis revenez ici pour vérifier la confirmation.');
      }
    } catch (paymentError) {
      Alert.alert('Souscription impossible', paymentError.message || 'Impossible de démarrer le paiement.');
    } finally {
      setBusyPlanId(null);
    }
  };

  const verifyInvoice = async (invoiceId) => {
    setBusyPlanId(invoiceId);
    try {
      const result = await verifySubscriptionPayment(invoiceId);
      if (result.status === 'paid') {
        await refresh();
        Alert.alert('Abonnement activé', 'Le paiement est confirmé.');
      } else {
        Alert.alert('Paiement en attente', 'Le prestataire n’a pas encore confirmé le paiement.');
      }
    } catch (verifyError) {
      Alert.alert('Vérification impossible', verifyError.message || 'Impossible de vérifier le paiement.');
    } finally {
      setBusyPlanId(null);
    }
  };

  return (
    <Page title="Mon abonnement" sub="Offres et factures de la plateforme">
      {error ? <Text style={{ color: c.coral }}>{error}</Text> : null}
      {currentSubscription ? (
        <Card>
          <Text style={{ fontSize: 17, fontWeight: '900', color: c.ink }}>Offre actuelle</Text>
          <Text style={{ color: c.ink, marginTop: 6, fontWeight: '700' }}>
            {currentSubscription.subscription_plans?.name || 'Abonnement'} · {currentSubscription.status === 'active' ? 'Actif' : 'Paiement en attente'}
          </Text>
          {currentSubscription.status === 'active' ? (
            <Text style={{ color: c.mute }}>Valide jusqu’au {currentSubscription.current_period_end} · renouvellement manuel</Text>
          ) : null}
        </Card>
      ) : null}
      {pendingInvoice ? (
        <Card>
          <Text style={{ color: c.ink, fontWeight: '800' }}>Facture en attente · {fmtXof(pendingInvoice.amount)}</Text>
          {pendingInvoice.checkout_url ? (
            <Btn small kind="line" t="Reprendre le paiement" onPress={() => Linking.openURL(pendingInvoice.checkout_url).catch((openError) => Alert.alert('Lien indisponible', openError.message))} />
          ) : null}
          <Btn small t={busyPlanId === pendingInvoice.id ? 'Vérification...' : 'Vérifier le paiement'} onPress={() => verifyInvoice(pendingInvoice.id)} />
        </Card>
      ) : null}
      <Card>
        <Text style={{ fontSize: 17, fontWeight: '900', color: c.ink }}>Offres disponibles</Text>
        {plans.map((plan) => (
          <View key={plan.id} style={{ borderBottomWidth: 1, borderColor: c.line, paddingVertical: 12 }}>
            <Text style={{ color: c.ink, fontWeight: '800' }}>{plan.name} · {fmtXof(plan.price)} / {plan.billing_interval === 'yearly' ? 'an' : 'mois'}</Text>
            <Text style={{ color: c.mute, fontSize: 12 }}>{plan.max_properties ? `${plan.max_properties} logements maximum` : 'Logements illimités'}</Text>
            {currentSubscription ? (
              <Text style={{ color: c.mute, fontSize: 12, marginTop: 6 }}>Contactez l’administrateur pour modifier une offre active ou en attente.</Text>
            ) : plan.price === 0 ? (
              <Btn small kind="line" t={busyPlanId === plan.id ? 'Activation...' : 'Choisir l’offre gratuite'} onPress={() => startSubscription(plan, null)} />
            ) : providers.length ? (
              <View style={{ flexDirection: 'row', flexWrap: 'wrap', marginTop: 8 }}>
                {providers.map(([provider, label]) => (
                  <Btn key={provider} small kind="line" t={busyPlanId === plan.id ? 'Ouverture...' : `Payer avec ${label}`} onPress={() => startSubscription(plan, provider)} />
                ))}
              </View>
            ) : (
              <Text style={{ color: c.mute, fontSize: 12, marginTop: 6 }}>Aucun moyen de paiement n’est activé par l’administrateur.</Text>
            )}
          </View>
        ))}
        {!plans.length ? <Text style={{ color: c.mute, marginTop: 8 }}>Aucune offre n’est disponible pour le moment.</Text> : null}
      </Card>
      <Card>
        <Text style={{ fontSize: 17, fontWeight: '900', color: c.ink }}>Historique des factures</Text>
        {invoices.length ? invoices.map((invoice) => (
          <Row
            key={invoice.id}
            a={`${invoice.subscription_plans?.name || 'Abonnement'} · ${fmtXof(invoice.amount)}`}
            b={`${invoice.period_start} – ${invoice.period_end} · ${invoice.status}`}
            right={<Chip s={invoice.status === 'paid' ? 'ok' : invoice.status === 'pending' ? 'w' : 'r'} />}
          />
        )) : <Text style={{ color: c.mute, marginTop: 6 }}>Aucune facture.</Text>}
      </Card>
      <Text style={{ color: c.mute, fontSize: 12 }}>Les abonnements ne sont pas renouvelés automatiquement. Les clés des prestataires restent côté serveur.</Text>
    </Page>
  );
}

// ============================================
// ADMIN BILLING
// ============================================
export function AdminBilling({ navigation }) {
  const { s, fetchSubscriptions, fetchSubscriptionInvoices, startAdminOwnerConversation, sendMessage } = useStore();
  const [subscriptions, setSubscriptions] = useState([]);
  const [invoices, setInvoices] = useState([]);
  const [error, setError] = useState('');
  const [reminderSubscriptionId, setReminderSubscriptionId] = useState(null);

  useEffect(() => {
    let mounted = true;
    Promise.all([fetchSubscriptions(), fetchSubscriptionInvoices()])
      .then(([subscriptionRows, invoiceRows]) => {
        if (mounted) {
          setSubscriptions(subscriptionRows);
          setInvoices(invoiceRows);
        }
      })
      .catch((loadError) => { if (mounted) setError(loadError.message || 'Impossible de charger la facturation.'); });
    return () => { mounted = false; };
  }, [fetchSubscriptions, fetchSubscriptionInvoices]);

  if (s.profile?.role !== 'admin') {
    return <Page title="Facturation"><Text style={{ color: c.mute }}>Réservé aux administrateurs.</Text></Page>;
  }

  const sendExpiryReminder = async (subscription) => {
    setReminderSubscriptionId(subscription.id);
    try {
      const ownerName = subscription.owner?.full_name || 'Bonjour';
      const conversationId = await startAdminOwnerConversation(subscription.owner_id);
      const alreadyExpired = subscription.status !== 'active' ||
        subscription.current_period_end < new Date().toISOString().slice(0, 10);
      await sendMessage(
        conversationId,
        `${ownerName}, votre abonnement ${subscription.subscription_plans?.name || ''} ${alreadyExpired ? 'est arrivé à échéance' : 'arrive à échéance'} le ${subscription.current_period_end}. Vous pouvez le renouveler depuis votre espace Abonnements ou contacter notre équipe si vous avez besoin d’aide.`,
        subscription.owner_id,
      );
      Alert.alert('Rappel envoyé', 'Le propriétaire recevra ce message dans sa messagerie.');
      navigation.navigate('Chat', { k: conversationId });
    } catch (sendError) {
      Alert.alert('Rappel non envoyé', sendError.message || 'Impossible de contacter ce propriétaire.');
    } finally {
      setReminderSubscriptionId(null);
    }
  };

  return (
    <Page title="Facturation" sub="Abonnements et factures de la plateforme">
      {error ? <Text style={{ color: c.coral }}>{error}</Text> : null}
      <Card>
        <Text style={{ fontSize: 17, fontWeight: '900', color: c.ink }}>Abonnements ({subscriptions.length})</Text>
        {subscriptions.map((subscription) => (
          <Row
            key={subscription.id}
            a={`${subscription.owner?.full_name || subscription.owner?.email || 'Propriétaire'} · ${subscription.subscription_plans?.name || 'Offre'}`}
            b={`Jusqu’au ${subscription.current_period_end} · ${subscription.status}`}
            right={(
              <View style={{ alignItems: 'flex-end', gap: 4 }}>
                <Chip s={subscription.status === 'active' ? 'ok' : subscription.status === 'pending' ? 'w' : 'r'} />
                {['active', 'past_due', 'expired'].includes(subscription.status) &&
                  subscription.owner?.deleted_at == null &&
                  subscription.owner?.is_active !== false ? (
                    <Btn
                      small
                      kind="line"
                      t={reminderSubscriptionId === subscription.id
                        ? 'Envoi...'
                        : subscription.status === 'active' ? 'Rappel d’échéance' : 'Relance abonnement'}
                      onPress={reminderSubscriptionId === subscription.id ? undefined : () => sendExpiryReminder(subscription)}
                    />
                  ) : null}
              </View>
            )}
          />
        ))}
        {!subscriptions.length ? <Text style={{ color: c.mute, marginTop: 6 }}>Aucun abonnement.</Text> : null}
      </Card>
      <Card>
        <Text style={{ fontSize: 17, fontWeight: '900', color: c.ink }}>Factures récentes ({invoices.length})</Text>
        {invoices.map((invoice) => (
          <Row
            key={invoice.id}
            a={`${invoice.owner?.full_name || invoice.owner?.email || 'Propriétaire'} · ${invoice.subscription_plans?.name || 'Offre'}`}
            b={`${fmtXof(invoice.amount)} · ${invoice.provider || 'gratuit'} · ${invoice.created_at?.slice(0, 10)}`}
            right={<Chip s={invoice.status === 'paid' ? 'ok' : invoice.status === 'pending' ? 'w' : 'r'} />}
          />
        ))}
        {!invoices.length ? <Text style={{ color: c.mute, marginTop: 6 }}>Aucune facture.</Text> : null}
      </Card>
      <Text style={{ color: c.mute, fontSize: 12 }}>Les paiements sont confirmés côté serveur. Les renouvellements restent manuels; aucune facturation récurrente automatique n’est activée.</Text>
    </Page>
  );
}

// ============================================
// ADMIN ACTIVITY LOG
// ============================================
export function AdminActivity() {
  const { s, fetchUserActivity } = useStore();
  const [entries, setEntries] = useState([]);
  const [error, setError] = useState('');

  useEffect(() => {
    let mounted = true;
    fetchUserActivity()
      .then((rows) => { if (mounted) setEntries(rows); })
      .catch((loadError) => { if (mounted) setError(loadError.message || 'Impossible de charger le journal.'); });
    return () => { mounted = false; };
  }, [fetchUserActivity]);

  if (s.profile?.role !== 'admin') {
    return <Page title="Journal d’activité"><Text style={{ color: c.mute }}>Réservé aux administrateurs.</Text></Page>;
  }

  const actionLabels = {
    insert: 'Création',
    update: 'Modification',
    delete: 'Suppression',
    login: 'Connexion',
    logout: 'Déconnexion',
    'account.updated': 'Compte modifié',
    'payment.initiated': 'Paiement initié',
    'payment.confirmed': 'Paiement confirmé',
    'subscription.payment_initiated': 'Souscription initiée',
    'subscription.activated': 'Abonnement activé',
  };

  return (
    <Page title="Journal d’activité" sub="Modifications, connexions et paiements récents">
      {error ? <Text style={{ color: c.coral }}>{error}</Text> : null}
      <Card>
        {entries.map((entry) => (
          <Row
            key={entry.id}
            a={`${entry.actor?.full_name || entry.actor?.email || 'Compte système'} · ${actionLabels[entry.action] || entry.action}`}
            b={`${entry.entity_type}${entry.entity_id ? ` #${entry.entity_id.slice(0, 8)}` : ''} · ${new Date(entry.created_at).toLocaleString('fr-FR')}`}
          />
        ))}
        {!error && entries.length === 0 ? <Text style={{ color: c.mute }}>Aucune activité enregistrée.</Text> : null}
      </Card>
      <Text style={{ color: c.mute, fontSize: 12 }}>Le journal conserve les créations, modifications, suppressions, connexions et événements de facturation, sans enregistrer le contenu des messages ni les données complètes des lignes.</Text>
    </Page>
  );
}

// ============================================
// ADMIN PROPERTIES
// ============================================
export function AdminProperties({ navigation }) {
  const { s, fetchProperties, addProperty, removeProperty } = useStore();
  const [unit, setUnit] = useState('');
  const [rent, setRent] = useState('');
  const [desc, setDesc] = useState('');
  const [props, setProps] = useState([]);
  const [propertiesError, setPropertiesError] = useState('');
  const [saving, setSaving] = useState(false);
  const isOwner = s.profile?.role === 'owner';
  const propertyOwnerIds = managedOwnersFor(s, 'properties_tenants');
  const propertyOwnerKey = propertyOwnerIds.join(',');
  const [selectedOwnerId, setSelectedOwnerId] = useState(propertyOwnerIds[0] || '');

  useEffect(() => {
    if (propertyOwnerIds.length === 1) setSelectedOwnerId(propertyOwnerIds[0]);
    else if (!propertyOwnerIds.includes(selectedOwnerId)) setSelectedOwnerId('');
  }, [propertyOwnerKey, selectedOwnerId]);

  useEffect(() => {
    let mounted = true;
    (async () => {
      try {
        const p = await fetchProperties();
        if (mounted) {
          setProps(p);
          setPropertiesError('');
        }
      } catch (error) {
        if (mounted) setPropertiesError(error.message || 'Impossible de charger les logements.');
      }
    })();
    return () => { mounted = false; };
  }, [fetchProperties]);

  if (!s.canManage('properties_tenants')) {
    return <Page title="Accès refusé"><Text style={{ color: c.mute }}>Le propriétaire doit vous attribuer le droit de gérer les logements.</Text></Page>;
  }

  const handleAdd = async () => {
    if (saving) return;
    const label = unit.trim();
    const amount = Number(rent);
    if (!label || !Number.isFinite(amount) || amount <= 0) {
      return Alert.alert('Vérifiez les champs', 'Indiquez un logement et un loyer supérieur à zéro.');
    }
    if (props.some((p) => p.unit.toLowerCase() === label.toLowerCase() &&
      (isOwner || p.owner_id === selectedOwnerId))) {
      return Alert.alert('Logement existant', 'Ce logement est déjà enregistré.');
    }
    if (!isOwner && !selectedOwnerId) {
      return Alert.alert('Propriétaire requis', 'Sélectionnez le portefeuille propriétaire concerné.');
    }
    setSaving(true);
    try {
      await addProperty({ unit: label, rent: amount, description: desc, owner_id: selectedOwnerId || undefined });
      setUnit('');
      setRent('');
      setDesc('');
      const p = await fetchProperties();
      setProps(p);
      setPropertiesError('');
    } catch (error) {
      Alert.alert('Logement non enregistré', error.message || 'Impossible d’ajouter le logement.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <Page title={isOwner ? 'Mes logements' : 'Logements'} sub={`${props.length} logement(s) enregistré(s)`} right={<Btn kind="line" t="Déconnexion" onPress={s.signOut} />}>
      <Card>
        <Text style={{ fontSize: 17, fontWeight: '900', color: c.ink, marginBottom: 12 }}>Ajouter un logement</Text>
        {!isOwner && propertyOwnerIds.length > 1 ? (
          <View style={{ flexDirection: 'row', flexWrap: 'wrap' }}>
            {propertyOwnerIds.map((id) => (
              <Tag key={id} t={`Portefeuille ${id.slice(0, 8)}`} on={selectedOwnerId === id} onPress={() => setSelectedOwnerId(id)} />
            ))}
          </View>
        ) : null}
        <Field label="Nom / référence" placeholder="Ex. Appt A3" value={unit} onChangeText={setUnit} />
        <Field label={`Loyer mensuel (${currencyText(s.appSettings)})`} keyboardType="numeric" value={rent} onChangeText={setRent} />
        <Field label="Description" placeholder="Ex. 2 chambres, balcon" value={desc} onChangeText={setDesc} />
        <Btn t={saving ? 'Enregistrement...' : 'Ajouter le logement'} onPress={handleAdd} />
      </Card>
      <Card>
        <Text style={{ fontSize: 17, fontWeight: '900', color: c.ink }}>Parc immobilier</Text>
        {propertiesError ? <Text style={{ color: c.coral, marginTop: 8 }}>{propertiesError}</Text> : null}
        {props.map((p) => (
          <Row key={p.id} a={p.unit} b={`${p.tenant_id ? 'Occupé' : 'Vacant'} · ${fmt(p.rent)}`} right={
            p.tenant_id ? <Chip s="ok" /> : (
              <Btn small kind="coral" t="Retirer" onPress={() => {
                Alert.alert('Retirer ce logement ?', 'Cette action est définitive.', [
                  { text: 'Annuler', style: 'cancel' },
                  { text: 'Retirer', style: 'destructive', onPress: async () => {
                    try {
                      await removeProperty(p.id);
                      setProps(await fetchProperties());
                    } catch (error) {
                      Alert.alert('Logement non supprimé', error.message || 'Impossible de retirer le logement.');
                    }
                  } },
                ]);
              }} />
            )
          } />
        ))}
      </Card>
    </Page>
  );
}

// ============================================
// TENANTS (Owner view list)
// ============================================
export function Tenants({ navigation }) {
  const { s, fetchTenants } = useStore();
  const [tenants, setTenants] = useState([]);
  const [q, setQ] = useState('');
  const [filter, setFilter] = useState('active');
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState('');

  useEffect(() => {
    let mounted = true;
    (async () => {
      try {
        const t = await fetchTenants();
        if (mounted) {
          setTenants(t);
          setLoadError('');
        }
      } catch (error) {
        if (mounted) setLoadError(error.message || 'Impossible de charger les locataires.');
      } finally {
        if (mounted) setLoading(false);
      }
    })();
    return () => { mounted = false; };
  }, [fetchTenants]);

  const activeTenants = tenants.filter((tenant) => tenant.is_active !== false);
  const L = tenants.filter((tenant) => {
    const matchesSearch = `${tenant.full_name} ${tenant.properties?.unit || ''} ${tenant.phone || ''} ${tenant.email || ''}`.toLowerCase().includes(q.toLowerCase());
    const matchesFilter = filter === 'all' || (filter === 'active' ? tenant.is_active !== false : tenant.is_active === false);
    return matchesSearch && matchesFilter;
  });

  return (
    <Page title="Locataires" sub={`${activeTenants.length} actifs · ${tenants.length} dossiers`} right={s.canManage('properties_tenants') ? <Btn small t="+ Ajouter" onPress={() => navigation.navigate('AddTenant')} /> : null}>
      <Field label="Rechercher" placeholder="Nom ou logement" value={q} onChangeText={setQ} />
      <View style={{ flexDirection: 'row', flexWrap: 'wrap' }}>
        {[['active', 'Actifs'], ['archived', 'Archivés'], ['all', 'Tous']].map(([key, label]) => (
          <Tag key={key} t={label} on={filter === key} onPress={() => setFilter(key)} />
        ))}
      </View>
      {loadError ? <Text style={{ color: c.coral }}>{loadError}</Text> : null}
      <Card>
        {loading ? <ActivityIndicator color={c.green} /> : L.map((t) => (
          <Row
            key={t.id}
            a={t.full_name}
            b={`${t.properties?.unit || 'Aucun logement'} · ${t.is_active !== false ? 'Actif' : 'Archivé'}`}
            right={<Text style={{ color: t.is_active !== false ? '#027A48' : c.mute, fontWeight: '700' }}>{t.is_active !== false ? 'Actif' : 'Archivé'}</Text>}
            onPress={() => navigation.navigate('TenantDetail', { id: t.id })}
          />
        ))}
        {!loading && !L.length ? <Text style={{ color: c.mute, marginTop: 6 }}>Aucun locataire correspondant.</Text> : null}
      </Card>
    </Page>
  );
}

// ============================================
// TENANT DETAIL
// ============================================
export function TenantDetail({ route, navigation }) {
  const { s, fetchTenants, fetchProperties, fetchDues, fetchPayments, startTenantConversation, updateTenant, updateTenantPermissions } = useStore();
  const [tenant, setTenant] = useState(null);
  const [properties, setProperties] = useState([]);
  const [dues, setDues] = useState([]);
  const [payments, setPayments] = useState([]);
  const [permissions, setPermissions] = useState([]);
  const [savingPermissions, setSavingPermissions] = useState(false);
  const [tenantForm, setTenantForm] = useState({ full_name: '', phone: '', day: '5', property_id: '' });
  const [editing, setEditing] = useState(false);
  const [savingTenant, setSavingTenant] = useState(false);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState('');

  useEffect(() => {
    let mounted = true;
    (async () => {
      try {
        const [ts, propertyRows, d, p] = await Promise.all([
          fetchTenants(),
          fetchProperties(),
          fetchDues(),
          fetchPayments(),
        ]);
        const t = ts.find((x) => x.id === route.params.id);
        if (mounted) {
          setTenant(t);
          setProperties(propertyRows);
          setPermissions(t?.management_permissions || []);
          setTenantForm({
            full_name: t?.full_name || '',
            phone: t?.phone || '',
            day: String(t?.day || 5),
            property_id: t?.property_id || '',
          });
          setDues(d.filter((x) => x.tenant_id === t?.user_id));
          setPayments(p.filter((x) => x.tenant_id === t?.user_id));
          setLoadError('');
        }
      } catch (error) {
        if (mounted) setLoadError(error.message || 'Impossible de charger le dossier locataire.');
      } finally {
        if (mounted) setLoading(false);
      }
    })();
    return () => { mounted = false; };
  }, [fetchTenants, fetchProperties, fetchDues, fetchPayments, route.params.id]);

  if (loading) return <Page title="Dossier locataire"><ActivityIndicator color={c.green} /></Page>;
  if (loadError) return <Page title="Dossier indisponible"><Text style={{ color: c.coral }}>{loadError}</Text></Page>;

  const canViewManagedTenants = [
    'properties_tenants',
    'leases_dues',
    'payments',
    'maintenance',
    'announcements_messages',
  ].some(s.canManage);
  if (!tenant || (s.isTenant && tenant.user_id !== s.profile?.id && !canViewManagedTenants)) {
    return <Page title="Introuvable"><Text style={{ color: c.mute }}>Locataire introuvable ou accès non autorisé.</Text></Page>;
  }

  const tenantDues = dues.filter((d) => d.tenant_id === tenant.user_id);
  const late = tenantDues.filter((d) => st(d) === 'late');
  const canEditTenant = s.canManage('properties_tenants');
  const togglePermission = (permission) => {
    setPermissions((current) => current.includes(permission)
      ? current.filter((value) => value !== permission)
      : [...current, permission]);
  };
  const saveTenant = async () => {
    setSavingTenant(true);
    try {
      const saved = await updateTenant(tenant.id, {
        full_name: tenantForm.full_name,
        phone: tenantForm.phone,
        day: Number(tenantForm.day),
        property_id: tenantForm.property_id,
        is_active: true,
      });
      const updated = {
        ...tenant,
        ...saved,
        properties: properties.find((property) => property.id === saved.property_id) || tenant.properties,
      };
      setTenant(updated);
      setTenantForm({
        full_name: updated.full_name,
        phone: updated.phone || '',
        day: String(updated.day || 5),
        property_id: updated.property_id || '',
      });
      setEditing(false);
      Alert.alert('Dossier mis à jour', 'Les informations du locataire ont été enregistrées.');
    } catch (error) {
      Alert.alert('Mise à jour impossible', error.message || 'Impossible de modifier ce dossier.');
    } finally {
      setSavingTenant(false);
    }
  };
  const archiveTenant = () => Alert.alert(
    'Archiver ce locataire ?',
    'Le dossier sera archivé et le logement libéré. Le compte locataire restera actif pour consulter son historique; les baux, paiements et reçus seront conservés.',
    [
      { text: 'Annuler', style: 'cancel' },
      {
        text: 'Archiver',
        style: 'destructive',
        onPress: async () => {
          try {
            await updateTenant(tenant.id, {
              full_name: tenant.full_name,
              phone: tenant.phone,
              day: tenant.day,
              property_id: tenant.property_id,
              is_active: false,
            });
            setTenant((current) => ({ ...current, is_active: false }));
            Alert.alert('Dossier archivé', 'Le logement a été libéré et le compte garde accès à son historique.');
          } catch (error) {
            Alert.alert('Archivage impossible', error.message || 'Impossible d’archiver ce dossier.');
          }
        },
      },
    ],
  );

  return (
    <Page title={tenant.full_name} sub={`${tenant.properties?.unit || 'Aucun logement attribué'} · ${tenant.is_active !== false ? 'Actif' : 'Archivé'}`}
      right={canEditTenant ? <Btn small kind="line" t={editing ? 'Annuler' : 'Modifier'} onPress={() => setEditing((current) => !current)} /> : null}>
      {editing && canEditTenant ? <Card>
        <Text style={{ fontWeight: '900', fontSize: 17, color: c.ink }}>Modifier le dossier</Text>
        <Field label="Nom complet" value={tenantForm.full_name} onChangeText={(value) => setTenantForm((current) => ({ ...current, full_name: value }))} />
        <Field label="Téléphone" value={tenantForm.phone} onChangeText={(value) => setTenantForm((current) => ({ ...current, phone: value }))} keyboardType="phone-pad" />
        <Field label="E-mail du compte (modification via le compte locataire)" value={tenant.email || ''} editable={false} />
        <Field label="Jour d’échéance (1-28)" value={tenantForm.day} onChangeText={(value) => setTenantForm((current) => ({ ...current, day: value }))} keyboardType="numeric" />
        <Text style={{ color: c.ink, fontWeight: '700', marginBottom: 8 }}>Logement attribué</Text>
        <View style={{ flexDirection: 'row', flexWrap: 'wrap' }}>
          {properties.filter((property) => property.is_active !== false && (!property.tenant_id || property.tenant_id === tenant.user_id)).map((property) => (
            <Tag
              key={property.id}
              t={`${property.unit} · ${fmt(property.rent)}`}
              on={tenantForm.property_id === property.id}
              onPress={() => setTenantForm((current) => ({ ...current, property_id: property.id }))}
            />
          ))}
        </View>
        <Text style={{ color: c.mute, fontSize: 12, marginBottom: 8 }}>Un changement de logement clôt le bail actif et enregistre le nouveau logement sans effacer l’historique.</Text>
        <Btn t={savingTenant ? 'Enregistrement...' : 'Enregistrer les modifications'} onPress={saveTenant} />
      </Card> : null}
      <Card>
        <Row a="Loyer" right={<Text style={{ fontWeight: '800', color: c.ink }}>{fmt(tenant.properties?.rent || 0)}</Text>} />
        <Row a="Échéance" right={<Text style={{ fontWeight: '800', color: c.ink }}>Le {tenant.day} du mois</Text>} />
        <Row a="Statut" right={<Text style={{ color: tenant.is_active !== false ? '#027A48' : c.mute, fontWeight: '700' }}>{tenant.is_active !== false ? 'Actif' : 'Archivé'}</Text>} />
        <Row a="Téléphone" right={<Text style={{ fontWeight: '800', color: c.ink }}>{tenant.phone || '—'}</Text>} />
        <Row a="Email" right={<Text style={{ fontWeight: '800', color: c.ink }}>{tenant.email || '—'}</Text>} />
      </Card>
      {canEditTenant && !editing && tenant.is_active !== false ? (
        <Btn kind="coral" t="Archiver le dossier en conservant l’historique" onPress={archiveTenant} />
      ) : null}
      {s.isOwner ? (
        <Card>
          <Text style={{ fontWeight: '900', fontSize: 17, color: c.ink }}>Droits facultatifs de ce locataire</Text>
          <Text style={{ color: c.mute, marginTop: 4 }}>Les droits sont associés à ce compte locataire et restent limités à vos logements.</Text>
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', marginTop: 8 }}>
            {TENANT_PERMISSIONS.map(([permission, label]) => (
              <Tag key={permission} t={label} on={permissions.includes(permission)} onPress={() => togglePermission(permission)} />
            ))}
          </View>
          <Btn t={savingPermissions ? 'Enregistrement...' : 'Enregistrer les droits'} onPress={async () => {
            setSavingPermissions(true);
            try {
              const saved = await updateTenantPermissions(tenant.id, permissions);
              setPermissions(saved.management_permissions || []);
              setTenant((current) => ({ ...current, management_permissions: saved.management_permissions || [] }));
              Alert.alert('Droits enregistrés', 'Les autorisations du locataire ont été mises à jour.');
            } catch (error) {
              Alert.alert('Mise à jour impossible', error.message || 'Impossible de modifier les droits.');
            } finally {
              setSavingPermissions(false);
            }
          }} />
        </Card>
      ) : null}
      <View style={{ flexDirection: 'row', gap: 8 }}>
        {s.canManage('announcements_messages') ? <Btn style={{ flex: 1 }} t="Message" onPress={async () => {
          try {
            const conversationId = await startTenantConversation(tenant.user_id);
            navigation.navigate('Chat', { k: conversationId });
          } catch (error) {
            Alert.alert('Conversation indisponible', error.message || 'Impossible de contacter ce locataire.');
          }
        }} /> : null}
        {s.canManage('leases_dues') ? <Btn kind="lime" style={{ flex: 1 }} t="+ Facture" onPress={() => navigation.navigate('AddDue', { tid: tenant.user_id })} /> : null}
      </View>
      {tenant.phone ? (
        <View style={{ flexDirection: 'row', gap: 8 }}>
          <Btn small kind="line" style={{ flex: 1 }} t="Appeler" onPress={() => openContact(tenant.phone, 'call')} />
          <Btn small kind="lime" style={{ flex: 1 }} t="WhatsApp" onPress={() => openContact(tenant.phone, 'whatsapp')} />
        </View>
      ) : <Text style={{ color: c.mute }}>Aucun numéro de téléphone renseigné.</Text>}
      {s.canManage('payments') ? <Card>
        <Text style={{ fontWeight: '900', fontSize: 17, color: c.ink }}>Historique des paiements</Text>
        {payments.length ? (
          payments.map((p) => (
            <Row key={p.id} a={`${p.label || p.type || 'Paiement'} · ${fmt(p.amount)}`} b={`${p.mode} · ${new Date(p.paid_at || p.created_at).toLocaleDateString('fr-FR')}`} right={<Btn small kind="lime" t="PDF" onPress={() => shareReceipt(p, tenant)} />} />
          ))
        ) : (
          <Text style={{ color: c.mute, marginTop: 6 }}>Aucun paiement.</Text>
        )}
      </Card> : null}
      {s.canManage('leases_dues') || s.canManage('payments') ? <Card>
        <Text style={{ fontWeight: '900', fontSize: 17, color: c.ink }}>Échéances</Text>
        {tenantDues.length ? (
          tenantDues.map((d) => (
            <Row
              key={d.id}
              a={d.type}
              b={`${d.due_date} · ${fmt(d.amount)}`}
              right={<View style={{ alignItems: 'flex-end', gap: 6 }}>
                <Chip s={st(d)} />
                {!s.isTenant && st(d) === 'late' ? <Btn small kind="coral" t="Rappel" onPress={() => shareDueReminder(tenant, d)} /> : null}
              </View>}
              onPress={st(d) !== 'ok' && (s.isTenant || s.canManage('payments')) ? () => navigation.navigate('Pay', { did: d.id }) : undefined}
            />
          ))
        ) : (
          <Text style={{ color: c.mute, marginTop: 6 }}>Aucune échéance.</Text>
        )}
      </Card> : null}
    </Page>
  );
}

// ============================================
// ADD TENANT
// ============================================
export function AddTenant({ navigation }) {
  const { s, addTenant, fetchProperties } = useStore();
  const [f, setF] = useState({ name: '', unit: '', rent: '', day: '5', phone: '', email: '' });
  const [props, setProps] = useState([]);
  const [propertiesError, setPropertiesError] = useState('');
  const [inviting, setInviting] = useState(false);
  const [invitation, setInvitation] = useState(null);
  const set = (k) => (v) => setF({ ...f, [k]: v });

  useEffect(() => {
    let mounted = true;
    const loadVacantProperties = async () => {
      try {
        const p = await fetchProperties();
        if (mounted) {
          setProps(p.filter((x) => !x.tenant_id && x.is_active !== false));
          setPropertiesError('');
        }
      } catch (error) {
        if (mounted) setPropertiesError(error.message || 'Impossible de charger les logements.');
      }
    };
    loadVacantProperties();
    const unsubscribe = navigation.addListener('focus', loadVacantProperties);
    return () => {
      mounted = false;
      unsubscribe();
    };
  }, [fetchProperties, navigation]);

  if (!s.canManage('properties_tenants')) {
    return <Page title="Accès refusé"><Text style={{ color: c.mute }}>Le propriétaire doit vous attribuer le droit de gérer les logements.</Text></Page>;
  }

  if (invitation) {
    const message = `Bonjour ${invitation.fullName}, votre compte locataire AHOE est prêt. Ouvrez ce lien pour activer votre compte et définir votre mot de passe : ${invitation.url}`;
    const shareWithWhatsApp = async () => {
      const digits = invitation.phone.replace(/\D/g, '');
      const url = `https://wa.me/${digits}?text=${encodeURIComponent(message)}`;
      try {
        await Linking.openURL(url);
      } catch (error) {
        Alert.alert('WhatsApp indisponible', error.message || 'Impossible d’ouvrir WhatsApp. Utilisez le partage avec une autre application.');
      }
    };
    const shareWithAnotherApp = async () => {
      try {
        await Share.share({ title: 'Invitation locataire AHOE', message });
      } catch (error) {
        Alert.alert('Partage indisponible', error.message || 'Le partage n’a pas pu être ouvert. Vous pouvez sélectionner et copier le lien affiché.');
      }
    };

    return (
      <Page title="Invitation créée" sub={`${invitation.unit} · ${invitation.fullName}`}>
        <Card>
          <Text style={{ color: c.ink, fontWeight: '800', fontSize: 16 }}>Le compte locataire est créé.</Text>
          <Text style={{ color: c.mute, marginTop: 8 }}>
            Partagez ce lien. Le locataire pourra confirmer ou corriger son nom et son téléphone, puis activer son compte en choisissant un mot de passe. Le lien est à usage unique et peut expirer selon les réglages Supabase Auth.
          </Text>
          <Text selectable style={{ color: c.green, marginTop: 12, lineHeight: 20 }}>{invitation.url}</Text>
        </Card>
        <Btn kind="lime" t="Copier le lien d’invitation" onPress={async () => {
          try {
            await Clipboard.setStringAsync(invitation.url);
            Alert.alert('Lien copié', 'Le lien d’invitation est dans le presse-papiers.');
          } catch (error) {
            Alert.alert('Copie impossible', error.message || 'Sélectionnez le lien affiché pour le copier.');
          }
        }} />
        <Btn t="Ouvrir WhatsApp" onPress={shareWithWhatsApp} />
        <Btn kind="line" t="Partager via une autre application" onPress={shareWithAnotherApp} />
        <Btn kind="lime" t="Terminé" onPress={() => navigation.goBack()} />
      </Page>
    );
  }

  return (
    <Page title="Nouveau locataire">
      <Field label="Nom complet" value={f.name} onChangeText={set('name')} />
      <Field label="Email" value={f.email} onChangeText={set('email')} keyboardType="email-address" autoCapitalize="none" />
      <Field label="Téléphone (format international, ex. +22890123456)" value={f.phone} onChangeText={set('phone')} keyboardType="phone-pad" />
      <Field label="Logement" placeholder="Sélectionnez un logement vacant" value={f.unit} onChangeText={set('unit')} />
      {propertiesError ? <Text style={{ color: c.coral, marginBottom: 8 }}>{propertiesError}</Text> : null}
      {props.length ? (
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginBottom: 12 }}>
          {props.map((p) => (
            <Tag key={p.id} t={p.unit} on={f.unit === p.unit} onPress={() => setF({ ...f, unit: p.unit, rent: String(p.rent) })} />
          ))}
        </View>
      ) : !propertiesError ? (
        <View style={{ marginBottom: 12 }}>
          <Text style={{ color: c.mute, marginBottom: 8 }}>Aucun logement vacant. Ajoutez d’abord un logement pour pouvoir l’attribuer.</Text>
          <Btn small kind="line" t="Créer un logement" onPress={() => navigation.navigate('AdminProperties')} />
        </View>
      ) : null}
      <Field label={`Loyer (${currencyText(s.appSettings)})`} keyboardType="numeric" value={f.rent} onChangeText={set('rent')} />
      <Field label="Jour d’échéance (1-28)" keyboardType="numeric" value={f.day} onChangeText={set('day')} />
      <Btn t={inviting ? 'Envoi de l’invitation...' : 'Inviter et attribuer le logement'} onPress={async () => {
        const rent = Number(f.rent);
        const day = Number(f.day);
        const unit = f.unit.trim();
        const email = f.email.trim().toLowerCase();
        const phone = f.phone.trim();
        if (!f.name.trim() || !email.includes('@') || !/^\+[1-9]\d{7,14}$/.test(phone) || !unit ||
          !Number.isFinite(rent) || rent <= 0 || !Number.isInteger(day) || day < 1 || day > 28) {
          return Alert.alert('Vérifiez les champs', 'Renseignez un nom, un e-mail valide, un téléphone au format international, un logement, un loyer positif et un jour entre 1 et 28.');
        }
        const p = props.find((x) => x.unit.toLowerCase() === unit.toLowerCase());
        if (!p) return Alert.alert('Logement introuvable', 'Sélectionnez un logement vacant.');
        setInviting(true);
        try {
          const result = await addTenant({ full_name: f.name.trim(), property_id: p.id, rent, day, phone, email });
          setInvitation({
            url: result.invite_url,
            fullName: f.name.trim(),
            phone,
            unit: p.unit,
          });
        } catch (error) {
          Alert.alert('Invitation impossible', error.message || 'Le locataire n’a pas été invité.');
        } finally {
          setInviting(false);
        }
      }} />
    </Page>
  );
}

// ============================================
// ADD DUE
// ============================================
export function AddDue({ route, navigation }) {
  const { s, addDue, fetchTenants } = useStore();
  const [tenants, setTenants] = useState([]);
  const [tid, setTid] = useState(route.params?.tid || '');
  const [type, setType] = useState('Électricité');
  const [amount, setAmount] = useState('');
  const [due, setDue] = useState(iso(10));
  const [label, setLabel] = useState('');

  useEffect(() => {
    let mounted = true;
    (async () => {
      const t = await fetchTenants();
      if (mounted) {
        setTenants(t);
        if (!route.params?.tid) setTid(t[0]?.user_id || '');
      }
    })();
    return () => { mounted = false; };
  }, [fetchTenants, route.params?.tid]);

  if (!s.canManage('leases_dues')) return null;
  if (!tid) return <Page title="Nouvelle facture"><Text style={{ color: c.mute }}>Aucun locataire disponible.</Text></Page>;

  return (
    <Page title="Nouvelle facture">
      <Text style={{ fontWeight: '800', color: c.ink }}>Locataire</Text>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap' }}>
        {tenants.map((t) => (
          <Tag key={t.id} t={t.full_name} on={tid === t.user_id} onPress={() => setTid(t.user_id)} />
        ))}
      </View>
      <Text style={{ fontWeight: '800', color: c.ink }}>Type</Text>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap' }}>
        {TYPES.map((x) => (
          <Tag key={x} t={x} on={type === x} onPress={() => setType(x)} />
        ))}
      </View>
      <Field label={`Montant (${currencyText(s.appSettings)})`} keyboardType="numeric" value={amount} onChangeText={setAmount} />
      <Field label="Libellé" placeholder="Ex. Loyer janvier 2027" value={label} onChangeText={setLabel} />
      <Field label="Date limite (AAAA-MM-JJ)" value={due} onChangeText={setDue} />
      <Btn t="Créer et notifier" onPress={async () => {
        const value = Number(amount);
        if (!tid || !Number.isFinite(value) || value <= 0 || !validDate(due)) {
          return Alert.alert('Vérifiez les champs', 'Choisissez un locataire, un montant positif et une date réelle.');
        }
        const tenant = tenants.find((item) => item.user_id === tid);
        try {
          await addDue({
            tenant_id: tid,
            property_id: tenant?.property_id || null,
            type,
            label: label.trim() || type,
            amount: value,
            due_date: due,
          });
          navigation.goBack();
        } catch (error) {
          Alert.alert('Facture non créée', error.message || 'Impossible de créer cette facture.');
        }
      }} />
    </Page>
  );
}

// ============================================
// DUES
// ============================================
export function Dues({ navigation }) {
  const { s, fetchDues, genMonthlyDues } = useStore();
  const [dues, setDues] = useState([]);
  const [f, setF] = useState('Tous');

  useEffect(() => {
    let mounted = true;
    (async () => {
      const d = await fetchDues();
      if (mounted) setDues(d);
    })();
    return () => { mounted = false; };
  }, [fetchDues]);

  const all = s.profile?.role !== 'tenant' || s.canManage('leases_dues') || s.canManage('payments');
  const L = dues.filter((d) => (all || d.tenant_id === s.profile?.id) && (f === 'Tous' || d.type === f)).sort((a, b) => (a.due_date > b.due_date ? 1 : -1));
  const overdue = L.filter((d) => st(d) === 'late');
  const admin = s.canManage('leases_dues');

  return (
    <Page title={all ? 'Échéances' : 'Factures'} sub="Loyers, factures et charges" right={
      admin ? (
        <Btn small kind="lime" t="Générer" onPress={async () => {
          const count = await genMonthlyDues();
          Alert.alert('Échéances', count ? `${count} loyer(s) créé(s).` : 'Aucun loyer à générer.');
          const d = await fetchDues();
          setDues(d);
        }} />
      ) : null
    }>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap' }}>
        {['Tous', ...TYPES.slice(0, 4)].map((x) => (
          <Tag key={x} t={x} on={f === x} onPress={() => setF(x)} />
        ))}
      </View>
      <Card>
        {L.length ? (
          L.map((d) => (
            <Row
              key={d.id}
              a={`${d.type}${all ? ' · ' + (d.tenants?.full_name || 'Locataire') : ''}`}
              b={`${d.due_date} · ${fmt(Number(d.amount) - Number(d.paid || 0))} restant`}
              right={<Chip s={st(d)} />}
              onPress={st(d) !== 'ok' && (s.isTenant || s.canManage('payments')) ? () => navigation.navigate('Pay', { did: d.id }) : undefined}
            />
          ))
        ) : (
          <Text style={{ color: c.mute }}>Rien à afficher.</Text>
        )}
      </Card>
      {admin && overdue.length > 0 && (
        <Btn t={`Relancer tous les retards (${overdue.length})`} onPress={() => {
          Alert.alert('Rappels envoyés', `${overdue.length} échéance(s) en retard ont été signalées.`);
        }} />
      )}
    </Page>
  );
}

// ============================================
// PAY
// ============================================
export function Pay({ route, navigation }) {
  const { s, addPayment, fetchDues } = useStore();
  const [dues, setDues] = useState([]);
  const [pendingPaymentId, setPendingPaymentId] = useState(null);
  const [verifyingPayment, setVerifyingPayment] = useState(false);
  const d = dues.find((x) => x.id === route.params.did);
  const tenantName = d?.tenants?.full_name || 'Locataire';
  const rest = d ? Number(d.amount) - Number(d.paid || 0) : 0;
  const isTenantPayer = s.isTenant && !s.canManage('payments');
  const [amount, setAmount] = useState(String(rest));
  const [mode, setMode] = useState(isTenantPayer ? 'feda_pay' : 'mobile_money');
  const [ref, setRef] = useState('');

  useEffect(() => {
    let mounted = true;
    (async () => {
      const d = await fetchDues();
      if (mounted) setDues(d);
    })();
    return () => { mounted = false; };
  }, [fetchDues, route.params.did]);

  if (!d || (isTenantPayer && d.tenant_id !== s.profile?.id)) {
    return <Page title="Introuvable"><Text style={{ color: c.mute }}>Échéance introuvable ou accès non autorisé.</Text></Page>;
  }

  const modeLabel = PAY_MODES.find((m) => m.key === mode)?.label || mode;
  const enabledPayModes = PAY_MODES.filter((paymentMode) => {
    if (isTenantPayer) {
      if (paymentMode.key === 'feda_pay') return s.appSettings?.payment_providers?.fedapay === true;
      if (paymentMode.key === 'cinet_pay') return s.appSettings?.payment_providers?.cinetpay === true;
      return false;
    }
    return ['mobile_money', 'cash', 'bank_transfer'].includes(paymentMode.key);
  });
  useEffect(() => {
    if (enabledPayModes.length && !enabledPayModes.some((paymentMode) => paymentMode.key === mode)) {
      setMode(enabledPayModes[0].key);
    }
  }, [enabledPayModes, mode]);

  return (
    <Page title={!isTenantPayer ? 'Enregistrer un paiement' : 'Payer'} sub={`${tenantName} · ${d.type}`}>
      <Card style={{ backgroundColor: c.lime }}>
        <Text style={{ color: c.ink }}>Reste à payer</Text>
        <Text style={{ fontSize: 30, fontWeight: '900', color: c.ink }}>{fmt(rest)}</Text>
        <Text style={{ color: c.ink }}>Avant le {d.due_date}</Text>
      </Card>
      <Field label={`Montant (${currencyText(s.appSettings)})`} keyboardType="numeric" value={amount} onChangeText={setAmount} />
      <Text style={{ fontWeight: '800', color: c.ink, marginTop: 8, marginBottom: 6 }}>Mode de paiement</Text>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap' }}>
        {enabledPayModes.map((m) => (
          <Tag key={m.key} t={m.label} on={mode === m.key} onPress={() => setMode(m.key)} />
        ))}
      </View>
      {isTenantPayer && enabledPayModes.length === 0 ? (
        <Text style={{ color: c.mute, fontSize: 12, marginTop: 6 }}>Aucun paiement en ligne n’est activé. Contactez votre propriétaire pour enregistrer un paiement manuel.</Text>
      ) : null}
      {s.appSettingsError ? <Text style={{ color: c.coral, fontSize: 12, marginTop: 6 }}>Les options de paiement en ligne ne sont pas disponibles tant que la configuration du site ne peut pas être chargée.</Text> : null}
      {!isTenantPayer ? <Field label="Référence (facultatif)" value={ref} onChangeText={setRef} /> : null}
      {isTenantPayer && pendingPaymentId ? (
        <Btn kind="line" t={verifyingPayment ? 'Vérification...' : 'Vérifier le paiement'} onPress={async () => {
          setVerifyingPayment(true);
          try {
            const result = await verifyRentPayment(pendingPaymentId);
            if (result.status === 'paid') {
              Alert.alert('Paiement confirmé', 'Le paiement a été enregistré.');
              navigation.goBack();
            } else {
              Alert.alert('Paiement en attente', 'Le prestataire n’a pas encore confirmé le paiement.');
            }
          } catch (error) {
            Alert.alert('Vérification impossible', error.message || 'Impossible de vérifier le paiement.');
          } finally {
            setVerifyingPayment(false);
          }
        }} />
      ) : null}
      <Btn t={s.isTenant && !enabledPayModes.length ? 'Paiement en ligne indisponible' : 'Valider le paiement'} onPress={async () => {
        if (isTenantPayer && !enabledPayModes.length) return;
        const a = +amount;
        if (!Number.isSafeInteger(a) || !(a > 0) || a > rest) return Alert.alert('Montant invalide', `Entrez un montant entier entre 1 et ${rest}.`);

        const isOnline = mode === 'feda_pay' || mode === 'cinet_pay';

        if (isTenantPayer && isOnline) {
          try {
            const result = await initiateRentPayment(d.id, a, mode === 'feda_pay' ? 'fedapay' : 'cinetpay');
            setPendingPaymentId(result.payment_id);
            await Linking.openURL(result.checkout_url);
            Alert.alert('Paiement initié', 'Terminez le paiement chez le prestataire, puis revenez ici pour vérifier la confirmation.');
          } catch (err) {
            Alert.alert('Erreur de paiement', err.message || 'Impossible d’initier le paiement.');
          }
        } else {
          try {
            await addPayment({
              due_id: d.id,
              tenant_id: d.tenant_id,
              amount: a,
              mode,
              reference: ref || undefined,
            });
            Alert.alert('Paiement enregistré', 'Un reçu est disponible dans l’onglet Reçus.');
            navigation.goBack();
          } catch (err) {
            Alert.alert('Paiement non enregistré', err.message || 'Impossible d’enregistrer le paiement.');
          }
        }
      }} />
      <Text style={{ color: c.mute, fontSize: 12, marginTop: 12 }}>
        {isTenantPayer ? 'Les paiements en ligne sont initiés et confirmés par le serveur; aucune clé privée n’est stockée dans l’application.' : 'Les paiements manuels sont enregistrés par le propriétaire ou un locataire autorisé.'}
      </Text>
    </Page>
  );
}

// ============================================
// THREADS
// ============================================
export function Threads({ navigation }) {
  const { s, fetchConversations, fetchAnnouncements, setAnnouncementPinned, fetchCommunicationContacts, startTenantConversation } = useStore();
  const [convs, setConvs] = useState([]);
  const [announcements, setAnnouncements] = useState([]);
  const [contacts, setContacts] = useState([]);
  const [q, setQ] = useState('');

  useEffect(() => {
    let mounted = true;
    (async () => {
      const c = await fetchConversations();
      if (mounted) setConvs(c);
    })();
    return () => { mounted = false; };
  }, [fetchConversations]);

  useEffect(() => {
    let mounted = true;
    const loadAnnouncements = () => fetchAnnouncements()
      .then((rows) => { if (mounted) setAnnouncements(rows); })
      .catch((error) => Alert.alert('Annonces indisponibles', error.message || 'Impossible de charger les annonces.'));
    loadAnnouncements();
    const unsubscribe = navigation.addListener('focus', loadAnnouncements);
    return () => { mounted = false; unsubscribe(); };
  }, [fetchAnnouncements, navigation]);

  useEffect(() => {
    if (!s.canManage('announcements_messages')) return undefined;
    let mounted = true;
    fetchCommunicationContacts()
      .then((rows) => { if (mounted) setContacts(rows); })
      .catch((error) => { if (mounted) Alert.alert('Contacts indisponibles', error.message || 'Impossible de charger les locataires.'); });
    return () => { mounted = false; };
  }, [fetchCommunicationContacts, s.canManage]);

  const all = s.isOwner || s.canManage('announcements_messages');
  const filtered = convs.filter((conversation) => {
    const partner = conversation.participant_a === s.profile?.id
      ? conversation.participant_b_profile?.full_name
      : conversation.participant_a_profile?.full_name;
    return (partner || conversation.group_name || '').toLowerCase().includes(q.toLowerCase());
  });

  return (
    <Page title="Messages" sub="Conversations et annonces" right={all ? <Btn small t="+ Nouveau" onPress={() => navigation.navigate('Announcement')} /> : null}>
      <Field label="" placeholder="Rechercher une conversation" value={q} onChangeText={setQ} />
      {s.canManage('announcements_messages') ? <Card>
        <Text style={{ fontSize: 17, fontWeight: '900', color: c.ink }}>Contacter un locataire</Text>
        {contacts.map((contact) => (
          <Row
            key={contact.user_id || contact.id}
            a={contact.full_name}
            b={contact.properties?.unit || 'Locataire'}
            onPress={async () => {
              try {
                const conversationId = await startTenantConversation(contact.user_id);
                navigation.navigate('Chat', { k: conversationId });
              } catch (error) {
                Alert.alert('Conversation indisponible', error.message || 'Impossible de contacter ce locataire.');
              }
            }}
          />
        ))}
        {!contacts.length ? <Text style={{ color: c.mute, marginTop: 6 }}>Aucun locataire actif.</Text> : null}
      </Card> : null}
      <Card>
        <Text style={{ fontSize: 17, fontWeight: '900', color: c.ink }}>Annonces</Text>
        {announcements.map((announcement) => (
          <View key={announcement.id} style={{ borderBottomWidth: 1, borderColor: c.line, paddingVertical: 10 }}>
            <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
              <Text style={{ color: c.ink, fontWeight: '900', flex: 1 }}>{announcement.is_pinned ? '📌 ' : ''}{announcement.title}</Text>
              {all ? (
                <Btn
                  small
                  kind="line"
                  t={announcement.is_pinned ? 'Épinglée' : 'Épingler'}
                  onPress={async () => {
                    try {
                      const updated = await setAnnouncementPinned(announcement.id, !announcement.is_pinned);
                      setAnnouncements((current) => current.map((item) => item.id === updated.id ? updated : item));
                    } catch (error) {
                      Alert.alert('Modification impossible', error.message || 'Impossible d’épingler l’annonce.');
                    }
                  }}
                />
              ) : null}
            </View>
            <Text style={{ color: c.mute, marginTop: 4 }}>{announcement.content}</Text>
            <Text style={{ color: c.mute, fontSize: 11, marginTop: 4 }}>{announcement.created_at?.slice(0, 10)}</Text>
          </View>
        ))}
        {!announcements.length ? <Text style={{ color: c.mute, marginTop: 6 }}>Aucune annonce.</Text> : null}
      </Card>
      <Card>
        {filtered.length ? (
          filtered.map((conversation) => {
            const partner = conversation.participant_a === s.profile?.id
              ? conversation.participant_b_profile?.full_name
              : conversation.participant_a_profile?.full_name;
            return (
            <Row
              key={conversation.id}
              a={partner || conversation.group_name || 'Conversation'}
              b="Dernier message"
              onPress={() => navigation.navigate('Chat', { k: conversation.id })}
            />
          ); })
        ) : (
          <Text style={{ color: c.mute }}>Aucune conversation.</Text>
        )}
      </Card>
    </Page>
  );
}

// ============================================
// ANNOUNCEMENT
// ============================================
export function Announcement({ navigation }) {
  const { s, addAnnouncement } = useStore();
  const [text, setText] = useState('');
  const [title, setTitle] = useState('');
  const [targetRole, setTargetRole] = useState(s.isTenant ? 'tenant' : 'all');
  const announcementOwnerIds = managedOwnersFor(s, 'announcements_messages');
  const announcementOwnerKey = announcementOwnerIds.join(',');
  const [selectedOwnerId, setSelectedOwnerId] = useState(announcementOwnerIds[0] || '');
  const [isPinned, setIsPinned] = useState(false);
  const [publishing, setPublishing] = useState(false);

  useEffect(() => {
    if (announcementOwnerIds.length === 1) setSelectedOwnerId(announcementOwnerIds[0]);
    else if (!announcementOwnerIds.includes(selectedOwnerId)) setSelectedOwnerId('');
  }, [announcementOwnerKey, selectedOwnerId]);

  if (!s.canManage('announcements_messages')) {
    return <Page title="Accès refusé"><Text style={{ color: c.mute }}>Réservé aux propriétaires et administrateurs.</Text></Page>;
  }

  return (
    <Page title="Nouvelle annonce" sub="Publiez une information ciblée par rôle.">
      <Field label="Titre" value={title} onChangeText={setTitle} />
      <Field label="Message" placeholder="Ex. Coupure d’eau jeudi de 9 h à 12 h." value={text} onChangeText={setText} multiline numberOfLines={5} textAlignVertical="top" />
      <Text style={{ color: c.ink, fontWeight: '800', marginBottom: 8 }}>Audience</Text>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap' }}>
        {[
          ['all', 'Tout le monde de mon portefeuille'],
          ...(!s.isTenant ? [['owner', 'Propriétaires']] : []),
          ['tenant', 'Locataires'],
        ].map(([role, label]) => (
          <Tag key={role} t={label} on={targetRole === role} onPress={() => setTargetRole(role)} />
        ))}
      </View>
      {s.isTenant && announcementOwnerIds.length > 1 ? (
        <View style={{ flexDirection: 'row', flexWrap: 'wrap' }}>
          {announcementOwnerIds.map((id) => (
            <Tag key={id} t={`Portefeuille ${id.slice(0, 8)}`} on={selectedOwnerId === id} onPress={() => setSelectedOwnerId(id)} />
          ))}
        </View>
      ) : null}
      <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
        <Text style={{ color: c.ink, flex: 1 }}>Épingler l’annonce en haut de la liste</Text>
        <Switch value={isPinned} onValueChange={setIsPinned} />
      </View>
      <Btn t={publishing ? 'Publication...' : 'Publier l’annonce'} onPress={async () => {
        if (!title.trim() || !text.trim()) return Alert.alert('Champs requis', 'Saisissez un titre et le contenu de l’annonce.');
        setPublishing(true);
        try {
          await addAnnouncement({
            title: title.trim(),
            content: text.trim(),
            target_role: targetRole,
            is_pinned: isPinned,
            owner_id: selectedOwnerId || undefined,
          });
          navigation.goBack();
        } catch (error) {
          Alert.alert('Publication impossible', error.message || 'Impossible de publier l’annonce.');
        } finally {
          setPublishing(false);
        }
      }} />
    </Page>
  );
}

// ============================================
// CHAT
// ============================================
export function Chat({ route, navigation }) {
  const { k } = route.params;
  const { s, canAccessConversation, fetchMessages, sendMessage, markConversationRead } = useStore();
  const [t, setT] = useState('');
  const [messages, setMessages] = useState([]);
  const [accessible, setAccessible] = useState(null);
  const [chatError, setChatError] = useState('');
  const [scrollRef, setScrollRef] = useState(null);

  useEffect(() => {
    let mounted = true;
    setAccessible(null);
    setChatError('');
    (async () => {
      const hasAccess = await canAccessConversation(k);
      if (!hasAccess) {
        if (mounted) setAccessible(false);
        return;
      }
      const m = await fetchMessages(k);
      if (mounted) {
        setMessages(m);
        setAccessible(true);
      }
      await markConversationRead(k);
    })().catch((error) => {
      if (mounted) {
        setChatError(error.message || 'Impossible de charger cette conversation.');
        setAccessible(false);
      }
    });
    return () => { mounted = false; };
  }, [canAccessConversation, fetchMessages, markConversationRead, k]);

  const me = s.profile?.id;
  const M = accessible ? messages : [];

  const send = async () => {
    if (!t.trim()) return;
    try {
      const message = await sendMessage(k, t.trim(), null);
      setMessages((current) => [...current, message]);
      setT('');
    } catch (error) {
      Alert.alert('Message non envoyé', error.message || 'Impossible d’envoyer ce message.');
    }
  };

  if (accessible === null) return <Page title="Conversation"><ActivityIndicator color={c.green} /></Page>;
  if (!accessible) return <Page title="Conversation indisponible"><Text style={{ color: c.mute }}>{chatError || 'Vous n’avez pas accès à cette conversation.'}</Text></Page>;

  return (
    <Page title={k === 'all' ? 'Annonces' : 'Conversation'} scroll={false}>
      <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === 'ios' ? 'padding' : undefined} keyboardVerticalOffset={90}>
        <FlatList
          data={M}
          keyExtractor={(m) => m.id}
          contentContainerStyle={{ gap: 8 }}
          renderItem={({ item: m }) => {
            const mine = m.sender_id === me;
            return (
              <View style={{ alignSelf: mine ? 'flex-end' : 'flex-start', maxWidth: '82%', backgroundColor: mine ? c.ink : c.card, borderWidth: 2, borderColor: c.ink, borderRadius: 16, padding: 12 }}>
                <Text style={{ color: mine ? c.card : c.ink }}>{m.text}</Text>
                {m.payment_id && (
                  <Btn small kind="lime" t="Ouvrir le reçu PDF" style={{ marginTop: 8 }} onPress={() => {
                    const p = M.find((x) => x.payment_id === m.payment_id);
                    if (p) shareReceipt(p, { full_name: 'Locataire' });
                  }} />
                )}
                <Text style={{ color: mine ? '#C9D3CB' : c.mute, fontSize: 11, marginTop: 4 }}>{new Date(m.created_at).toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' })}</Text>
              </View>
            );
          }}
        />
        {k === 'all' ? (
          <Text style={{ color: c.mute, textAlign: 'center', padding: 12 }}>Annonces du propriétaire (lecture seule).</Text>
        ) : (
          <View style={{ flexDirection: 'row', gap: 8, alignItems: 'flex-end', paddingTop: 8 }}>
            <View style={{ flex: 1 }}>
              <Field label="" placeholder="Écrire un message" value={t} onChangeText={setT} onSubmitEditing={send} />
            </View>
            <Btn t="Envoyer" onPress={send} style={{ marginBottom: 12 }} />
          </View>
        )}
      </KeyboardAvoidingView>
    </Page>
  );
}

// ============================================
// RECEIPTS
// ============================================
export function Receipts() {
  const { s, fetchPayments } = useStore();
  const [payments, setPayments] = useState([]);

  useEffect(() => {
    let mounted = true;
    (async () => {
      const p = await fetchPayments();
      if (mounted) setPayments(p);
    })();
    return () => { mounted = false; };
  }, [fetchPayments]);

  const all = s.isOwner || s.canManage('payments');
  const L = payments.filter((p) => p.status === 'paid' && (all || p.tenant_id === s.profile?.id));

  return (
    <Page title="Reçus" sub="Historique des paiements">
      <Card>
        {L.length ? (
          L.map((p) => (
            <Row
              key={p.id}
              a={`${p.label || p.type || 'Paiement'} · ${fmt(p.amount)}`}
              b={`${all ? `${p.tenants?.full_name || ''} · ` : ''}${p.mode} · ${new Date(p.paid_at || p.created_at).toLocaleDateString('fr-FR')}`}
              right={<Btn small kind="lime" t="PDF" onPress={() => shareReceipt(p, p.tenants)} />}
            />
          ))
        ) : (
          <Text style={{ color: c.mute }}>Aucun paiement.</Text>
        )}
      </Card>
    </Page>
  );
}

// ============================================
// LEASES (NEW - PRO)
// ============================================
export function Leases({ navigation }) {
  const { s, fetchLeases, fetchTenants, addLease, updateLease, renewLease, uploadLeaseDocument, getLeaseDocumentUrl } = useStore();
  const [leases, setLeases] = useState([]);
  const [tenants, setTenants] = useState([]);
  const [tenantId, setTenantId] = useState('');
  const [startDate, setStartDate] = useState(iso(0));
  const [endDate, setEndDate] = useState('');
  const [monthlyRent, setMonthlyRent] = useState('');
  const [dueDay, setDueDay] = useState('5');
  const [renewalOf, setRenewalOf] = useState(null);
  const [leaseError, setLeaseError] = useState('');
  const [saving, setSaving] = useState(false);
  const [uploadingLeaseId, setUploadingLeaseId] = useState('');

  useEffect(() => {
    let mounted = true;
    Promise.all([fetchLeases(), s.canManage('leases_dues') ? fetchTenants() : Promise.resolve([])])
      .then(([l, t]) => {
        if (!mounted) return;
        setLeases(l);
        setTenants(t.filter((item) => item.user_id && item.is_active !== false && item.property_id));
        setTenantId((current) => current || t.find((item) => item.user_id && item.is_active !== false && item.property_id)?.user_id || '');
        setLeaseError('');
      })
      .catch((error) => { if (mounted) setLeaseError(error.message || 'Impossible de charger les baux.'); });
    return () => { mounted = false; };
  }, [fetchLeases, fetchTenants, s.canManage]);

  if (!s.isTenant && !s.canManage('leases_dues')) {
    return <Page title="Accès refusé"><Text style={{ color: c.mute }}>Réservé aux propriétaires et aux comptes autorisés.</Text></Page>;
  }

  const createLease = async () => {
    const tenant = tenants.find((item) => item.user_id === tenantId);
    const rent = Number(monthlyRent);
    const day = Number(dueDay);
    if (!tenant || !validDate(startDate) || (endDate && !validDate(endDate)) ||
      !Number.isFinite(rent) || rent <= 0 || !Number.isInteger(day) || day < 1 || day > 28) {
      return Alert.alert('Vérifiez les champs', 'Choisissez un locataire, un loyer positif, des dates valides et un jour d’échéance entre 1 et 28.');
    }
    if (!renewalOf && leases.some((lease) => lease.tenant_id === tenantId && lease.status === 'active')) {
      return Alert.alert('Bail déjà actif', 'Ce locataire possède déjà un bail actif pour son logement.');
    }
    if (endDate && endDate <= startDate) return Alert.alert('Dates invalides', 'La fin du bail doit être postérieure à son début.');
    setSaving(true);
    try {
      if (renewalOf) {
        await renewLease(renewalOf.id, {
          start_date: startDate,
          end_date: endDate || null,
          monthly_rent: rent,
          due_day: day,
        });
      } else {
        await addLease({
          property_id: tenant.property_id,
          tenant_id: tenant.user_id,
          start_date: startDate,
          end_date: endDate || null,
          monthly_rent: rent,
          due_day: day,
        });
      }
      setLeaseError('');
      setMonthlyRent('');
      setRenewalOf(null);
      const current = await fetchLeases();
      setLeases(current);
    } catch (error) {
      setLeaseError(error.message || 'Impossible de créer le bail.');
    } finally {
      setSaving(false);
    }
  };

  const beginRenewal = (lease) => {
    let renewalStart = iso(0);
    if (validDate(lease.end_date)) {
      const date = new Date(`${lease.end_date}T00:00:00`);
      date.setDate(date.getDate() + 1);
      renewalStart = `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
    }
    setRenewalOf(lease);
    setTenantId(lease.tenant_id);
    setStartDate(renewalStart);
    setEndDate('');
    setMonthlyRent(String(lease.monthly_rent));
    setDueDay(String(lease.due_day || 5));
  };

  const terminateLease = async (lease) => {
    try {
      await updateLease(lease.id, { status: 'terminated', end_date: iso(0) });
      setLeases((current) => current.map((item) => item.id === lease.id
        ? { ...item, status: 'terminated', end_date: iso(0) }
        : item));
    } catch (error) {
      Alert.alert('Fin du bail impossible', error.message || 'Impossible de terminer ce bail.');
    }
  };

  const attachLeaseDocument = async (lease) => {
    try {
      const selection = await DocumentPicker.getDocumentAsync({
        type: ['application/pdf', 'image/jpeg', 'image/png'],
        copyToCacheDirectory: true,
        multiple: false,
      });
      if (selection.canceled) return;
      const asset = selection.assets?.[0];
      if (!asset) throw new Error('Aucun document n’a été sélectionné.');
      setUploadingLeaseId(lease.id);
      const { path, cleanupWarning } = await uploadLeaseDocument(lease.id, asset);
      setLeases((current) => current.map((item) => item.id === lease.id ? { ...item, document_path: path } : item));
      Alert.alert(
        cleanupWarning ? 'Document enregistré avec avertissement' : 'Document enregistré',
        cleanupWarning
          ? `Le document est disponible, mais l’ancienne version n’a pas pu être supprimée : ${cleanupWarning}`
          : 'Le document du bail est disponible pour les participants.',
      );
    } catch (error) {
      Alert.alert('Import impossible', error.message || 'Impossible d’ajouter ce document.');
    } finally {
      setUploadingLeaseId('');
    }
  };

  const openLeaseDocument = async (lease) => {
    try {
      const url = await getLeaseDocumentUrl(lease.document_path);
      await Linking.openURL(url);
    } catch (error) {
      Alert.alert('Document indisponible', error.message || 'Impossible d’ouvrir le document du bail.');
    }
  };

  return (
    <Page title="Baux de location" sub={s.isTenant ? 'Contrats de votre logement' : 'Créer, renouveler et terminer les contrats'}>
      {s.canManage('leases_dues') ? <Card>
        <Text style={{ color: c.ink, fontWeight: '900', fontSize: 17 }}>{renewalOf ? 'Renouveler le bail' : 'Créer un bail'}</Text>
        <Text style={{ color: c.mute, marginTop: 6 }}>Locataire et logement</Text>
        <View style={{ flexDirection: 'row', flexWrap: 'wrap' }}>
          {tenants.map((tenant) => (
            <Tag
              key={tenant.id}
              t={`${tenant.full_name} · ${tenant.properties?.unit || 'Logement'}`}
              on={tenantId === tenant.user_id}
              onPress={() => setTenantId(tenant.user_id)}
            />
          ))}
        </View>
        <Field label="Début du bail (AAAA-MM-JJ)" value={startDate} onChangeText={setStartDate} />
        <Field label="Fin du bail (facultatif)" value={endDate} onChangeText={setEndDate} />
        <Field label={`Loyer mensuel (${currencyText(s.appSettings)})`} keyboardType="numeric" value={monthlyRent} onChangeText={setMonthlyRent} />
        <Field label="Jour d’échéance (1-28)" keyboardType="numeric" value={dueDay} onChangeText={setDueDay} />
        <View style={{ flexDirection: 'row', gap: 8 }}>
          <Btn style={{ flex: 1 }} t={saving ? 'Enregistrement…' : renewalOf ? 'Confirmer le renouvellement' : 'Enregistrer le bail'} onPress={createLease} />
          {renewalOf ? <Btn kind="line" t="Annuler" onPress={() => setRenewalOf(null)} /> : null}
        </View>
      </Card> : null}
      {leaseError ? <Text style={{ color: c.coral }}>{leaseError}</Text> : null}
      <Card>
        {leases.length ? (
          leases.map((l) => (
            <View key={l.id} style={{ borderBottomWidth: 1, borderColor: c.line, paddingVertical: 8 }}>
              <Row
                a={`${l.properties?.unit || 'Logement'} · ${l.tenants?.full_name || 'Locataire'}`}
                b={`${l.start_date}${l.end_date ? ` – ${l.end_date}` : ''} · Loyer ${fmt(l.monthly_rent)}`}
                right={<Text style={{ color: l.status === 'active' ? '#027A48' : c.mute, fontWeight: '700' }}>
                  {l.status === 'active' ? 'Actif' : l.status === 'expired' ? 'Terminé' : 'Résilié'}
                </Text>}
              />
              <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
                {l.document_path ? <Btn small kind="line" t="Ouvrir le document" onPress={() => openLeaseDocument(l)} /> : null}
                {s.canManage('leases_dues') ? <>
                  <Btn small kind="line" t={uploadingLeaseId === l.id ? 'Import…' : 'Joindre un document'} onPress={() => attachLeaseDocument(l)} />
                  {l.status === 'active' || l.status === 'expired'
                    ? <Btn small kind="lime" t="Renouveler" onPress={() => beginRenewal(l)} />
                    : null}
                  {l.status === 'active'
                    ? <Btn small kind="coral" t="Terminer" onPress={() => Alert.alert('Terminer le bail ?', 'Le bail sera conservé dans l’historique.', [
                      { text: 'Annuler', style: 'cancel' },
                      { text: 'Terminer', style: 'destructive', onPress: () => terminateLease(l) },
                    ])} />
                    : null}
                </> : null}
              </View>
            </View>
          ))
        ) : (
          <Text style={{ color: c.mute, marginTop: 6 }}>{leaseError ? 'Les baux ne sont pas disponibles.' : 'Aucun bail enregistré.'}</Text>
        )}
      </Card>
    </Page>
  );
}

// ============================================
// MAINTENANCE (NEW - PRO)
// ============================================
export function Maintenance({ navigation }) {
  const { s, fetchMaintenance, fetchProperties, addMaintenance, updateMaintenance } = useStore();
  const [requests, setRequests] = useState([]);
  const [properties, setProperties] = useState([]);
  const [title, setTitle] = useState('');
  const [desc, setDesc] = useState('');
  const [priority, setPriority] = useState('medium');
  const [propId, setPropId] = useState('');

  useEffect(() => {
    let mounted = true;
    (async () => {
      try {
        const [r, p] = await Promise.all([fetchMaintenance(), fetchProperties()]);
        if (mounted) {
          setRequests(r);
          setProperties(p);
          setPropId((current) => current || p[0]?.id || '');
        }
      } catch (error) {
        if (mounted) Alert.alert('Chargement impossible', error.message || 'Impossible de charger la maintenance.');
      }
    })();
    return () => { mounted = false; };
  }, [fetchMaintenance, fetchProperties]);

  const handleAdd = async () => {
    if (!title || !desc || !propId) return Alert.alert('Champs requis', 'Remplissez tous les champs.');
    try {
      await addMaintenance({ property_id: propId, title, description: desc, priority });
      setTitle('');
      setDesc('');
      const r = await fetchMaintenance();
      setRequests(r);
    } catch (error) {
      Alert.alert('Demande non créée', error.message || 'Impossible de créer la demande.');
    }
  };

  const isOwnerAdmin = s.canManage('maintenance');
  if (!s.isTenant && !isOwnerAdmin) {
    return <Page title="Accès refusé"><Text style={{ color: c.mute }}>Vous n’avez pas les droits de maintenance.</Text></Page>;
  }

  return (
    <Page title="Maintenance" sub="Demandes d’intervention et réparations" right={
      s.isTenant ? <Btn small kind="lime" t="+ Demande" onPress={() => {
        Alert.alert('Nouvelle demande', 'Sélectionnez un logement et décrivez le problème.');
      }} /> : null
    }>
      {s.isTenant ? <Card>
        <Text style={{ fontWeight: '800', color: c.ink, marginBottom: 8 }}>Nouvelle demande de maintenance</Text>
        <Text style={{ color: c.ink, fontWeight: '700' }}>Logement</Text>
        <View style={{ flexDirection: 'row', flexWrap: 'wrap' }}>
          {properties.map((property) => (
            <Tag key={property.id} t={property.unit} on={propId === property.id} onPress={() => setPropId(property.id)} />
          ))}
        </View>
        <Field label="Titre" value={title} onChangeText={setTitle} />
        <Field label="Description" value={desc} onChangeText={setDesc} multiline numberOfLines={3} />
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginVertical: 8 }}>
          {['low', 'medium', 'high', 'urgent'].map((p) => (
            <Tag key={p} t={p.charAt(0).toUpperCase() + p.slice(1)} on={priority === p} onPress={() => setPriority(p)} />
          ))}
        </View>
        <Btn t="Créer la demande" onPress={handleAdd} />
      </Card> : null}
      <Card>
        <Text style={{ fontWeight: '900', fontSize: 17, color: c.ink }}>Demandes en cours</Text>
        {requests.length ? (
          requests.map((r) => (
            <Row
              key={r.id}
              a={r.title}
              b={`${r.properties?.unit || 'Logement #'} · ${r.status}`}
              right={isOwnerAdmin && !['resolved', 'closed'].includes(r.status) ? (
                <Btn small kind="line" t={r.status === 'open' ? 'Démarrer' : 'Résoudre'} onPress={async () => {
                  const status = r.status === 'open' ? 'in_progress' : 'resolved';
                  try {
                    await updateMaintenance(r.id, { status });
                    setRequests((current) => current.map((item) => item.id === r.id ? { ...item, status } : item));
                  } catch (error) {
                    Alert.alert('Mise à jour impossible', error.message || 'Impossible de modifier la demande.');
                  }
                }} />
              ) : <Chip s={r.status === 'open' ? 'r' : r.status === 'in_progress' ? 'a' : 'ok'} />}
            />
          ))
        ) : (
          <Text style={{ color: c.mute, marginTop: 6 }}>Aucune demande.</Text>
        )}
      </Card>
    </Page>
  );
}

// ============================================
// EXPENSES (NEW - PRO)
// ============================================
export function Expenses({ navigation }) {
  const { s, fetchExpenses, fetchProperties, addExpense } = useStore();
  const [expenses, setExpenses] = useState([]);
  const [properties, setProperties] = useState([]);
  const [propertyId, setPropertyId] = useState('');
  const [category, setCategory] = useState('');
  const [amount, setAmount] = useState('');
  const [desc, setDesc] = useState('');
  const [date, setDate] = useState(iso(0));

  useEffect(() => {
    let mounted = true;
    (async () => {
      try {
        const [e, p] = await Promise.all([fetchExpenses(), fetchProperties()]);
        if (mounted) {
          setExpenses(e);
          setProperties(p);
          if (s.isTenant) setPropertyId((current) => current || p[0]?.id || '');
        }
      } catch (error) {
        if (mounted) Alert.alert('Chargement impossible', error.message || 'Impossible de charger les dépenses.');
      }
    })();
    return () => { mounted = false; };
  }, [fetchExpenses, fetchProperties, s.isTenant]);

  if (!s.canManage('expenses_reports')) {
    return <Page title="Accès refusé"><Text style={{ color: c.mute }}>Réservé aux propriétaires et administrateurs.</Text></Page>;
  }

  const total = expenses.reduce((a, e) => a + Number(e.amount || 0), 0);

  const handleAdd = async () => {
    if (!category || !Number(amount) || !desc) return Alert.alert('Champs requis', 'Remplissez tous les champs.');
    if (s.isTenant && !propertyId) return Alert.alert('Logement requis', 'Sélectionnez le logement concerné.');
    try {
      await addExpense({ category, amount: Number(amount), description: desc, date, property_id: propertyId || null });
      setCategory('');
      setAmount('');
      setDesc('');
      const e = await fetchExpenses();
      setExpenses(e);
    } catch (error) {
      Alert.alert('Dépense non enregistrée', error.message || 'Impossible d’enregistrer la dépense.');
    }
  };

  return (
    <Page title="Dépenses" sub={`Total : ${fmt(total)}`} right={<Btn small kind="line" t="Déconnexion" onPress={s.signOut} />}>
      <Card>
        <Text style={{ fontWeight: '800', color: c.ink, marginBottom: 8 }}>Ajouter une dépense</Text>
        {s.isTenant ? (
          <>
            <Text style={{ color: c.ink, fontWeight: '700' }}>Logement concerné</Text>
            <View style={{ flexDirection: 'row', flexWrap: 'wrap' }}>
              {properties.map((property) => (
                <Tag key={property.id} t={property.unit} on={propertyId === property.id} onPress={() => setPropertyId(property.id)} />
              ))}
            </View>
          </>
        ) : null}
        <Field label="Catégorie" placeholder="Ex. Réparation, Assurance, Taxe" value={category} onChangeText={setCategory} />
        <Field label={`Montant (${currencyText(s.appSettings)})`} keyboardType="numeric" value={amount} onChangeText={setAmount} />
        <Field label="Description" value={desc} onChangeText={setDesc} />
        <Field label="Date" value={date} onChangeText={setDate} />
        <Btn t="Enregistrer la dépense" onPress={handleAdd} />
      </Card>
      <Card>
        <Text style={{ fontWeight: '900', fontSize: 17, color: c.ink }}>Historique</Text>
        {expenses.length ? (
          expenses.map((e) => (
            <Row key={e.id} a={e.category} b={`${e.description} · ${fmt(e.amount)} · ${e.date}`} />
          ))
        ) : (
          <Text style={{ color: c.mute, marginTop: 6 }}>Aucune dépense.</Text>
        )}
      </Card>
    </Page>
  );
}

// ============================================
// REPORTS (NEW - PRO)
// ============================================
export function Reports() {
  const { s, fetchDashboardStats } = useStore();
  const [stats, setStats] = useState(null);
  const [statsError, setStatsError] = useState('');

  useEffect(() => {
    let mounted = true;
    fetchDashboardStats()
      .then((result) => { if (mounted) setStats(result); })
      .catch((error) => { if (mounted) setStatsError(error.message || 'Impossible de charger les rapports.'); });
    return () => { mounted = false; };
  }, [fetchDashboardStats]);

  if (!s.canManage('expenses_reports')) {
    return <Page title="Accès refusé"><Text style={{ color: c.mute }}>Réservé aux propriétaires et administrateurs.</Text></Page>;
  }
  if (statsError && !stats) {
    return <Page title="Rapports"><Text style={{ color: c.coral }}>{statsError}</Text></Page>;
  }
  if (!stats) return <Page title="Chargement..." />;

  return (
    <Page title="Rapports financiers" sub={`Vue des 30 derniers jours · depuis ${stats.periodStart || stats.period_start || ''}`} right={<Btn small kind="line" t="Déconnexion" onPress={s.signOut} />}>
      {statsError ? <Text style={{ color: c.coral }}>{statsError}</Text> : null}
      <Card style={{ backgroundColor: c.green }}>
        <Text style={{ color: c.lime, fontWeight: '800' }}>Recettes</Text>
        <Text style={{ color: '#fff', fontSize: 28, fontWeight: '900' }}>{fmt(stats.collected)}</Text>
      </Card>
      <Card style={{ backgroundColor: '#7F1D1D' }}>
        <Text style={{ color: '#FCA5A5', fontWeight: '800' }}>Dépenses</Text>
        <Text style={{ color: '#fff', fontSize: 28, fontWeight: '900' }}>{fmt(stats.expensesTotal)}</Text>
      </Card>
      <Card style={{ backgroundColor: c.coral }}>
        <Text style={{ color: '#FECACA', fontWeight: '800' }}>Résultat net</Text>
        <Text style={{ color: '#fff', fontSize: 28, fontWeight: '900' }}>{fmt(stats.net)}</Text>
      </Card>
      <View style={{ flexDirection: 'row', gap: 10 }}>
        <Card style={{ flex: 1 }}>
          <Text style={{ color: c.mute }}>Taux de recouvrement</Text>
          <Text style={{ fontSize: 22, fontWeight: '900', color: c.ink }}>{stats.expected > 0 ? Math.round((stats.collected / stats.expected) * 100) : 0}%</Text>
        </Card>
        <Card style={{ flex: 1 }}>
          <Text style={{ color: c.mute }}>Échéances en retard</Text>
          <Text style={{ fontSize: 22, fontWeight: '900', color: c.ink }}>{stats.late}</Text>
        </Card>
      </View>
    </Page>
  );
}

// ============================================
// PROFILE (NEW - PRO)
// ============================================
export function Profile() {
  const { profile, updateProfile, signOut } = useStore();
  const [fullName, setFullName] = useState(profile?.full_name || '');
  const [phone, setPhone] = useState(profile?.phone || '');
  const [businessName, setBusinessName] = useState(profile?.business_name || '');
  const [logoUrl, setLogoUrl] = useState(null);
  const [logoError, setLogoError] = useState('');
  const [uploadingLogo, setUploadingLogo] = useState(false);
  const isOwner = profile?.role === 'owner';

  useEffect(() => {
    let active = true;
    setLogoError('');
    if (!profile?.business_logo_path) {
      setLogoUrl(null);
      return () => { active = false; };
    }

    supabase.storage
      .from('professional-logos')
      .createSignedUrl(profile.business_logo_path, 3600)
      .then(({ data, error }) => {
        if (error) throw error;
        if (active) setLogoUrl(data.signedUrl);
      })
      .catch((error) => {
        if (active) setLogoError(error.message || 'Impossible de charger le logo.');
      });

    return () => { active = false; };
  }, [profile?.business_logo_path]);

  if (!profile) return <Page title="Profil"><Text style={{ color: c.mute }}>Chargement…</Text></Page>;

  const chooseLogo = async () => {
    if (uploadingLogo) return;
    setUploadingLogo(true);
    let uploadedPath = null;
    const previousPath = profile.business_logo_path;
    try {
      const permission = await ImagePicker.requestMediaLibraryPermissionsAsync();
      if (!permission.granted) {
        Alert.alert('Accès aux photos refusé', 'Autorisez l’accès à vos photos pour choisir un logo.');
        return;
      }

      const selection = await ImagePicker.launchImageLibraryAsync({
        mediaTypes: ['images'],
        allowsEditing: true,
        aspect: [1, 1],
        quality: 0.8,
      });
      if (selection.canceled) return;
      const asset = selection.assets?.[0];
      if (!asset) throw new Error('Aucune image n’a été sélectionnée.');

      const fileName = String(asset.fileName || asset.uri).toLowerCase();
      const mimeType = asset.mimeType || (
        fileName.endsWith('.png') ? 'image/png'
          : fileName.endsWith('.webp') ? 'image/webp'
            : fileName.endsWith('.jpg') || fileName.endsWith('.jpeg') ? 'image/jpeg'
              : null
      );
      if (!['image/jpeg', 'image/png', 'image/webp'].includes(mimeType)) {
        throw new Error('Choisissez une image JPEG, PNG ou WebP.');
      }
      if (asset.fileSize && asset.fileSize > 2097152) {
        throw new Error('Le logo doit peser au maximum 2 Mo.');
      }

      const response = await fetch(asset.uri);
      if (!response.ok) throw new Error('Impossible de lire l’image sélectionnée.');
      const image = await response.arrayBuffer();
      if (image.byteLength > 2097152) throw new Error('Le logo doit peser au maximum 2 Mo.');

      const extension = mimeType === 'image/jpeg' ? 'jpg' : mimeType.split('/')[1];
      uploadedPath = `${profile.id}/${Date.now()}.${extension}`;
      const { error: uploadError } = await supabase.storage
        .from('professional-logos')
        .upload(uploadedPath, image, { contentType: mimeType, upsert: false });
      if (uploadError) throw uploadError;

      await updateProfile({ business_logo_path: uploadedPath });
    } catch (error) {
      let message = error.message || 'Impossible d’enregistrer le logo.';
      if (uploadedPath && uploadedPath !== previousPath) {
        const { error: cleanupError } = await supabase.storage.from('professional-logos').remove([uploadedPath]);
        if (cleanupError) message += ` Le fichier temporaire n’a pas pu être supprimé : ${cleanupError.message}`;
      }
      Alert.alert('Logo non enregistré', message);
      return;
    } finally {
      setUploadingLogo(false);
    }

    if (previousPath && previousPath !== uploadedPath) {
      const { error: removeError } = await supabase.storage.from('professional-logos').remove([previousPath]);
      if (removeError) {
        Alert.alert('Logo mis à jour', `Le nouveau logo est enregistré, mais l’ancien fichier n’a pas pu être supprimé : ${removeError.message}`);
        return;
      }
    }
    Alert.alert('Logo mis à jour', 'Votre logo professionnel est enregistré.');
  };

  return (
    <Page title="Mon profil" sub="Gérez vos informations personnelles" right={<Btn small kind="line" t="Déconnexion" onPress={signOut} />}>
      <Card>
        <Field label="Nom complet" value={fullName} onChangeText={setFullName} />
        <Field label="Email" value={profile.email || ''} onChangeText={() => {}} />
        <Field label="Téléphone (format international, ex. +22890123456)" value={phone} onChangeText={setPhone} keyboardType="phone-pad" />
        {isOwner ? (
          <>
            <View style={{ borderTopWidth: 1, borderColor: c.line, marginVertical: 16 }} />
            <Text style={{ fontWeight: '900', fontSize: 17, color: c.ink }}>Profil professionnel</Text>
            <Text style={{ color: c.mute, marginTop: 6 }}>
              Le nom de votre entreprise, votre logo, votre téléphone et votre e-mail seront visibles par tous les utilisateurs connectés.
            </Text>
            <Field label="Nom de l’entreprise" value={businessName} onChangeText={setBusinessName} />
            {logoUrl ? (
              <Image source={{ uri: logoUrl }} style={{ width: 96, height: 96, borderRadius: 14, marginTop: 8 }} />
            ) : null}
            {logoError ? <Text style={{ color: c.coral, marginTop: 8 }}>{logoError}</Text> : null}
            <Btn
              kind="line"
              t={uploadingLogo ? 'Envoi du logo…' : profile.business_logo_path ? 'Remplacer le logo' : 'Choisir un logo'}
              onPress={chooseLogo}
            />
          </>
        ) : null}
        <View style={{ flexDirection: 'row', gap: 8, marginTop: 12 }}>
          <Text style={{ color: c.mute, fontSize: 12 }}>Rôle :</Text>
          <Chip s={profile.role === 'owner' ? 'ok' : profile.role === 'admin' ? 'a' : 'w'} />
        </View>
        <Btn t="Enregistrer les modifications" onPress={async () => {
          if (phone && !/^\+[1-9]\d{7,14}$/.test(phone.trim())) {
            return Alert.alert('Téléphone invalide', 'Saisissez le numéro au format international, par exemple +22890123456.');
          }
          try {
            const updates = { full_name: fullName, phone: phone.trim() };
            if (isOwner) updates.business_name = businessName.trim() || null;
            await updateProfile(updates);
            Alert.alert('Profil mis à jour', 'Vos informations ont été enregistrées.');
          } catch (error) {
            Alert.alert('Mise à jour impossible', error.message || 'Impossible d’enregistrer le profil.');
          }
        }} />
      </Card>
      <Card>
        <Text style={{ fontWeight: '900', fontSize: 17, color: c.ink }}>Compte</Text>
        <Row a="Email vérifié" right={<Text style={{ fontWeight: '800', color: c.ink }}>{profile.email ? 'Oui' : 'Non'}</Text>} />
        <Row a="Statut" right={<Text style={{ fontWeight: '800', color: c.ink }}>{profile.is_active ? 'Actif' : 'Inactif'}</Text>} />
        <Row a="Membre depuis" right={<Text style={{ fontWeight: '800', color: c.ink }}>{new Date(profile.created_at).toLocaleDateString('fr-FR')}</Text>} />
      </Card>
    </Page>
  );
}

export function ProfessionalDirectory() {
  const { fetchProfessionalProfiles } = useStore();
  const [owners, setOwners] = useState([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState('');
  const [refreshKey, setRefreshKey] = useState(0);

  useEffect(() => {
    let active = true;
    setLoading(true);
    setLoadError('');
    fetchProfessionalProfiles()
      .then((results) => { if (active) setOwners(results); })
      .catch((error) => { if (active) setLoadError(error.message || 'Impossible de charger l’annuaire.'); })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [fetchProfessionalProfiles, refreshKey]);

  return (
    <Page
      title="Annuaire professionnel"
      sub="Coordonnées des propriétaires AHOE"
      right={<Btn small kind="line" t="Actualiser" onPress={() => setRefreshKey((key) => key + 1)} />}
    >
      <Text style={{ color: c.mute }}>
        Ces informations sont visibles uniquement par les utilisateurs connectés.
      </Text>
      {loading ? <ActivityIndicator color={c.green} /> : null}
      {loadError ? (
        <Card>
          <Text style={{ color: c.coral }}>{loadError}</Text>
          <Btn t="Réessayer" onPress={() => setRefreshKey((key) => key + 1)} />
        </Card>
      ) : null}
      {!loading && !loadError && owners.length === 0 ? (
        <Text style={{ color: c.mute, marginTop: 12 }}>Aucun propriétaire n’est disponible dans l’annuaire pour le moment.</Text>
      ) : null}
      {owners.map((owner, index) => (
        <Card key={`${owner.email || owner.phone || owner.full_name}-${index}`}>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
            {owner.business_logo_url ? (
              <Image source={{ uri: owner.business_logo_url }} style={{ width: 64, height: 64, borderRadius: 12 }} />
            ) : (
              <View style={{ width: 64, height: 64, borderRadius: 12, backgroundColor: c.line, alignItems: 'center', justifyContent: 'center' }}>
                <FontAwesome5 name="building" size={22} color={c.green} />
              </View>
            )}
            <View style={{ flex: 1 }}>
              <Text style={{ color: c.ink, fontWeight: '900', fontSize: 17 }}>
                {owner.business_name || owner.full_name || 'Propriétaire'}
              </Text>
              {owner.business_name && owner.full_name ? <Text style={{ color: c.mute, marginTop: 3 }}>{owner.full_name}</Text> : null}
            </View>
          </View>
          {owner.email ? <Text style={{ color: c.mute, marginTop: 12 }}>{owner.email}</Text> : null}
          {owner.phone ? <Text style={{ color: c.mute, marginTop: 4 }}>{owner.phone}</Text> : null}
          <View style={{ flexDirection: 'row', gap: 8, marginTop: 12 }}>
            {owner.phone ? <Btn small kind="line" style={{ flex: 1 }} t="Appeler" onPress={() => openContact(owner.phone, 'call')} /> : null}
            {owner.email ? <Btn small kind="line" style={{ flex: 1 }} t="E-mail" onPress={() => openEmail(owner.email)} /> : null}
          </View>
        </Card>
      ))}
    </Page>
  );
}
