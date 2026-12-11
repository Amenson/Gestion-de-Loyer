# AHOE / LoyerPro — Gestion Locative

Application React Native (Expo) + Supabase pour la gestion immobilière : propriétaires, locataires, baux, échéances, paiements, maintenance, annuaire professionnel, abonnements SaaS.

---

## Stack

| Couche | Technologie |
|--------|-------------|
| Frontend | React Native (Expo SDK 51), React Navigation 6, TypeScript-like JSDoc |
| Backend | Supabase (PostgreSQL, Auth, Realtime, Storage, Edge Functions) |
| Paiements | FedaPay, CinetPay (sandbox → production) |
| Déploiement web | Vercel / Netlify / Firebase Hosting |
| Mobile | Expo Go, EAS Build (iOS / Android) |

---

## Architecture

```
loyerpro/
├── App.js                    # Navigation racine, providers
├── store.js                  # État global (Context + Supabase), toutes les actions
├── screens.js                # 40+ écrans (Home, Tenants, AddTenant, Leases, Pay, Chat, Admin…)
├── ui.js                     # Composants UI réutilisables (Card, Btn, Field, Tag, Row…)
├── lib/supabase.js           # Client Supabase (anon key)
├── supabase/
│   ├── functions/            # Edge Functions (Deno)
│   │   ├── invite-tenant/    # Création compte locataire + lien invitation
│   │   ├── admin-accounts/   # Gestion comptes par admin
│   │   ├── payments/         # Initiation paiement loyer / abonnement
│   │   └── payment-webhook/  # Webhook FedaPay / CinetPay
│   └── migrations/           # (optionnel) migrations SQL versionnées
├── database.sql              # Schéma complet (réexécutable)
├── web/
│   └── auth-callback.html    # Page de redirection universelle (web → mobile)
├── app.json                  # Config Expo (scheme: "ahoe")
└── SUPABASE_SETUP.md         # Guide déploiement détaillé
```

---

## Rôles & Permissions

