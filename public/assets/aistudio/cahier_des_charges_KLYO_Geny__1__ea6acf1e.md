# KLYO — Cahier des charges fonctionnel et technique
## Plateforme commerciale de distribution de forfaits VPN connectée à Geny

- **Version :** 1.0
- **Date :** 29 novembre 2026
- **Statut :** Cahier des charges de référence — à valider avant développement
- **Fournisseur amont :** Geny
- **Mode API ciblé :** `direct`
- **Devise :** XAF (FCFA)

---

## 1. Présentation du projet

KLYO est une plateforme web de distribution commerciale de forfaits Internet VPN. Elle permet au propriétaire de l'activité de gérer son réseau de revendeurs, tandis que chaque revendeur dispose de son propre espace pour commander des forfaits.

KLYO s'intègre à l'API revendeurs de Geny. Geny reste le fournisseur des forfaits et le service qui traite le paiement Mobile Money, crée le code d'accès et comptabilise les gains du compte partenaire.

Les revendeurs n'ont pas besoin d'accéder au tableau de bord Geny : ils utilisent KLYO. Lorsqu'une commande est créée, le numéro Mobile Money du revendeur est transmis à Geny afin que celui-ci reçoive et valide la demande de paiement sur son téléphone.

### 1.1 Objectifs

- Centraliser la gestion du réseau de revendeurs.
- Permettre aux revendeurs de commander des forfaits sans se connecter à Geny.
- Utiliser l'API officielle Geny pour consulter le catalogue, créer les commandes et récupérer les codes.
- Prendre en charge MTN Mobile Money et Orange Money selon les opérateurs exposés par Geny.
- Suivre les commandes, paiements, tokens, marges et performances.
- Fournir à chaque revendeur un espace isolé et des droits limités.
- Sécuriser les clés API, les tokens et les opérations financières.

### 1.2 Principes non négociables

1. KLYO ne remplace pas Geny et ne modifie pas son moteur VPN.
2. KLYO ne modifie pas les configurations VPN ou les paramètres des forfaits chez Geny.
3. Les opérations fournisseur passent par l'API Geny depuis le serveur KLYO.
4. Aucune clé API Geny ne doit être exposée au navigateur, à une application mobile ou au dépôt Git.
5. Aucun achat ne doit être considéré comme réussi avant confirmation vérifiée de Geny.
6. Le mode prépayé et les portefeuilles de crédits revendeurs ne font pas partie du modèle retenu.
7. Les prix et les marges doivent être affichés sans inventer une répartition financière que l'API Geny ne garantit pas.

---

## 2. Modèle commercial retenu

### 2.1 Acteurs

- **Super Administrateur :** propriétaire de l'activité et du compte partenaire Geny.
- **Administrateur :** membre de l'équipe autorisé à gérer certaines fonctions.
- **Revendeur :** utilisateur commercial qui commande les forfaits depuis KLYO.
- **Client final :** acheteur du revendeur ; il reçoit le code d'accès VPN du forfait.

### 2.2 Parcours opérationnel

1. Le revendeur se connecte à KLYO.
2. Il choisit un forfait dans le catalogue synchronisé avec Geny.
3. KLYO affiche le prix fournisseur/revendeur et les règles de prix applicables.
4. Le revendeur renseigne son numéro Mobile Money personnel et l'opérateur.
5. KLYO crée une commande locale et transmet la demande à Geny en mode `direct`.
6. Geny envoie une demande de paiement au numéro fourni.
7. Le revendeur valide le paiement sur son téléphone. Si Geny exige un OTP, le revendeur le saisit dans KLYO et KLYO le transmet à Geny.
8. KLYO attend une confirmation fiable (webhook signé et/ou lecture de commande).
9. Après succès, KLYO récupère le code avec `GET /orders/{order_ref}`, le sauvegarde et l'affiche au revendeur.
10. Le revendeur remet le code à son client final, selon son propre processus commercial.

### 2.3 Paiement : distinction essentielle

Dans le mode `direct` décrit par Geny, **Geny encaisse le montant `customer_price` depuis le numéro transmis dans `customer.phone`**. Le montant doit respecter la fourchette renvoyée par `GET /plans`.

