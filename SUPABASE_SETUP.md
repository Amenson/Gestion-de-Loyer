# Configuration Supabase

## Déployer les changements

1. Exécuter `database.sql` dans l’éditeur SQL du projet Supabase. Le script est réexécutable et crée les profils, les politiques RLS et privilèges SQL, les droits d’accès aux conversations, les paramètres du site et les fonctions de contact. Après une mise à jour du script, le réexécuter dans le même éditeur pour appliquer les changements, notamment les droits `authenticated` requis par les tables consultées par l’application.
2. Lier le CLI Supabase au projet, puis déployer les fonctions serveur :

   ```powershell
   supabase link --project-ref <reference-du-projet>
   supabase functions deploy invite-tenant
   supabase functions deploy admin-accounts
   supabase functions deploy payments
   supabase functions deploy payment-webhook
   ```

   Les fonctions utilisent les variables serveur Supabase, dont `SUPABASE_SERVICE_ROLE_KEY`. Ne jamais placer cette clé dans l’application, `.env` côté client ou une variable `EXPO_PUBLIC_*`.
3. Configurer d’abord les clés **sandbox** dans les secrets des fonctions, jamais dans l’application :

   ```powershell
   supabase secrets set FEDAPAY_API_KEY=<cle-sandbox-fedapay> FEDAPAY_ENV=sandbox CINETPAY_API_KEY=<cle-sandbox-cinetpay> CINETPAY_SITE_ID=<site-id-sandbox> CINETPAY_NOTIFY_URL=https://<reference-du-projet>.supabase.co/functions/v1/payment-webhook?provider=cinetpay FEDAPAY_WEBHOOK_URL=https://<reference-du-projet>.supabase.co/functions/v1/payment-webhook?provider=fedapay PAYMENT_RETURN_URL=https://<url-publique-de-l-application>
   ```

   Remplacer chaque valeur par celle du tableau de bord correspondant. `PAYMENT_RETURN_URL` doit être une URL publique HTTPS. Enregistrer aussi l’URL FedaPay dans le tableau de bord des webhooks du prestataire. La fonction de webhook vérifie chaque transaction auprès du prestataire avant de créditer un paiement ou d’activer un abonnement.
4. Après le déploiement, activer FedaPay et/ou CinetPay dans **Paramètres du site → Paiements**. Commencer par effectuer des paiements tests; passer en production seulement après validation des comptes, des montants et des reçus. Les abonnements sont renouvelés manuellement; aucun prélèvement récurrent n’est configuré.
5. Dans **Authentication → URL Configuration**, définir **Site URL** sur l’URL web de production et ajouter aux **Redirect URLs** l’origine exacte de l’application web, les URL locales Expo utilisées (y compris les origines `http://localhost:<port>` utilisées pour les tests) et `ahoe://auth/callback` pour l’application native. L’inscription redirige vers l’origine web courante ou vers ce lien profond natif; l’application échange ensuite le code de confirmation pour établir la session. Ces redirections sont également nécessaires pour les invitations de locataires.
6. Garder le lien `{{ .ConfirmationURL }}` dans le modèle Supabase **Confirm signup** : Supabase l’utilise pour valider l’adresse puis rediriger vers l’application. Le lien « Mot de passe oublié » renvoie aussi vers l’origine web courante ou le schéma natif `ahoe://`; il ouvre l’écran de nouveau mot de passe. Si un lien a expiré, demander une nouvelle confirmation ou récupération.

## Profil professionnel et annuaire

Le `database.sql` ajoute le nom professionnel du propriétaire, le chemin du logo, un bucket Storage privé `professional-logos` et la fonction `get_public_professional_profiles()`. Exécutez le script dans Supabase avant d’utiliser ces écrans. Les utilisateurs connectés ne reçoivent que le nom professionnel, le nom, l’e-mail, le téléphone et le chemin du logo des propriétaires actifs; ils ne peuvent pas lire les autres champs des profils. Les logos sont servis par URL signée et les propriétaires ne peuvent gérer que leurs propres fichiers.

Dans **Mon profil**, un propriétaire renseigne le nom de son entreprise et choisit un logo JPEG, PNG ou WebP de 2 Mo maximum. Son e-mail et son téléphone sont affichés dans **Annuaire professionnel**, accessible aux utilisateurs connectés. L’e-mail affiché est celui enregistré dans le profil Supabase.

Le logo global de l’application se règle dans **Paramètres du site**. L’administrateur peut choisir une image JPEG, PNG ou WebP de 2 Mo maximum ou saisir une URL. Les images globales sont publiques en lecture dans le bucket `site-assets`; seuls les administrateurs authentifiés peuvent les importer ou les remplacer. Les paramètres du site couvrent aussi le nom, le titre et le texte de la page **À propos**, les coordonnées du support, la devise, la locale, le mode maintenance, les moyens de paiement et les offres d’abonnement. Le titre et la présentation sont affichés aux propriétaires et locataires, dans leur barre supérieure.