| Rôle | Description |
|------|-------------|
| **owner** | Propriétaire : gère ses logements, locataires, baux, échéances, paiements, maintenance, annonces, abonnement |
| **tenant** | Locataire : voit son logement, échéances, paiements, bail, maintenance, contact propriétaire, chat |
| **admin** | Administrateur plateforme : comptes, facturation, paramètres site, offres, journal activité (pas d'accès données locatives) |

**Droits délégués** (locataire gestionnaire) : `properties_tenants`, `leases_dues`, `payments`, `expenses_reports`, `maintenance`, `announcements_messages` — attribués par propriétaire via RLS.

---

## Configuration Supabase (Résumé)

### 1. Base de données
Exécuter `database.sql` dans l'éditeur SQL Supabase (réexécutable).

### 2. Edge Functions
```bash
supabase link --project-ref <votre-ref>
supabase functions deploy invite-tenant
supabase functions deploy admin-accounts
supabase functions deploy payments
supabase functions deploy payment-webhook
```

### 3. Secrets fonctions (jamais dans l'app)
```bash
supabase secrets set \
  FEDAPAY_API_KEY=<cle-sandbox> \
  FEDAPAY_ENV=sandbox \
  CINETPAY_API_KEY=<cle-sandbox> \
  CINETPAY_SITE_ID=<site-id> \
  CINETPAY_NOTIFY_URL=https://<ref>.supabase.co/functions/v1/payment-webhook?provider=cinetpay \
  FEDAPAY_WEBHOOK_URL=https://<ref>.supabase.co/functions/v1/payment-webhook?provider=fedapay \
  PAYMENT_RETURN_URL=https://<votre-domaine>/payment-return
```

### 4. Auth → URL Configuration
| Champ | Valeur |
|-------|--------|
| **Site URL** | `https://votre-domaine.com` |
| **Redirect URLs** | `https://votre-domaine.com/auth/callback`<br>`http://localhost:8081/auth/callback` (dev web)<br>`ahoe://auth/callback` (mobile) |

### 5. Providers OAuth (optionnel)
- Google / Apple activés dans **Authentication → Providers**
- Redirect OAuth Supabase : `https://<ref>.supabase.co/auth/v1/callback`

### 6. Premier admin
```sql
update public.profiles set role = 'admin' where email = 'votre@email.com';
```

---

## Redirection universelle (Web ↔ Mobile)

**Problème** : Les liens d'invitation Supabase contiennent `redirect_to=ahoe://auth/callback` qui ne fonctionne pas dans un navigateur web.

**Solution** : Page `web/auth-callback.html` hébergée sur votre domaine.

### Déploiement rapide (Vercel - 2 min)
```bash
cd loyerpro
npx vercel --prod
# → https://votre-projet.vercel.app
```
Puis dans Supabase :
- Site URL : `https://votre-projet.vercel.app`
- Redirect URLs : ajouter `https://votre-projet.vercel.app/auth/callback`

### Contenu `web/auth-callback.html`
- Reçoit `?code=...` ou `#access_token=...` depuis Supabase
- Tente `window.location.href = "ahoe://auth/callback?access_token=..."`
- Affiche bouton "Ouvrir dans l'application" en fallback (1.5s)

---

## Installation & Développement

```bash
# 1. Dépendances
cd loyerpro
npm install

# 2. Variables d'environnement (créer .env)
EXPO_PUBLIC_SUPABASE_URL=https://<ref>.supabase.co
EXPO_PUBLIC_SUPABASE_ANON_KEY=<anon-key>

# 3. Démarrer
npx expo start          # Expo Go / simulateur
npx expo start --web    # Navigateur (http://localhost:8081)
```

### Structure `.env`
```env
EXPO_PUBLIC_SUPABASE_URL=https://xxxx.supabase.co
EXPO_PUBLIC_SUPABASE_ANON_KEY=eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9...
```

---

## Fonctionnalités Principales

### Propriétaire
- **Logements** : CRUD, activation, attribution locataire
- **Locataires** : Invitation (email + lien Supabase), édition, archivage, droits délégués
- **Baux** : Création, renouvellement (historique), documents (PDF/JPG/PNG ≤ 10 Mo, bucket privé)
- **Échéances** : Génération mensuelle auto, création manuelle, statuts (pending/partial/late/ok)
- **Paiements** : Enregistrement manuel (espèces, mobile money, virement) + initiation FedaPay/CinetPay
- **Maintenance** : Demandes locataire, suivi, coûts
- **Dépenses / Rapports** : Par logement, catégories, reçus
- **Annonces** : Cibles (tous/propriétaires/locataires), épinglées
- **Messagerie** : Conversations 1:1 propriétaire↔locataire, admin↔propriétaire
- **Abonnement** : Choix offre, paiement sandbox, factures, historique
- **Profil pro** : Nom entreprise, logo (bucket `professional-logos`), visible dans annuaire

### Locataire
- Tableau de bord : échéances à payer, paiements, bail, contact propriétaire
- Activation compte via lien invitation (choix mot de passe + correction nom/téléphone)
- Paiement loyer (redirection passerelle), reçus PDF
- Demandes maintenance, chat propriétaire

### Admin
- Comptes : liste, suspension, anonymisation (RGPD), messagerie privée
- Facturation : abonnements, factures, rappels manuels
- Paramètres site : nom, logo, À propos, support, devise, locale, maintenance, paiements, offres
- Journal activité : connexions, modifications, facturation

---

## Stockage (Buckets Supabase)

| Bucket | Public | Limite | Types | Usage |
|--------|--------|--------|-------|-------|
| `professional-logos` | Non | 2 Mo | JPEG, PNG, WebP | Logos propriétaires (privé, URL signée) |
| `site-assets` | Oui | 2 Mo | JPEG, PNG, WebP | Logo global, assets publics |
| `lease-documents` | Non | 10 Mo | PDF, JPEG, PNG | Documents baux (privé, URL signée 1h) |

---

## Paiements

### Flux loyer (manuel)
1. Propriétaire / locataire → "Payer" → choix mode → enregistrement immédiat (statut `paid`)

### Flux loyer (FedaPay / CinetPay)
1. Initiation via Edge Function `payments` → `checkout_url`
2. Redirection utilisateur vers passerelle
3. Webhook `payment-webhook` vérifie transaction → `apply_confirmed_rent_payment()`
4. Mise à jour échéance + paiement (statut `paid`)

### Abonnements
- Paiement unique par période (pas de prélèvement récurrent auto)
- Webhook identique → `apply_confirmed_subscription_invoice()` → active abonnement

---

## RLS (Row Level Security) — Points clés

- **Profiles** : lecture propre + propriétaires voient leurs locataires + participants conversation
- **Properties** : propriétaire + locataire attribué + délégués selon permissions
- **Tenants** : propriétaire (tout) + délégués `properties_tenants` + locataire (son dossier)
- **Leases/Dues/Payments** : propriétaire + délégués selon module + locataire (ses lignes)
- **Maintenance/Expenses** : propriétaire + délégués + locataire (ses demandes)
- **Conversations/Messages** : participants uniquement
- **Admin functions** : `service_role` uniquement

Fonctions helper :
- `current_user_has_owner_permission(permission, owner_id)`
- `current_user_has_permission(permission)`
- `current_user_is_admin()`

---

## Scripts Utiles

```bash
# Lint / Typecheck (si configuré)
npm run lint
npm run typecheck

# Build mobile
eas build --platform android
eas build --platform ios

# Build web
npx expo export --platform web
# Déployer dossier dist/ sur Vercel/Netlify

# Supabase local (optionnel)
supabase start
supabase db reset
```

---

## Dépannage Fréquent

| Erreur | Cause | Solution |
|--------|-------|----------|
| `permission denied for table dues` | Grants manquants | `grant select on public.dues, public.tenants, public.payments to authenticated;` puis réexécuter `database.sql` |
| Invitation ne s'ouvre pas | `ahoe://` bloqué web | Déployer `web/auth-callback.html` + configurer Redirect URLs Supabase |
| Paiement sandbox échoue | Clés invalides | Vérifier secrets fonctions + mode sandbox dans dashboards FedaPay/CinetPay |
| Webhook non reçu | URL notifiée inaccessible | `PAYMENT_RETURN_URL` doit être HTTPS public ; tester avec ngrok en local |
| Logo non affiché | Bucket / RLS | Vérifier policies `professional-logos` + URL signée générée côté client |
| `INVALID_INVITATION_INPUT` | Format téléphone/email | Téléphone : `+22890123456` (E.164) ; Email : format standard |

---

## Sécurité

- **Jamais** de `SUPABASE_SERVICE_ROLE_KEY` côté client
- **Jamais** de clés paiement (`FEDAPAY_API_KEY`, `CINETPAY_API_KEY`) dans `.env` ou `EXPO_PUBLIC_*`
- Secrets uniquement dans **Supabase Dashboard → Edge Functions → Secrets**
- RLS activé sur **toutes** les tables
- Policies testées avec `authenticated` role

---

## Licence

Projet privé — Usage interne AHOE / LoyerPro.

---

## Ressources

- [SUPABASE_SETUP.md](./SUPABASE_SETUP.md) — Guide déploiement complet
- [database.sql](./database.sql) — Schéma SQL commenté
- [Expo Docs](https://docs.expo.dev/)
- [Supabase Docs](https://supabase.com/docs)
- [React Navigation](https://reactnavigation.org/)