Le revendeur peut encaisser séparément son client final, puis payer Geny depuis son propre numéro. Dans ce scénario, le client final ne paie pas directement Geny : le payeur Mobile Money de la commande Geny est le revendeur.

### 2.4 Règle de marge — point à valider avant production

La documentation Geny décrit la marge du mode direct comme suit :

`margin = customer_price - wholesale_price`

Cette marge est créditée sur le compte `earnings` du compte partenaire Geny lorsque le paiement est confirmé et le code créé. Elle est retirée par le titulaire du compte partenaire depuis Geny.

**Conséquence :** la documentation fournie ne décrit pas un mécanisme natif qui répartit automatiquement une même commande entre une marge KLYO (propriétaire) et une marge distincte appartenant au revendeur.

Le projet ne doit donc pas prétendre que Geny verse automatiquement une part au revendeur. Avant mise en production, le propriétaire doit confirmer le modèle financier exact avec Geny.

Deux scénarios doivent être distingués :

- **Scénario 1 — le revendeur paie Geny au prix affiché dans KLYO :** KLYO peut enregistrer un prix de vente final saisi par le revendeur à titre de suivi commercial, mais ce prix n'est pas automatiquement encaissé par Geny si le montant envoyé à l'API est différent.
- **Scénario 2 — le revendeur paie à Geny le prix final supérieur :** Geny calcule la différence avec `wholesale_price` et crédite cette marge au compte `earnings` du propriétaire Geny. KLYO peut attribuer une marge théorique au revendeur dans ses rapports, mais le paiement de cette part au revendeur reste une opération séparée à définir et à financer.

**Décision bloquante :** faire confirmer par Geny si le compte partenaire peut utiliser un prix d'achat revendeur distinct du prix payé par le client final, et si une ventilation ou un partage de marge par sous-revendeur est supporté. À défaut, KLYO affichera séparément les marges théoriques et les gains réellement crédités par Geny, sans les confondre.

### 2.5 Pas de portefeuille prépayé revendeur

- Aucun solde de crédits interne à KLYO.
- Aucun achat par débit d'un portefeuille KLYO.
- Chaque commande est payée individuellement par Mobile Money via Geny.
- KLYO peut conserver un journal comptable et des statistiques, mais ce journal ne constitue pas un portefeuille utilisable pour acheter.

---

## 3. Rôles et permissions

### 3.1 Super Administrateur

Accès complet :

- Voir les statistiques globales.
- Créer, modifier, suspendre et réactiver les administrateurs et revendeurs.
- Définir les permissions des administrateurs.
- Consulter et gérer le catalogue synchronisé.
- Configurer les règles de prix KLYO, sous réserve des bornes Geny.
- Consulter toutes les commandes, les paiements et les tokens selon les règles de sécurité.
- Consulter les marges et le relevé `earnings` retournés par Geny.
- Consulter les événements et l'état du webhook.
- Configurer les paramètres d'intégration Geny sans exposer les secrets.
- Consulter les journaux d'audit et exporter les rapports.

### 3.2 Administrateur

Droits configurables par le Super Administrateur, par exemple :

- Gestion des revendeurs.
- Consultation des commandes.
- Assistance et traitement des incidents.
- Consultation des rapports autorisés.

Un administrateur ne peut pas modifier les clés API ou les paramètres financiers sensibles sans permission explicite.

### 3.3 Revendeur

- Accéder uniquement à son espace.
- Consulter le catalogue disponible.
- Consulter les prix et règles qui lui sont applicables.
- Créer une commande.
- Saisir son numéro Mobile Money et choisir MTN ou Orange selon les opérateurs disponibles.
- Saisir un OTP si Geny le demande.
- Suivre le statut de ses commandes.
- Consulter le code après réussite.
- Consulter son historique et ses statistiques personnelles.
- Enregistrer les informations commerciales de ses clients si cette fonction est activée.

Le revendeur ne peut pas consulter les commandes, les tokens, les numéros ou les rapports d'un autre revendeur.

### 3.4 Client final

Dans la première version, le client final n'a pas nécessairement de compte KLYO. Le revendeur lui remet le code. Un portail client pourra être ajouté ultérieurement si nécessaire.

---

## 4. Modules fonctionnels

### 4.1 Authentification et comptes