## Gestion locataire et baux

Dans **Locataires**, les propriétaires et les comptes délégués autorisés peuvent rechercher les dossiers actifs ou archivés, modifier le nom, le téléphone, le jour d’échéance et le logement, puis archiver un dossier. L’archivage libère le logement, termine le bail actif et conserve les contrats, paiements et reçus; il ne supprime pas l’historique. Le compte locataire reste actif pour consulter son historique. La réactivation se fait depuis **Modifier** en sélectionnant un logement disponible. L’adresse e-mail de connexion est consultable mais se modifie depuis le compte locataire, pas depuis le dossier propriétaire.

Dans **Baux**, un propriétaire peut terminer ou renouveler un bail. Un renouvellement clôt l’ancien contrat et crée une nouvelle ligne pour conserver l’historique. Un propriétaire ou un compte délégué disposant du droit **Baux et échéances** peut joindre un document PDF, JPEG ou PNG (10 Mo maximum). Le fichier est privé dans le bucket `lease-documents`; les gestionnaires autorisés et le locataire du bail peuvent l’ouvrir par lien temporaire signé. Les locataires peuvent consulter leur propre bail et ses documents sans recevoir le droit de gestion des baux.

Les rappels de loyer ouvrent le partage système avec un texte prérempli. Le propriétaire choisit ensuite WhatsApp, e-mail ou une autre application et confirme l’envoi lui-même; aucun message n’est envoyé silencieusement et aucun rappel automatique n’est programmé. Les demandes de maintenance, dépenses/rapports, annonces, messagerie et reçus sont disponibles dans leurs modules existants.

## Administration SaaS des propriétaires

Dans **Administration → Comptes**, l’administrateur peut rechercher tous les comptes, filtrer les propriétaires, consulter leur abonnement, les suspendre/réactiver et leur envoyer un message privé. Les conversations de la plateforme restent privées entre l’administrateur et le propriétaire concerné; elles n’ouvrent pas l’accès aux conversations propriétaire-locataire.

Dans **Facturation**, les abonnements et factures sont consultables pour tous les propriétaires. Les boutons **Rappel d’échéance** et **Relance abonnement** envoient un message privé pour les abonnements actifs, en retard ou expirés. Ces rappels sont manuels; aucun envoi automatique programmé n’est configuré.

L’action **Anonymiser le compte** bloque la connexion, remplace les coordonnées personnelles et conserve les dossiers locatifs, messages et factures pour l’historique. Les abonnements en cours sont annulés. Cette action est irréversible; elle ne supprime pas les données métier associées.

## Droits facultatifs des locataires

Le propriétaire attribue les autorisations depuis **Locataires → fiche du locataire → Droits facultatifs**. Les droits sont enregistrés sur le dossier locataire existant et concernent uniquement les logements de ce propriétaire : logements/locataires, baux/échéances, paiements/reçus, dépenses/rapports, maintenance, annonces/messages. Ils sont révocables individuellement; le locataire doit se reconnecter pour actualiser son espace. La base vérifie le propriétaire associé à chaque ligne par RLS; un locataire ne peut pas s’attribuer ni modifier ses propres droits.

L’administration de la plateforme est séparée des données locatives. Elle gère les comptes, les paramètres, les offres, les abonnements et leur facturation. Les politiques RLS n’accordent pas à l’administrateur l’accès aux logements, messages, échéances, paiements de loyer, reçus, maintenance ni dépenses des propriétaires.

## Connexion Google et Apple

1. Dans **Authentication → Providers**, activer Google et Apple puis renseigner les identifiants OAuth demandés par chaque fournisseur.
2. Dans Google Cloud Console et dans la configuration Apple, utiliser comme URL de retour OAuth Supabase :

   ```text
   https://<reference-du-projet>.supabase.co/auth/v1/callback
   ```

   Apple exige aussi un Service ID, un domaine de retour et les identifiants d’équipe et de clé Apple.
3. Dans Supabase **Authentication → URL Configuration → Redirect URLs**, autoriser l’origine exacte de l’application web et `ahoe://auth/callback` pour le client natif. Reconstruire l’application native après l’ajout du schéma `ahoe`.
4. Les secrets Google/Apple restent dans le tableau de bord Supabase, jamais dans l’application ou dans une variable `EXPO_PUBLIC_*`.

## Créer le premier administrateur

Créer le compte dans Supabase Auth avec son adresse e-mail personnelle, puis promouvoir son profil depuis l’éditeur SQL :