- Connexion sécurisée.
- Déconnexion et expiration de session.
- Réinitialisation du mot de passe.
- Gestion des rôles et permissions.
- Suspension/réactivation d'un compte.
- Journal des connexions et actions sensibles.
- Protection contre les tentatives répétées de connexion.

### 4.2 Tableau de bord Super Administrateur

Indicateurs à afficher, selon les données réellement disponibles :

- Nombre de revendeurs actifs et suspendus.
- Nombre de commandes par période.
- Commandes en attente, réussies, échouées et expirées.
- Chiffre d'affaires déclaré par les revendeurs, s'il est saisi.
- Prix fournisseur total des commandes.
- Marges calculées par Geny.
- Gains disponibles sur `earnings` selon `GET /account` et `GET /ledger`.
- Répartition des commandes par opérateur.
- Derniers événements et alertes d'intégration.

Les données financières doivent distinguer :
- les montants effectivement retournés par Geny ;
- les prix de vente déclarés par les revendeurs ;
- les marges estimées par KLYO ;
- les gains réellement crédités au compte Geny.

### 4.3 Gestion des revendeurs

- Création et modification de profils.
- Identifiant de connexion unique.
- Nom, téléphone, statut et date d'inscription.
- Attribution d'un niveau ou d'une catégorie commerciale si nécessaire.
- Définition de règles de prix autorisées.
- Suspension et réactivation.
- Historique individuel des commandes.
- Statistiques individuelles.

### 4.4 Catalogue Geny

Le catalogue est obtenu par `GET /plans`.

Pour chaque forfait, afficher uniquement les champs fournis et utiles :
- Identifiant Geny (`plan_id`).
- Nom du forfait.
- Volume (`quota_bytes`, éventuellement illimité si `null`).
- Durée (`duration_value`, `duration_unit`).
- Prix revendeur (`wholesale_price`).
- Fourchette de prix client (`customer_price.min`, `customer_price.max`, `customer_price.default`).
- Modes disponibles.
- Opérateurs disponibles et préfixes associés.

Règles :
- Synchroniser le catalogue périodiquement (par exemple toutes les heures) et sur demande par le Super Administrateur.
- Ne jamais supposer qu'un forfait reste disponible : relire le catalogue et gérer `404 plan_not_found`.
- Ne pas modifier les forfaits chez Geny.
- Signaler clairement les forfaits indisponibles ou non compatibles avec le mode `direct`.

### 4.5 Création d'une commande

Formulaire de commande revendeur :

- Forfait.
- Numéro Mobile Money du payeur (numéro personnel du revendeur dans le parcours retenu).
- Opérateur : `mtn` ou `orange`, selon le catalogue et le numéro.
- Nom du payeur (facultatif si accepté par Geny).
- Référence client interne (facultative).
- Prix transmis à Geny (`customer_price`), déterminé selon la règle tarifaire validée.

Avant l'appel API :
1. Valider le compte revendeur et ses permissions.
2. Vérifier que le forfait est disponible.
3. Vérifier le numéro camerounais (9 chiffres commençant par 6, avec formats `237` ou `00237` acceptés).
4. Vérifier l'opérateur.
5. Vérifier que le prix est dans `customer_price.min` à `customer_price.max`.
6. Créer et sauvegarder un `order_ref` unique en base locale.
7. Enregistrer le corps exact de la requête pour permettre un rejeu identique en cas de délai dépassé.
8. Appeler Geny depuis le serveur uniquement.

### 4.6 Paiement et OTP

- Afficher le statut `pending` dès que Geny a créé la commande.
- Expliquer au revendeur qu'il doit valider la demande sur son téléphone.
- Si `payment.requires_otp = true`, afficher `payment.otp_instruction`, recueillir l'OTP et appeler `POST /orders/{order_ref}/otp`.
- Ne jamais demander ni stocker le code PIN Mobile Money.
- Ne jamais marquer une commande comme payée sur la seule base d'une capture d'écran ou d'une déclaration utilisateur.
- Utiliser le statut retourné par Geny comme source de vérité.

### 4.7 Livraison du token

- Un webhook `order.succeeded` ne contient pas le token.
- Après réception d'un événement valide, appeler `GET /orders/{order_ref}`.
- Vérifier `status = succeeded` et récupérer `code`, `code_kind` et les informations utiles.
- Enregistrer le token chiffré ou protégé au repos.
- Afficher le token uniquement au revendeur propriétaire de la commande et aux rôles autorisés.
- Permettre la copie du token.
- Enregistrer la date de consultation et de remise du token si cette traçabilité est activée.
- Ne pas compter sur une récupération tardive : la documentation indique que le code n'est plus renvoyé après `code_days` jours (30 par défaut). KLYO doit donc le sauvegarder immédiatement après réussite.

### 4.8 Historique des commandes

Filtres :
- Référence KLYO / `order_ref`.
- Revendeur.
- Forfait.
- Opérateur.
- Statut.
- Période.
- Mode (`direct`).

Les listes ne doivent pas exposer les tokens. Le token est affiché dans une vue détaillée avec contrôle d'accès.

### 4.9 Rapports et marges

- Rapport des ventes par revendeur.
- Rapport par forfait et par période.
- Rapport par opérateur.
- Marges Geny réellement retournées par l'API.
- Marge commerciale déclarée par chaque revendeur, si le prix de vente final est saisi.
- Export CSV et PDF dans une version ultérieure ou selon priorité.

Ne jamais assimiler le champ `margin` de Geny à la marge nette du revendeur. Dans la documentation, `margin` correspond à `customer_price - wholesale_price` et est créditée au compte `earnings` du partenaire Geny.

---

## 5. Intégration API Geny

### 5.1 Informations générales

D'après la documentation fournie :

- Base URL documentée : `http://localhost:18092/api/v1/partner/`
- Authentification : `Authorization: Bearer <clé API>`
- Format : JSON UTF-8.
- En-tête des requêtes avec corps : `Content-Type: application/json`.
- Montants : entiers en FCFA.
- Devise : `XAF`.
- Version API : `/api/v1/`.
- Clés séparées : test (`gk_test_…`) et production (`gk_live_…`).

**À confirmer avec Geny avant déploiement :** la base URL `localhost` est une adresse locale à l'environnement Geny. Si KLYO est hébergé sur un serveur séparé, obtenir l'URL réseau/API officielle joignable depuis ce serveur. Ne pas remplacer cette adresse par une URL devinée.

### 5.2 Routes utilisées

| Méthode | Route | Utilisation KLYO |
|---|---|---|
| `GET` | `/account` | Vérifier le compte, les modes, soldes, limites et webhook |
| `GET` | `/plans` | Lire le catalogue, prix et opérateurs |
| `POST` | `/orders` | Créer une commande en mode `direct` |
| `GET` | `/orders/{order_ref}` | Lire le statut et récupérer le code |
| `POST` | `/orders/{order_ref}/otp` | Envoyer l'OTP si nécessaire |
| `GET` | `/orders` | Synchroniser l'historique fournisseur |
| `GET` | `/ledger?account=earnings` | Consulter les marges créditées |
| `GET` | `/events` | Vérifier les événements et les livraisons webhook |
| `PUT` | `/webhook` | Configurer l'URL de notification |
| `POST` | `/webhook/test` | Tester la réception des webhooks |

### 5.3 Création d'une commande directe

Corps indicatif, à construire côté serveur :

```json
{
  "mode": "direct",
  "order_ref": "KLYO-ORDER-UNIQUE",
  "plan_id": "ID_DU_FORFAIT_GENY",
  "customer": {
    "phone": "6XXXXXXXX",
    "operator": "mtn",
    "name": "Nom du revendeur"
  },
  "customer_price": 1500,
  "customer_ref": "REFERENCE_INTERNE_KLYO"
}
```

Les valeurs ci-dessus sont illustratives. Le `plan_id`, le prix, le numéro et l'opérateur doivent provenir de la commande réelle.

### 5.4 Cycle de vie d'une commande

- `pending` : demande de paiement créée, en attente de confirmation.
- `succeeded` : paiement confirmé et code disponible.
- `failed` : échec signalé.
- `expired` : délai de validation dépassé.
- `refunded` : remboursement éventuel selon les informations API.

Attention : la documentation précise qu'une commande `failed` ou `expired` peut encore recevoir une confirmation tardive. Une commande ne doit donc pas être considérée définitivement perdue uniquement sur le premier statut `failed` ou `expired`. KLYO doit continuer à traiter les événements et relire la commande.