```sql
update public.profiles
set role = 'admin'
where email = 'admin@example.com';
```

Vérifier que la requête a modifié exactement le compte prévu. L’administrateur se connecte ensuite avec son e-mail et son mot de passe individuels dans l’écran normal de connexion; il n’existe pas de compte ou mot de passe partagé `admin/admin`.

## Vérification fonctionnelle

- Créer un compte propriétaire via l’inscription de l’application et vérifier la confirmation d’adresse e-mail.
- Connecté comme propriétaire, ajouter un logement depuis **Accueil → Gérer mes logements**, puis inviter un locataire depuis l’onglet **Locataires** en choisissant ce logement vacant. L’application crée le compte avec les coordonnées saisies par le propriétaire et affiche un lien d’invitation Supabase vérifié; l’envoyer avec le bouton WhatsApp ou le partage système. Le locataire peut confirmer ou corriger son nom et son téléphone, puis choisir son mot de passe. Le propriétaire peut également enregistrer son téléphone à l’inscription et modifier ses coordonnées dans **Mon profil**. Ouvrir le lien sur un appareil de test, terminer l’activation puis confirmer que le locataire peut se connecter.
- Se connecter avec le compte locataire et vérifier le logement, les échéances, l’appel, WhatsApp, la copie du lien d’invitation et la conversation dans les deux sens.
- Depuis un propriétaire de test, modifier un dossier locataire, réattribuer un logement vacant, renouveler puis terminer un bail et joindre un document. Vérifier que le locataire peut ouvrir le document de son bail et que l’archivage conserve les paiements/reçus tout en libérant le logement.
- Depuis **Paramètres du site**, modifier le texte À propos; vérifier son affichage dans les espaces propriétaire et locataire ainsi que la navigation de la barre supérieure.
- Depuis un propriétaire de test, attribuer un ou plusieurs droits au compte locataire existant. Vérifier chaque domaine séparément, puis retirer un droit; le locataire ne doit plus pouvoir consulter ou modifier les données de ce domaine après reconnexion.
- Se connecter avec le compte administrateur et vérifier la liste complète des propriétaires, leurs abonnements, l’envoi de messages et de rappels d’échéance, la suspension/anonymisation, les paramètres du site et l’import d’image du logo, les offres, la facturation, l’évolution des nouveaux abonnements sur six mois et le journal d’activité. Vérifier qu’aucune page ou ligne de gestion locative n’est accessible.
- Depuis un compte propriétaire, enregistrer le nom professionnel et un logo; depuis un autre compte connecté, vérifier l’annuaire et les actions d’appel/e-mail.
- Depuis un compte propriétaire de test, sélectionner une offre et effectuer un achat sandbox; vérifier son retour, son activation et sa facture avant de tester le flux de paiement de loyer.

Les connexions et paiements réels ne peuvent pas être testés avant le déploiement SQL, la configuration Auth, les secrets serveur et la création de comptes de test contrôlés par le propriétaire du projet Supabase.

## Erreurs `42501` de privilèges

Si l’application signale `permission denied for table dues`, `tenants` ou `payments`, vérifiez d’abord que l’éditeur SQL ouvert appartient au même projet que l’application, puis exécutez cette correction de lecture :

```sql
grant select on public.dues, public.tenants, public.payments to authenticated;
```

Les politiques RLS continuent à limiter les lignes visibles. Réexécutez ensuite le `database.sql` complet pour appliquer tous les droits nécessaires à la gestion des logements et des échéances. Les paiements en ligne restent modifiables uniquement par les fonctions serveur; ne remplacez pas ces règles par un `GRANT ALL` global sur `payments`.

## Passerelles de paiement

Les options FedaPay/CinetPay du panneau ne stockent que leur état activé/désactivé. Les initialisations et vérifications transitent par les fonctions serveur; les paiements de loyers et les factures d’abonnement sont enregistrés séparément. Ne mettez aucune clé de passerelle dans une variable `EXPO_PUBLIC_*`. Supprimez les anciennes variables `EXPO_PUBLIC_FEDAPAY_API_KEY`, `EXPO_PUBLIC_CINETPAY_API_KEY` et `EXPO_PUBLIC_CINETPAY_SITE_ID` des fichiers `.env` locaux et des paramètres de déploiement. Si elles contenaient de vraies clés, révoquez-les et générez-en de nouvelles, car une clé client peut avoir été publiée dans un bundle.

Le journal d’activité conserve les créations, modifications, suppressions, connexions et événements de facturation avec l’identifiant de l’acteur, l’entité et l’heure; il n’enregistre pas le contenu des messages ni les lignes complètes. Il ne journalise pas les simples consultations de pages.