### 5.5 Idempotence et prévention des doubles achats

- `order_ref` doit être unique et sauvegardé avant l'appel API.
- En cas de timeout, de réponse 5xx ou de doute, rejouer exactement la même requête avec le même `order_ref`, ou lire `GET /orders/{order_ref}`.
- Ne jamais créer un nouvel identifiant pour réessayer une commande dont le résultat est inconnu.
- Si Geny renvoie `409 idempotency_conflict`, arrêter le traitement automatique et déclencher une alerte.
- Après `402 payment_refused`, utiliser un nouvel `order_ref` pour une nouvelle tentative, conformément à la documentation.

### 5.6 Webhooks Geny

Configurer une URL HTTPS publique sur KLYO.

Événements particulièrement utiles :
- `order.succeeded`
- `order.failed`
- `wallet.credited` (non utilisé pour le parcours commercial normal, mais peut être utile à la supervision du compte)
- `earnings.paid_out`

Sécurité :
- Vérifier `Geny-Signature` sur le corps brut de la requête.
- HMAC-SHA256 avec le secret webhook complet.
- Refuser les signatures invalides.
- Tolérance temporelle maximale de 5 minutes.
- Comparaison de signature en temps constant.
- Dédoublonner sur `Geny-Event-Id` ou l'identifiant `id` du corps.
- Répondre rapidement en 2xx, puis traiter l'événement dans une file de tâches.
- Ne pas supposer que les événements arrivent dans l'ordre.
- À réception de `order.succeeded`, relire la commande via l'API : le webhook ne contient jamais le code.

### 5.7 Repli si webhook indisponible

Pour les commandes en attente :
- Interroger `GET /orders/{order_ref}` toutes les 5 secondes pendant les deux premières minutes.
- Puis toutes les 30 secondes jusqu'à obtention d'un état exploitable.
- Respecter les limites documentées par Geny.
- Enregistrer chaque tentative et chaque erreur.

### 5.8 Limites et erreurs à traiter

Exemples de codes API à gérer :

- `invalid_api_key`
- `api_key_expired`
- `ip_not_allowed`
- `partner_suspended`
- `access_disabled`
- `mode_not_enabled`
- `invalid_phone`
- `invalid_operator`
- `invalid_otp`
- `payment_refused`
- `price_out_of_range`
- `plan_not_found`
- `order_not_found`
- `idempotency_conflict`
- `rate_limited`
- `daily_cap_reached`
- `payment_unavailable`
- `operator_unavailable`
- erreurs 5xx

L'application doit se baser sur le champ stable `code`, pas sur le texte variable du message. Journaliser `request_id` et respecter `Retry-After`.

---

## 6. Architecture technique cible

### 6.1 Architecture logique

- **Frontend web :** interface responsive pour Super Administrateur, administrateurs et revendeurs.
- **Backend KLYO :** authentification, autorisations, logique commerciale, commandes et intégration Geny.
- **Base de données :** utilisateurs, rôles, catalogue mis en cache, commandes, paiements, tokens protégés, journaux et rapports.
- **Worker / file de tâches :** synchronisation catalogue, vérification des commandes, traitement des webhooks et tâches de reprise.
- **Intégration Geny :** appels serveur-à-serveur uniquement.
- **Stockage de secrets :** variables d'environnement ou coffre de secrets.
- **HTTPS :** obligatoire en production.

Le choix définitif des frameworks et de l'hébergement doit être adapté au dépôt et à l'environnement KLYO existants. Ne pas réécrire ou remplacer un moteur existant sans audit et validation.

### 6.2 Séparation des données

Chaque commande doit être associée à un `reseller_id`. Toutes les requêtes revendeur doivent filtrer côté serveur par cet identifiant. Masquer un bouton dans l'interface ne suffit pas à protéger les données.

### 6.3 Modèle de données minimal

#### `users`
- `id`
- `name`
- `email` ou identifiant de connexion
- `phone`
- `password_hash`
- `role`
- `status`
- `created_at`
- `updated_at`

#### `reseller_profiles`
- `user_id`
- `reseller_code`
- `pricing_policy`
- `status`
- `created_by`

#### `plans`
- `geny_plan_id`
- `name`
- `quota_bytes`
- `duration_value`
- `duration_unit`
- `wholesale_price`
- `customer_price_min`
- `customer_price_max`
- `customer_price_default`
- `available_modes`
- `synced_at`
- `active`

#### `orders`
- `id`
- `order_ref`
- `geny_reference`
- `reseller_id`
- `geny_plan_id`
- `mode`
- `payer_phone`
- `operator`
- `wholesale_price`
- `customer_price_sent_to_geny`
- `reseller_declared_sale_price` (facultatif, distinct du prix envoyé à Geny)
- `geny_margin`
- `currency`
- `status`
- `failure_code`
- `request_id`
- `created_at`
- `updated_at`
- `succeeded_at`

#### `order_tokens`
- `order_id`
- `token_encrypted`
- `code_kind`
- `retrieved_at`
- `shown_at`

#### `webhook_events`
- `geny_event_id`
- `event_type`
- `order_ref`
- `livemode`
- `signature_valid`
- `processing_status`
- `received_at`
- `processed_at`

#### `audit_logs`
- `actor_user_id`
- `action`
- `target_type`
- `target_id`
- `metadata_sanitized`
- `created_at`

#### `geny_sync_logs`
- `operation`
- `http_status`
- `geny_error_code`
- `request_id`
- `duration_ms`
- `created_at`

Ne jamais stocker les clés API ou secrets dans ces tables en clair.

---

## 7. Sécurité

- Clés API Geny stockées uniquement côté serveur.
- Séparer strictement les clés et secrets de test et de production.
- Ne jamais committer de secret dans Git.
- Utiliser une liste d'IP autorisées Geny si le serveur possède une IP de sortie fixe.
- Chiffrer les tokens en base et limiter leur consultation.
- Hacher les mots de passe avec un algorithme adapté.
- Protéger les sessions et les routes par rôle.
- Limiter les tentatives de connexion et les demandes répétées.
- Valider les données côté serveur.
- Protéger les endpoints webhook par signature HMAC et dédoublonnage.
- Journaliser les actions sensibles sans écrire les secrets, OTP ou tokens complets dans les logs.
- Sauvegardes régulières et procédure de restauration testée.
- HTTPS obligatoire.
- Contrôle d'accès strict entre revendeurs.
- Ne jamais collecter le PIN Mobile Money du revendeur.

---

## 8. Interface et expérience utilisateur

### 8.1 Direction visuelle

- Interface professionnelle, minimaliste et lisible.
- Hiérarchie claire des informations.
- Design responsive mobile-first.
- Palette maîtrisée, sans surcharge de couleurs.
- Composants cohérents entre les espaces.
- États de chargement, succès, erreur et attente clairement visibles.
- Les opérations financières et les statuts de commande doivent être compréhensibles immédiatement.

### 8.2 Navigation Super Administrateur

- Vue d'ensemble
- Revendeurs
- Administrateurs
- Catalogue
- Commandes
- Marges et relevés Geny
- Rapports
- Notifications / Webhooks
- Journaux d'activité
- Paramètres API

### 8.3 Navigation Revendeur

- Tableau de bord
- Acheter un forfait
- Mes commandes
- Mes tokens
- Mes clients (si activé)
- Mes statistiques
- Mon profil

---

## 9. Notifications

Notifications internes KLYO :
- Commande créée.
- Paiement en attente.
- Validation OTP requise.
- Paiement réussi.
- Paiement refusé.
- Commande expirée.
- Code disponible.
- Incident API Geny.
- Forfait devenu indisponible.

Une notification ne doit jamais annoncer une réussite avant confirmation Geny.

---

## 10. Tests et recette

### 10.1 Environnement de test

Commencer exclusivement avec la clé `gk_test_…`. Selon la documentation Geny :
- Aucun paiement réel n'est effectué.
- Les tokens retournés sont des tokens de test non utilisables dans l'application réelle.
- Les commandes, événements et webhooks de test sont séparés de la production.

### 10.2 Cas de tests obligatoires

- Authentification et permissions de chaque rôle.
- Isolation des données entre revendeurs.
- Synchronisation du catalogue.
- Forfait supprimé ou indisponible.
- Numéro MTN valide et invalide.
- Numéro Orange valide et invalide.
- Opérateur incorrect.
- Commande `pending`.
- Paiement réussi.
- Paiement refusé.
- OTP requis et OTP invalide.
- Expiration.
- Confirmation tardive après `failed` ou `expired`.
- Webhook valide, invalide, dupliqué et reçu dans le désordre.
- Timeout réseau et réponse 5xx.
- Rejeu idempotent de la même commande.
- Conflit d'idempotence.
- Limites de débit.
- Code récupéré et sauvegardé immédiatement.
- Accès interdit au token d'un autre revendeur.
- Indisponibilité de Geny.
- Reconciliation des commandes et du relevé `earnings`.

### 10.3 Passage en production

Ne passer en production qu'après :
- validation du modèle de marge avec Geny ;
- confirmation de l'URL API réellement accessible depuis le serveur KLYO ;
- activation du mode `direct` sur le compte partenaire ;
- configuration du webhook HTTPS de production ;
- installation de la clé `gk_live_…` dans le coffre de secrets ;
- test de bout en bout avec les opérateurs réels ;
- validation des procédures d'incident et de rapprochement.

---

## 11. Points à confirmer auprès de Geny

Ces points ne sont pas garantis par la documentation fournie et doivent être confirmés :

1. URL API publique/réseau à utiliser depuis le serveur KLYO ; la documentation exportée indique `localhost`.
2. Activation du mode `direct` sur le compte partenaire.
3. Possibilité de créer des sous-revendeurs ou de ventiler les marges par revendeur.
4. Possibilité de distinguer le prix payé par le revendeur au fournisseur et le prix final facturé par le revendeur à son client.
5. Règles exactes de calcul et de versement des marges dans le scénario commercial souhaité.
6. Disponibilité et conditions des opérateurs MTN et Orange en production.

KLYO doit fonctionner correctement même si les points de ventilation de marge ne sont pas disponibles : dans ce cas, les gains Geny et les marges commerciales déclarées seront présentés séparément.

---

## 12. Découpage de réalisation

### Phase 1 — Audit et fondations
- Auditer le projet KLYO existant avant toute modification.
- Identifier la stack, la base de données, l'authentification et l'hébergement.
- Préserver les fonctions existantes.
- Définir les migrations réversibles.

### Phase 2 — Comptes et permissions
- Super Administrateur.
- Administrateurs.
- Revendeurs.
- Isolation des données et journal d'audit.

### Phase 3 — Intégration Geny en test
- Configuration des secrets.
- Vérification du compte.
- Synchronisation catalogue.
- Création des commandes directes.
- Gestion OTP et statuts.
- Webhooks signés.
- Récupération et sauvegarde des tokens.

### Phase 4 — Expérience commerciale
- Espaces revendeur.
- Historique.
- Tarification et affichage des marges avec les distinctions requises.
- Notifications.
- Rapports.

### Phase 5 — Recette et production
- Tests complets.
- Vérification sécurité.
- Validation financière avec Geny.
- Configuration production.
- Déploiement progressif et surveillance.

---

## 13. Critères d'acceptation

Le projet est considéré prêt lorsque :

- Un Super Administrateur peut gérer les administrateurs et revendeurs.
- Un revendeur ne voit que ses propres données.
- Le catalogue affiché correspond au catalogue Geny synchronisé.
- Une commande est créée en mode `direct` via le backend.
- Le paiement est demandé sur le numéro du revendeur.
- L'OTP est pris en charge lorsqu'il est requis.
- Un webhook n'est accepté qu'après vérification de sa signature.
- Un token n'est délivré qu'après lecture d'une commande Geny réussie.
- Les doubles achats sont empêchés par l'idempotence.
- Les commandes et événements restent traçables.
- Les clés API ne sont jamais exposées au client.
- Les montants réellement crédités par Geny sont distingués des marges déclaratives KLYO.
- Aucun moteur VPN ni aucune configuration VPN existante n'a été modifié.

---

## 14. Référence documentaire

Ce cahier des charges est basé sur le fichier fourni :

- `geny-api-revendeurs.md` — Documentation API revendeurs Geny, exportée le 15 novembre 2026.

Les noms de routes, champs, statuts, limites et mécanismes d'authentification doivent être vérifiés à nouveau auprès de Geny avant la mise en production, car l'API peut évoluer.

**Fin du cahier des charges.**
