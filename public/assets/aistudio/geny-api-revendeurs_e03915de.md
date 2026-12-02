# Geny · API revendeurs : documentation

- Adresse de base : `http://localhost:18092/api/v1/partner/`
- Exporté le : 2026-11-15

## Brancher votre serveur

- **Adresse de base** : `http://localhost:18092/api/v1/partner/`

- **Authentification** : `Authorization: Bearer gk_…`

- **Format** : JSON (Content-Type: application/json), montants entiers en FCFA
- **Clés** : Gérer vos clés

## À savoir

- Commencez avec la clé de test : rien n’est payé, les codes sont factices. Passer en production, c’est remplacer la clé de test par la clé de production.
- Appelez l’API depuis votre serveur uniquement : jamais de clé dans une page web, une application mobile ou un dépôt de code.
- `order_ref` est votre numéro de commande : renvoyer la même requête avec le même `order_ref` ne crée pas de deuxième commande.
- Mode direct : la réponse est `pending` ; le code arrive après la confirmation du client (webhook `order.succeeded`, puis `GET /orders/{order_ref}`). Mode prépayé : le code est dans la réponse.

## Exemples

Avec la clé de test : copiez, remplacez gk_test_… par votre clé et lancez.

**Vérifier la clé et lire le catalogue**

```
curl http://localhost:18092/api/v1/partner/account -H "Authorization: Bearer gk_test_…"
curl http://localhost:18092/api/v1/partner/plans -H "Authorization: Bearer gk_test_…"
```

**Mode direct : Geny encaisse le client**

```
curl http://localhost:18092/api/v1/partner/orders -H "Authorization: Bearer gk_test_…" -H "Content-Type: application/json" \
  -d '{"mode":"direct","order_ref":"CMD-1042","plan_id":"95016d46ba9e8f9424fee29f","customer":{"phone":"670000001","operator":"mtn"},"customer_price":1500}'
# -> 201 {"status":"pending",...}
curl http://localhost:18092/api/v1/partner/orders/CMD-1042 -H "Authorization: Bearer gk_test_…"
# -> {"status":"succeeded","code":"GENY-TEST-…","margin":...}
```

**Mode prépayé : crédit de test puis vente**

```
curl http://localhost:18092/api/v1/partner/test/wallet/credit -H "Authorization: Bearer gk_test_…" -H "Content-Type: application/json" -d '{"amount":10000,"nonce":"t1"}'
curl http://localhost:18092/api/v1/partner/orders -H "Authorization: Bearer gk_test_…" -H "Content-Type: application/json" \
  -d '{"mode":"wallet","order_ref":"CMD-1043","plan_id":"95016d46ba9e8f9424fee29f"}'
# -> 201 {"status":"succeeded","code":"GENY-TEST-…","balance":{"wallet":...}}
```

**Recharger un code existant (les deux modes)**

```
curl http://localhost:18092/api/v1/partner/orders -H "Authorization: Bearer gk_test_…" -H "Content-Type: application/json" \
  -d '{"mode":"wallet","order_ref":"CMD-1044","plan_id":"95016d46ba9e8f9424fee29f","topup_code":"GENY-TEST-…"}'
```

**Vérifier la signature d’un webhook (Python)**

```
import hmac, hashlib, time
def verify(secret, header, body: bytes):
    parts = dict(p.split('=', 1) for p in header.split(','))
    if abs(time.time() - int(parts['t'])) > 300: return False
    expected = hmac.new(secret.encode(), f"{parts['t']}.".encode() + body, hashlib.sha256).hexdigest()
    return hmac.compare_digest(expected, parts['v1'])
```

## Erreurs

Toujours `{"error": message, "code": code stable}`. Codes utiles :

`invalid_api_key`, `ip_not_allowed`, `partner_suspended`, `access_disabled`, `mode_not_enabled`, `insufficient_balance`, `price_out_of_range`, `payment_refused`, `rate_limited`

Tous les codes, leur signification et quoi faire : voir « Erreurs » dans la documentation ci-dessous.

## Documentation détaillée

Le fonctionnement complet de l’API : chaque clé, chaque mode, chaque route. Cliquez sur une rubrique pour y aller.

## Vue d’ensemble de l’API

Les règles communes à toutes les routes, quels que soient la clé et le mode.

L’API revendeur sert à vendre des codes d’accès Geny (un code `GENY-…` que le client colle dans l’application Geny) et à recharger un code que votre client possède déjà, de serveur à serveur, sans passer par le bot Telegram ni par la page de vente. Vos ventes par l’API s’ajoutent à vos autres ventes.

- **Adresse de base** : `http://localhost:18092/api/v1/partner/`
- **Format** : JSON en UTF-8. Les requêtes avec un corps (POST, PUT) envoient Content-Type: application/json (sinon 415 unsupported_media_type) ; 8 Kio au plus (sinon 413 payload_too_large). Le corps doit être un objet JSON.
- **Authentification** : `Authorization: Bearer gk_live_… | gk_test_…`
- **Montants** : Entiers en FCFA, jamais de décimales ; devise toujours "XAF" (Cameroun : MTN Mobile Money et Orange Money).
- **Dates** : Secondes Unix (champs *_at, created_gte, created_lt). Les « jours » des plafonds vont de minuit à minuit, heure de Douala.
- **Traçage** : Chaque réponse porte l’en-tête X-Request-Id (req_ suivi de 16 caractères hexadécimaux) ; chaque erreur répète cet identifiant dans le champ request_id. Donnez-le à Geny si vous signalez un problème.
- **Version** : La version majeure est dans le chemin (/api/v1/). Chaque événement de webhook porte aussi le champ api_version ("2026-11-13").
- **Environnements** : Une seule adresse : la clé choisit le monde. gk_test_… : tout est simulé ; gk_live_… : ventes réelles. Commandes, soldes, relevés, événements et webhooks sont séparés entre test et production.
- **Pagination** : Les listes (GET /orders, /ledger, /events) renvoient {"object":"list","data":[…],"has_more":…} : limit de 1 à 100 (20 par défaut), plus récents d’abord, page suivante avec starting_after = identifiant du dernier élément reçu.

**Premier appel : vérifier la clé**

```
curl http://localhost:18092/api/v1/partner/account -H "Authorization: Bearer gk_test_…"
# -> 200 {"object":"account","id":"pt_…","livemode":false,"modes":{…},"balances":{…},…}
```

### Format des erreurs

Toute erreur a la même forme, avec un statut HTTP parlant. Testez toujours le champ `code` (stable) dans votre programme, jamais le message `error` (en français, il peut changer ; il peut être montré à votre client pour les erreurs de paiement et de numéro).

**Exemple d’erreur**

```
{"error":"Solde prépayé insuffisant.","code":"insufficient_balance","balance":800,"required":1200,
 "request_id":"req_3f9a1c0b7d2e4a51"}
```

| Champ | Sens |
| --- | --- |
| `error` | Message lisible, en français |
| `code` | Code stable, à tester dans votre programme (liste complète dans « Erreurs ») |
| `param` | Le champ de la requête en cause, quand il y en a un (par exemple `customer.phone`, `order_ref`, `url`) |
| `request_id` | Identifiant de la requête (aussi dans l’en-tête `X-Request-Id`) |
| autres | Données propres à l’erreur : `balance` et `required` (solde insuffisant), `min` et `max` (prix hors fourchette), `order` (commande refusée par l’opérateur) |

### Idempotence : order_ref

`order_ref` est votre identifiant de commande (par exemple le numéro de commande de votre boutique). Il est unique par compte et par mode de clé (test et production ont chacun le leur), et sert de clé d’idempotence. Format : 1 à 64 caractères, lettres, chiffres et `. _ : -`, commençant par une lettre ou un chiffre (`^[A-Za-z0-9][A-Za-z0-9._:-]{0,63}$`).

- Même `order_ref`, même requête : Geny renvoie la commande déjà créée avec le statut `200` (au lieu de `201`) et l’en-tête `Idempotent-Replayed: true`. Rien n’est débité une deuxième fois, aucune deuxième demande de paiement n’est envoyée ; en prépayé, la réponse rejouée contient le même code.
- Même `order_ref`, requête différente (mode, forfait, numéro, opérateur, prix, code à recharger, `customer_ref` ou nom) : `409 idempotency_conflict`.
- Délai dépassé ou réponse `5xx` (vous ne savez pas si la commande est passée) : renvoyez la même requête, ou lisez-la avec `GET /orders/{order_ref}`. Un `404 order_not_found` signifie qu’elle n’existe pas : vous pouvez la créer.
- Un `order_ref` est consommé dès qu’une commande existe, même échouée : après `402 payment_refused`, utilisez un nouvel `order_ref`. Une erreur survenue avant toute demande de paiement (validation, `503 payment_unavailable`, `429`, `402 insufficient_balance`) ne le consomme pas.
- Enregistrez l’`order_ref` chez vous avant d’appeler l’API.

### Limites de débit

| Limite | Valeur | Au-delà |
| --- | --- | --- |
| Requêtes par clé | 600 par minute | `429 rate_limited`, `Retry-After: 60` |
| Échecs d’authentification par adresse IP (IPv6 : par /64), `403 ip_not_allowed` compris | 30 en 5 minutes | `429 rate_limited`, `Retry-After: 300` |
| Créations de commande (`POST /orders`) | 120 par minute, par compte et par mode de clé | `429 rate_limited` |
| Demandes de paiement par numéro client (direct, production) | 5 en 5 minutes, toutes origines confondues ; un rejeu ne compte pas | `429 rate_limited` ; l’`order_ref` reste libre |
| Rafraîchissement d’une commande directe auprès de l’opérateur | 60 par minute et par commande | Pas d’erreur : l’état connu est renvoyé |
| Codes OTP | 8 en 5 minutes par commande | `429 rate_limited` |
| `POST /codes/lookup` | 60 par minute | `429 rate_limited` |
| `POST /webhook/test` | 10 par heure | `429 rate_limited` |
| `PUT /webhook` | 20 par heure | `429 rate_limited` |
| Plafond du jour, ventes prépayées (production) | Montant fixé par Geny (`limits.wallet_daily_cap`, `0` = aucun) | `429 daily_cap_reached` |
| Plafond du jour, commandes directes (production) | 1 000 par défaut (`limits.direct_daily_cap`) | `429 daily_cap_reached` |
| Corps de requête | 8 Kio | `413 payload_too_large` |

> Après un 429, attendez la durée indiquée par l’en-tête Retry-After avant de réessayer. Pour daily_cap_reached, elle mène jusqu’à minuit, heure de Douala.

## Les clés d’API en détail

Clé de production et clé de test : ce que chacune permet, comment elles sont gardées, changées et refusées.

Votre compte API a deux clés actives, une par monde. L’activation de l’API dans votre espace API crée les deux d’un coup et les affiche une seule fois. Une clé a la forme `gk_live_` ou `gk_test_` suivie de 40 caractères (`A-Z a-z 0-9 _ -`). Le mode de la clé décide de tout : une clé de test ne voit que les commandes, soldes, relevés, événements et webhook de test ; une clé de production, que ceux de production.

> Vos clés se gèrent dans la page Clés d’API ; la liste d’adresses IP, dans Paramètres .

### Production ou test : comparaison

| Aspect | Clé de production gk_live_… | Clé de test gk_test_… |
| --- | --- | --- |
| Paiements | Réels : le client paie par MTN MoMo ou Orange Money | Aucun : aucune demande de paiement, aucun argent ne bouge |
| Codes livrés | `GENY-…`, valables dans l’application | `GENY-TEST-XXXXXXXXXXXXXXXX`, jamais valables dans l’application |
| Référence de commande | `GENY-` + 20 caractères | `TEST-` + 20 caractères |
| `livemode` | `true` | `false` partout |
| Solde prépayé | Réel : rechargé par Mobile Money depuis l’espace API, ou crédité par Geny | Fictif : crédité par `POST /test/wallet/credit`, plafonné à 1 000 000 FCFA |
| Marges (earnings) | Réelles, retirées par vous sur Mobile Money (rubrique « Retirer mes gains ») | Marges de test, jamais versées |
| Commandes, relevé, événements, webhook | Ceux de production | Séparés, propres au test |
| Numéros de test `6X000000N` | Aucun effet : un vrai numéro comme un autre | Choisissent le résultat (voir « Mode direct ») |
| Routes `/test/…` | `403 test_mode_only` | Autorisées |
| Plafonds du jour | Appliqués | Non appliqués |
| Limites de débit | Appliquées | Les mêmes (sauf les 5 demandes de paiement par numéro, propres aux vrais paiements) |
| Compte suspendu par Geny | Refusée : `403 partner_suspended` | Continue de marcher |
| Accès de page de vente suspendu ou API coupée par Geny | Refusée : `403 access_disabled` | Refusée : `403 access_disabled` |

> Passer en production, c’est remplacer la clé de test par la clé de production dans votre configuration (et l’adresse de votre webhook de test par celle de production). Les routes, les champs, les règles et les erreurs sont identiques.

### Cycle de vie d’une clé

1. Création. À l’activation de l’API (une clé de production et une clé de test), puis à chaque « Générer une nouvelle clé ». Votre mot de passe de page de vente est redemandé ; la nouvelle clé s’affiche une seule fois.
2. Stockage chez Geny. Geny ne garde jamais la clé elle-même : seulement son empreinte HMAC-SHA256 (calculée avec un secret du serveur) et ses 12 premiers caractères (par exemple `gk_live_Ab3d`), seuls visibles ensuite dans la page Clés d’API. Une clé perdue ne se retrouve pas : générez-en une nouvelle.
3. Utilisation. Chaque requête porte `Authorization: Bearer <clé>`. La date de dernier usage (« dernier usage », « Dernier appel ») est mise à jour au plus une fois par minute.
4. Rotation. « Générer une nouvelle clé » (production ou test) crée une nouvelle clé pour ce mode. L’ancienne clé active, au choix, « s’arrête tout de suite », « reste valable 24 heures » ou « reste valable 72 heures » : le temps de mettre votre serveur à jour. Une clé déjà en délai de grâce s’arrête aussitôt si vous générez encore une nouvelle clé du même mode.
5. Expiration. Passé son délai de grâce, l’ancienne clé reçoit `401 api_key_expired`. La page Clés d’API affiche « Expire le … » sur une clé en délai de grâce.
6. Révocation. Geny peut révoquer une clé (par exemple après une fuite signalée) : elle reçoit aussitôt `401 api_key_expired`. Générez alors une nouvelle clé.

> Une clé a fuité ? Générez-en une nouvelle sans attendre, avec « s’arrête tout de suite » : l’ancienne est refusée dès l’instant suivant. Pour un simple changement planifié, gardez l’ancienne 24 ou 72 heures pour éviter toute coupure.

### Comment une requête est authentifiée

Geny vérifie dans cet ordre ; le premier refus est renvoyé :

1. En-tête absent, clé mal formée (pas `gk_live_`/`gk_test_` + 40 caractères) ou inconnue : `401 invalid_api_key`.
2. Clé arrivée au bout de son délai de grâce, ou révoquée : `401 api_key_expired`.
3. Adresse IP hors de votre liste (si vous en avez une) : `403 ip_not_allowed`.
4. Identifiant de page de vente suspendu, ou API coupée par Geny : `403 access_disabled`, pour toutes les clés (test comme production). Elles remarchent dès que Geny rétablit l’accès. Identifiant supprimé : le compte est fermé et ses clés reçoivent `401 invalid_api_key`.
5. Compte API suspendu par Geny : `403 partner_suspended`, pour la clé de production seulement ; la clé de test continue de marcher.
6. Plus de 600 requêtes par minute avec cette clé : `429 rate_limited` (`Retry-After: 60`).
7. Route `/test/…` appelée avec une clé de production : `403 test_mode_only`.

> Les refus 401 et 403 ip_not_allowed sont comptés par adresse IP (IPv6 : par bloc /64) : au-delà de 30 en 5 minutes, l’adresse reçoit 429 rate_limited avec Retry-After: 300, même avec une bonne clé. Un serveur mal configuré qui boucle sur une clé périmée se bloque donc lui-même : corrigez la clé plutôt que de réessayer.

### Liste d’adresses IP autorisées

- Facultative, réglée dans la page Paramètres : jusqu’à 20 adresses IP ou plages CIDR (IPv4 ou IPv6), une par ligne. Une adresse IPv4 vue sous forme IPv6 (`::ffff:203.0.113.10`) est reconnue.
- Elle s’applique aux deux clés, test et production. Une requête venue d’ailleurs reçoit `403 ip_not_allowed`, même avec une clé valide : une clé volée devient inutilisable hors de vos serveurs.
- Liste vide : toutes les adresses sont acceptées. Conseillé dès que votre hébergement a une adresse de sortie fixe.

### Où garder vos clés

- Uniquement sur votre serveur : variable d’environnement, fichier de configuration hors du dépôt, coffre de secrets.
- Jamais dans une page web, une application mobile, un dépôt de code ou un journal : quiconque lit la clé de production peut dépenser votre solde prépayé et créer des commandes à votre nom. L’API n’utilise ni cookie ni contrôle d’origine : elle n’est pas faite pour un navigateur.
- Ne mélangez pas les clés : la clé de test dans la configuration de test, la clé de production en production seulement.
- Gardez un solde prépayé modeste et demandez à Geny un plafond du jour : en cas de fuite, la perte reste bornée.

**Exemple : la clé dans une variable d’environnement**

```
# sur le serveur, jamais dans le code
export GENY_API_KEY="gk_test_…"
curl http://localhost:18092/api/v1/partner/account -H "Authorization: Bearer $GENY_API_KEY"
```

## Mode direct : Geny encaisse votre client

"mode":"direct" : le client paie par Mobile Money, Geny crée le code et vous crédite votre marge.

Votre serveur crée la commande ; Geny envoie au téléphone du client une demande de paiement Mobile Money (MTN MoMo ou Orange Money, par USSD, parfois avec un code de confirmation à usage unique) du montant que vous avez fixé. Quand le paiement est confirmé, Geny crée le code, crédite votre marge sur votre compte `earnings` et vous prévient par webhook ; vous lisez le code avec `GET /orders/{order_ref}` et le remettez au client. Vous n’avancez aucun argent et n’avez rien à rembourser en cas d’échec.

### L’argent

| Élément | Règle |
| --- | --- |
| Prix payé par le client | `customer_price` de la commande. Absent : le prix par défaut du forfait (`customer_price.default` de `GET /plans`) : votre prix client fixé dans la page Prix, sinon le prix public, toujours ramené dans la fourchette. |
| Fourchette autorisée | `customer_price.min` à `customer_price.max` : du prix revendeur à son triple (votre marge n’est jamais négative). Hors fourchette : `422 price_out_of_range` avec `min` et `max`. |
| Part de Geny | `wholesale_price` (prix revendeur) : le prix du forfait sur la page de vente |
| Votre marge | `margin` = `customer_price − wholesale_price`, figée à la création de la commande |
| Crédit de la marge | Une seule fois, quand le paiement est confirmé et le code créé : mouvement `margin` sur votre compte `earnings` (référence = `reference` de la commande). Rien n’est crédité pour une commande échouée ou expirée. |
| Versement | Vous retirez vos marges vous-même depuis « Retirer mes gains » : envoi immédiat sur Mobile Money, frais de l’opérateur déduits du montant, aucune commission Geny. Mouvement `payout` (webhook `earnings.paid_out` quand il aboutit) ; un retrait échoué rend le montant et les frais non pris reviennent (`payout_release`). Geny peut aussi verser ou transférer vos marges vers votre solde prépayé (`transfer`). |

### Déroulement complet

1. Lisez le catalogue (`GET /plans`) : `plan_id`, fourchette de prix, opérateurs et préfixes. Relisez-le régulièrement (par exemple une fois par heure) : Geny peut changer les prix.
2. Demandez au client son numéro Mobile Money et son opérateur (`mtn` ou `orange`). Enregistrez un `order_ref` chez vous.
3. `POST /orders` avec `"mode":"direct"` : réponse `201`, `status:"pending"`. La commande est enregistrée avant la demande de paiement : un webhook ne peut pas arriver pour une commande inconnue.
4. Si `payment.requires_otp` vaut `true` : montrez au client `payment.otp_instruction`, demandez-lui le code reçu et envoyez-le avec `POST /orders/{order_ref}/otp`.
5. Le client valide la demande sur son téléphone (code secret Mobile Money).
6. Paiement confirmé : Geny crée le code (ou recharge celui du client), crédite votre marge et envoie le webhook `order.succeeded` (sans le code).
7. `GET /orders/{order_ref}` : `status:"succeeded"` et `code:"GENY-…"`. Enregistrez le code chez vous (il n’est plus renvoyé après `code_days` jours, 30 par défaut) et remettez-le au client.
8. Sans webhook : interrogez `GET /orders/{order_ref}` toutes les 5 s pendant les deux premières minutes, puis toutes les 30 s, jusqu’à `succeeded` ; continuez en espaçant après `failed` ou `expired`.

**Créer une commande directe**

```
curl http://localhost:18092/api/v1/partner/orders -H "Authorization: Bearer gk_test_…" -H "Content-Type: application/json" \
  -d '{"mode":"direct","order_ref":"CMD-1042","plan_id":"95016d46ba9e8f9424fee29f",
       "customer":{"phone":"670000001","operator":"mtn","name":"Paul"},"customer_price":1500,"customer_ref":"client 42"}'
```

**Réponse 201 (valeurs d’illustration)**

```
{"object":"order","order_ref":"CMD-1042","reference":"TEST-0A1B2C3D4E5F60718293","livemode":false,
 "mode":"direct","status":"pending","final":false,"plan":{"id":"<plan_id>","name":"Mensuel 10 Go"},
 "currency":"XAF","wholesale_price":1200,"customer_price":1500,"margin":300,
 "customer":{"phone":"237670000001","operator":"mtn"},"customer_ref":"client 42",
 "payment":{"requires_otp":false,"otp_instruction":""},"code":null,"code_kind":null,"code_balance":null,
 "failure":null,"created_at":1763020000,"updated_at":1763020000}
```

**Lire la commande et son code**

```
curl http://localhost:18092/api/v1/partner/orders/CMD-1042 -H "Authorization: Bearer gk_test_…"
# -> 200 {"status":"succeeded","final":true,"code":"GENY-TEST-…","code_kind":"new","margin":300,…}
```

### Champs de la requête

| Champ | Direct | Sens |
| --- | --- | --- |
| `mode` | obligatoire | `"direct"` |
| `order_ref` | obligatoire | Votre identifiant de commande (idempotence) |
| `plan_id` | obligatoire | `id` d’un forfait de `GET /plans` (sinon `404 plan_not_found`) |
| `customer.phone` | obligatoire | Le numéro qui paie : `6XXXXXXXX`, `2376XXXXXXXX` ou `002376XXXXXXXX` (chaîne ou nombre). Sinon `400 invalid_phone` |
| `customer.operator` | obligatoire | `"mtn"` ou `"orange"`, selon le numéro (sinon `400 invalid_operator`) |
| `customer.name` | facultatif | Nom du client (80 caractères), transmis au fournisseur de paiement |
| `customer_price` | facultatif | Entier à faire payer, dans la fourchette ; absent : le `default` |
| `topup_code` | facultatif | Code `GENY-…` existant à recharger au lieu d’en créer un |
| `customer_ref` | facultatif | Note libre : 30 caractères, lettres, chiffres, espace, `. _ -` (le reste est retiré) |

> Tout autre champ (à la racine ou dans customer) est refusé : 400 invalid_request, avec param qui le nomme.

### Code de confirmation (OTP)

Certains moyens de paiement demandent au client un code à usage unique en plus de la validation USSD. La commande l’indique dans `payment.requires_otp` (et `payment.otp_instruction`, le texte à lui montrer). Envoyez ce code tant que la commande est `pending` :

**Transmettre l’OTP du client**

```
curl http://localhost:18092/api/v1/partner/orders/CMD-1042/otp -H "Authorization: Bearer gk_test_…" -H "Content-Type: application/json" -d '{"otp":"123456"}'
# -> 200 la commande
```

- Code refusé : `400 invalid_otp` (redemandez-le au client). 8 essais par 5 minutes et par commande, puis `429 rate_limited`.
- Commande qui n’attend pas de code (prépayée, déjà finie ou sans OTP) : `409 order_not_awaiting_otp`.
- Opérateur momentanément injoignable : `503 payment_unavailable` ; réessayez.

### Statuts d’une commande directe

| status | final | Sens | Que faire |
| --- | --- | --- | --- |
| `pending` | `false` | Paiement demandé, pas encore confirmé | Attendre le webhook ou interroger |
| `succeeded` | `true` | Payé ; `code` est rempli ; marge créditée | Lire le code et le remettre au client |
| `failed` | `false` | Paiement refusé ou annulé par le client (`failure.code` : `payment_failed`) | Prévenir le client ; proposer une nouvelle commande (nouvel `order_ref`) |
| `expired` | `false` | Le client n’a pas validé dans les 30 minutes (`failure.code` : `payment_expired`) | Idem |

> failed et expired ne sont pas définitifs : une confirmation tardive de l’opérateur peut encore faire passer la commande à succeeded. Vous recevez alors order.succeeded comme pour toute vente, la marge est créditée : livrez le code. Si le client dit avoir payé alors que la commande est failed, donnez-lui la reference et relisez la commande un peu plus tard.

### Règles propres au mode direct

- Le mode direct doit être activé sur votre compte (Vue d’ensemble, « Modes de vente ») ; sinon `403 mode_not_enabled`.
- Numéro camerounais : 9 chiffres commençant par 6, avec ou sans `237` / `00237`. Les préfixes de chaque opérateur sont dans `operators` de `GET /plans`.
- Plafond du jour (production) : `limits.direct_daily_cap` commandes directes ouvertes par jour (1 000 par défaut), puis `429 daily_cap_reached` jusqu’à minuit (Douala). `limits.direct_opened_today` de `GET /account` donne le compte du jour.
- 5 demandes de paiement au plus par numéro client toutes les 5 minutes (production, toutes origines confondues) : `429 rate_limited`, l’`order_ref` reste libre.
- Refus immédiat de l’opérateur : `402 payment_refused` avec `order` (la commande, `status:"failed"`) ; l’`order_ref` est consommé. Un webhook `order.failed` suit aussi : ignorez-le si vous avez traité la réponse.
- Paiement Mobile Money momentanément fermé : `503 payment_unavailable` ; plus aucun moyen d’encaisser cet opérateur : `503 operator_unavailable` (proposez l’autre opérateur). Dans les deux cas rien n’a été demandé au client et l’`order_ref` reste libre.
- `GET /orders/{order_ref}` d’une commande en attente interroge l’opérateur avant de répondre (60 fois par minute et par commande au plus ; au-delà, l’état connu est renvoyé sans erreur).

### Recharger un code existant

Ajoutez `topup_code` : le forfait s’applique au code du client selon la règle de cumul de Geny (voir `effect` de `POST /codes/lookup`), et la commande renvoie le même code avec `code_kind:"topup"` et son nouvel état dans `code_balance`. En mode direct, le code est vérifié à la création de la commande (`422 topup_refused` s’il est inconnu, désactivé, jamais activé ou trop ancien, avec un message à montrer au client) ; s’il disparaît avant le paiement, Geny crée un nouveau code (`code_kind:"new"`) pour ne pas perdre la vente.

**Recharge en mode direct**

```
curl http://localhost:18092/api/v1/partner/orders -H "Authorization: Bearer gk_test_…" -H "Content-Type: application/json" \
  -d '{"mode":"direct","order_ref":"CMD-1050","plan_id":"95016d46ba9e8f9424fee29f","customer":{"phone":"670000001","operator":"mtn"},"topup_code":"GENY-TEST-…"}'
```

### Tester le mode direct

Avec la clé de test, un numéro de 9 chiffres dont les chiffres 3 à 8 sont des zéros (`6X000000N`, par exemple `67000000N` pour MTN, `69000000N` pour Orange) choisit le résultat par son dernier chiffre `N`. L’opérateur doit correspondre au préfixe du numéro (sinon `400 invalid_operator`).

| Numéro (MTN / Orange) | Résultat |
| --- | --- |
| `670000001` / `690000001` | `pending`, puis `succeeded` après 5 s (marge de test créditée) |
| `670000002` / `690000002` | `pending`, puis `failed` après 5 s |
| `670000003` / `690000003` | `pending` avec `requires_otp:true` : OTP `123456` donne `succeeded` ; tout autre OTP, `400 invalid_otp` |
| `670000004` / `690000004` | `pending`, puis `expired` après 30 min (un `simulate` `succeeded` ensuite montre le passage tardif à `succeeded`) |
| `670000009` / `690000009` | `402 payment_refused` immédiat ; la commande est enregistrée `failed`, l’`order_ref` est consommé |
| tout autre numéro valide | `pending` jusqu’à `simulate` |

Le résultat s’applique à la lecture de la commande (`GET /orders/{order_ref}`) ou au passage du balayage de Geny (chaque minute), qui envoie aussi le webhook de test. Pour forcer un résultat sur une commande directe de test pas encore `succeeded` :

**Forcer le résultat (clé de test uniquement)**

```
curl http://localhost:18092/api/v1/partner/test/orders/CMD-1042/simulate -H "Authorization: Bearer gk_test_…" -H "Content-Type: application/json" -d '{"outcome":"succeeded"}'
# outcome : "succeeded" | "failed" | "expired"  -> 200 la commande
# 409 order_not_simulable : commande prépayée ou déjà réussie ; 403 test_mode_only avec une clé de production
```

### Erreurs propres au mode direct

`mode_not_enabled`, `invalid_phone`, `invalid_operator`, `price_out_of_range`, `plan_not_found`, `topup_refused`, `payment_refused`, `payment_unavailable`, `operator_unavailable`, `daily_cap_reached`, `invalid_otp`, `order_not_awaiting_otp`, `idempotency_conflict`, `rate_limited`

## Mode prépayé (wallet) : vous encaissez vous-même

"mode":"wallet" : le prix revendeur est débité de votre solde et le code arrive dans la réponse.

Vous encaissez votre client comme vous voulez (espèces, votre propre Mobile Money, carte…) : Geny ne connaît pas votre prix de vente. Chaque commande débite le prix revendeur (`wholesale_price`) de votre solde prépayé `wallet` et renvoie le code dans la même réponse `201`. Le débit et la création du code se font en une seule opération : jamais de débit sans code, jamais de code sans débit. Votre gain est la différence entre votre prix de vente et le prix revendeur.

### Déroulement

1. Vérifiez votre solde (`GET /account`, `balances.wallet`) ; rechargez-le si besoin (voir plus bas).
2. Encaissez votre client, puis `POST /orders` avec `"mode":"wallet"`.
3. Solde suffisant : le prix revendeur est débité (mouvement `sale`), le code est créé (ou rechargé) ; réponse `201`, `status:"succeeded"`, `final:true`, `code` rempli et `balance.wallet` = solde restant. Le webhook `order.succeeded` suit.
4. Solde insuffisant : `402 insufficient_balance` avec `balance` et `required` ; rien n’est débité, aucun code n’est créé, l’`order_ref` reste libre.
5. Remettez le code au client et enregistrez-le chez vous.

**Vendre en prépayé**

```
curl http://localhost:18092/api/v1/partner/orders -H "Authorization: Bearer gk_test_…" -H "Content-Type: application/json" \
  -d '{"mode":"wallet","order_ref":"CMD-1043","plan_id":"95016d46ba9e8f9424fee29f","customer":{"phone":"690000001"}}'
```

**Réponse 201 (valeurs d’illustration)**

```
{"object":"order","order_ref":"CMD-1043","reference":"TEST-7C2D9E0F1A3B5C6D7E8F","livemode":false,
 "mode":"wallet","status":"succeeded","final":true,"plan":{"id":"<plan_id>","name":"Mensuel 10 Go"},
 "currency":"XAF","wholesale_price":1200,"customer_price":1200,"margin":0,
 "customer":{"phone":"237690000001","operator":""},"customer_ref":"","payment":null,
 "code":"GENY-TEST-…","code_kind":"new","code_balance":null,"failure":null,
 "created_at":1763020100,"updated_at":1763020100,"balance":{"wallet":8800}}
```

### Champs de la requête

| Champ | Prépayé | Sens |
| --- | --- | --- |
| `mode` | obligatoire | `"wallet"` |
| `order_ref` | obligatoire | Votre identifiant de commande (idempotence) |
| `plan_id` | obligatoire | `id` d’un forfait de `GET /plans` |
| `customer.phone` | facultatif | Numéro du client, pour vos recherches ; vérifié s’il est donné (`400 invalid_phone`) |
| `customer.operator` | inutile | Non utilisé (la commande garde `operator:""`) |
| `customer.name` | facultatif | Nom du client |
| `customer_price` | ignoré | Votre prix de vente ne regarde que vous ; `customer_price` de la commande = prix revendeur, `margin` = `0` |
| `topup_code` | facultatif | Code `GENY-…` à recharger : même code renvoyé, `code_kind:"topup"`, `code_balance` rempli |
| `customer_ref` | facultatif | Note libre (30 caractères) |

> Les champs ignorés comptent quand même pour l’idempotence : rejouez une commande avec exactement le même corps.

### Recharger votre solde prépayé

- Par Mobile Money, vous-même, depuis la page « Recharger » de votre espace API : saisissez un montant entier de 1 000 à 500 000 FCFA et un numéro MTN MoMo ou Orange Money ; validez la demande de paiement sur ce téléphone (et saisissez le code de confirmation si l’opérateur en demande un). Le solde de production est crédité dès que le paiement est confirmé : mouvement `credit` (référence `GENY-…`, note « Recharge Mobile Money ») et webhook `wallet.credited`. Un paiement refusé ou non validé à temps ne crédite rien.
- Conditions : mode prépayé activé, compte non suspendu (sinon `partner_suspended`), Mobile Money ouvert. Trois recharges au plus en attente de confirmation à la fois, dix lancées par heure.
- Par Geny : versez l’argent à Geny (Mobile Money, banque, espèces) avec une référence ; Geny crédite votre solde (mouvement `credit`, référence `ADM-…`) et vous recevez `wallet.credited`.
- Par transfert de vos marges du mode direct : Geny peut passer vos gains `earnings` vers le solde `wallet` (mouvement `transfer`, référence `TRF-…`, sur chacun des deux comptes).

### Plafond du jour et alerte de solde bas

- Plafond du jour (production) : si Geny a fixé `limits.wallet_daily_cap`, une vente qui ferait dépasser ce montant (somme des prix revendeur débités depuis minuit, heure de Douala, `limits.wallet_spent_today`) reçoit `429 daily_cap_reached`, avec `Retry-After` jusqu’à minuit. `0` = pas de plafond.
- Alerte de solde bas (production) : quand une vente fait passer votre solde sous le seuil convenu avec Geny (affiché dans Paramètres, « Alerte solde bas »), Geny envoie une fois le webhook `wallet.low_balance` : `{"object":"balance","account":"wallet","balance":…,"threshold":…,"currency":"XAF"}`. Rechargez avant d’atteindre zéro.

### Remboursements

Seul Geny rembourse, et seulement une vente prépayée de production dont le nouveau code n’a jamais servi (jamais activé sur un appareil) ; une recharge de code ne se rembourse pas. Le code est désactivé, le prix revendeur revient sur votre solde (mouvement `refund`), la commande passe à `refunded` (`final:true`) et vous recevez le webhook `order.refunded`.

### Tester le mode prépayé

Le solde de test est séparé et fictif. Créditez-le vous-même ; `nonce` (1 à 64 caractères) rend l’appel idempotent : le même `nonce` ne crédite qu’une fois. Le solde de test est plafonné à 1 000 000 FCFA ; chaque crédit émet `wallet.credited` (référence `TST-<nonce>`).

**Créditer le solde de test puis vendre**

```
curl http://localhost:18092/api/v1/partner/test/wallet/credit -H "Authorization: Bearer gk_test_…" -H "Content-Type: application/json" -d '{"amount":10000,"nonce":"t1"}'
# -> 200 {"balance":10000}
curl http://localhost:18092/api/v1/partner/orders -H "Authorization: Bearer gk_test_…" -H "Content-Type: application/json" \
  -d '{"mode":"wallet","order_ref":"CMD-1043","plan_id":"95016d46ba9e8f9424fee29f"}'
# -> 201 {"status":"succeeded","code":"GENY-TEST-…","balance":{"wallet":…}}
```

**Recharger un code de test**

```
curl http://localhost:18092/api/v1/partner/orders -H "Authorization: Bearer gk_test_…" -H "Content-Type: application/json" \
  -d '{"mode":"wallet","order_ref":"CMD-1044","plan_id":"95016d46ba9e8f9424fee29f","topup_code":"GENY-TEST-…"}'
# en test, topup_code doit être un code de test déjà reçu ; code_balance est une valeur fictive fixe
```

### Erreurs propres au mode prépayé

`mode_not_enabled`, `insufficient_balance`, `daily_cap_reached`, `plan_not_found`, `invalid_phone`, `topup_refused`, `plan_rejected`, `idempotency_conflict`, `partner_suspended`, `rate_limited`

## Webhooks

Geny appelle votre serveur à chaque événement de votre compte, pour le mode de la clé qui a réglé l’adresse.

### Régler l’adresse

Chaque mode a son propre webhook et son propre secret : réglez-le avec la clé de test pour le test, avec la clé de production pour la production (ou depuis la page Webhook de votre espace API, avec les mêmes règles).

**Enregistrer le webhook**

```
curl -X PUT http://localhost:18092/api/v1/partner/webhook -H "Authorization: Bearer gk_test_…" -H "Content-Type: application/json" \
  -d '{"url":"https://boutique.example/geny/webhook","enabled":true}'
# -> 200 {"url":"https://boutique.example/geny/webhook","enabled":true,"disabled_by_admin":false,"secret":"whsec_…"}
```

| Champ | Sens |
| --- | --- |
| `url` | `https` obligatoire, 300 caractères au plus, nom d’hôte public (pas d’adresse IP privée, ni `localhost`, ni `.local` / `.internal`), sans identifiants ni `#`. Adresse refusée : `400 invalid_request`, `param:"url"`. |
| `enabled` | `false` suspend l’envoi sans oublier l’adresse, `true` le reprend. Absent : l’état ne change pas (un nouveau webhook est activé). |
| `rotate_secret` | `true` : nouveau secret, renvoyé dans cette réponse seulement ; l’ancien ne signe plus rien. |
| `secret` | Réponse seulement : `whsec_…`, renvoyé une seule fois (premier réglage ou `rotate_secret`). Gardez-le pour vérifier les signatures. |

- `DELETE /webhook` retire l’adresse (`200 {"ok":true}`) ; les événements suivants restent lisibles dans `GET /events`, sans envoi (`skipped`).
- `POST /webhook/test` envoie un événement `ping` : `202 {"event_id":"evt_…"}` ; `409 webhook_not_configured` sans adresse, `409 webhook_disabled` quand il est désactivé. 10 par heure.
- `PUT /webhook` : 20 par heure (chaque adresse est vérifiée auprès du DNS).
- Geny peut désactiver votre webhook ou retirer son adresse (par exemple s’il vise un tiers) : `PUT` et `DELETE /webhook` répondent alors `403 webhook_disabled_by_admin` jusqu’à ce que Geny le réactive.

### Événements

| Type | Quand | data.object |
| --- | --- | --- |
| `order.succeeded` | Commande réussie : directe confirmée, vente prépayée, ou `failed`/`expired` devenue `succeeded` | La commande, sans le code |
| `order.failed` | Paiement direct refusé ou annulé (y compris un refus immédiat `402 payment_refused`) | La commande |
| `order.expired` | Paiement direct non validé à temps | La commande |
| `order.refunded` | Vente prépayée remboursée par Geny | La commande |
| `wallet.credited` | Solde prépayé crédité (recharge Mobile Money confirmée, crédit de Geny, crédit de test) | Le mouvement (mêmes champs que `GET /ledger`) |
| `wallet.low_balance` | Le solde prépayé vient de passer sous le seuil convenu (production) | `{"object":"balance","account":"wallet","balance","threshold","currency"}` |
| `earnings.paid_out` | Un versement de vos marges a abouti | `{"object":"payout","reference","amount","currency","status","earnings_balance"}` |
| `ping` | `POST /webhook/test` | `{"object":"ping","account","created_at"}` |

### Requête envoyée

**POST reçu par votre serveur**

```
POST /geny/webhook HTTP/1.1
Host: boutique.example
Content-Type: application/json
User-Agent: Geny-Webhooks/1
Geny-Event-Id: evt_4b1f0c9a2e7d3a5c6b8e
Geny-Event-Type: order.succeeded
Geny-Signature: t=1763020090,v1=5f2c…e91a

{"id":"evt_4b1f0c9a2e7d3a5c6b8e","object":"event","type":"order.succeeded","livemode":true,"created_at":1763020090,
 "api_version":"2026-11-13","data":{"object":{"object":"order","order_ref":"CMD-1042","status":"succeeded",…}}}
```

> Le code n’est jamais dans un webhook. À la réception d’order.succeeded, appelez GET /orders/{order_ref} avec votre clé pour lire le code : une adresse de webhook qui fuit ne révèle aucun code, et une notification falsifiée ne peut pas vous faire livrer un faux code.

### Vérifier la signature

`Geny-Signature` vaut `t=<secondes Unix>,v1=<signature>`, où la signature est le HMAC-SHA256 en hexadécimal, avec votre secret entier (`whsec_…`, préfixe compris) comme clé, de la chaîne `<t>.<corps brut>`. Vérifiez sur le corps brut reçu, avant tout décodage JSON ; refusez un écart de plus de 5 minutes avec votre horloge ; comparez en temps constant ; répondez `400` si la signature est fausse.

**Python (Flask)**

```
import hmac, hashlib, time
from flask import Flask, request

SECRET = "whsec_…"  # depuis votre coffre de secrets

def verify(secret, header, body: bytes) -> bool:
    try:
        parts = dict(p.split("=", 1) for p in header.split(","))
        t = int(parts["t"])
    except (KeyError, ValueError):
        return False
    if abs(time.time() - t) > 300:
        return False
    expected = hmac.new(secret.encode(), f"{t}.".encode() + body, hashlib.sha256).hexdigest()
    return hmac.compare_digest(expected, parts.get("v1", ""))

app = Flask(__name__)

@app.post("/geny/webhook")
def webhook():
    if not verify(SECRET, request.headers.get("Geny-Signature", ""), request.get_data()):
        return "", 400
    event = request.get_json()
    # dédoublonner sur event["id"], puis traiter à part (file de tâches)
    return "", 204
```

**PHP**

```
<?php
function geny_verify(string $secret, string $header, string $body): bool {
    $parts = [];
    foreach (explode(',', $header) as $p) {
        $kv = explode('=', $p, 2);
        if (count($kv) === 2) $parts[$kv[0]] = $kv[1];
    }
    if (!isset($parts['t'], $parts['v1']) || abs(time() - (int)$parts['t']) > 300) return false;
    $expected = hash_hmac('sha256', $parts['t'] . '.' . $body, $secret);
    return hash_equals($expected, $parts['v1']);
}

$body = file_get_contents('php://input');   // corps brut, avant json_decode
if (!geny_verify(getenv('GENY_WEBHOOK_SECRET'), $_SERVER['HTTP_GENY_SIGNATURE'] ?? '', $body)) {
    http_response_code(400); exit;
}
$event = json_decode($body, true);
// dédoublonner sur $event['id'], puis traiter
http_response_code(204);
```

**Node.js (Express)**

```
const crypto = require('crypto');
const express = require('express');

function verify(secret, header, body /* Buffer */) {
  const parts = {};
  for (const p of String(header || '').split(',')) {
    const i = p.indexOf('=');
    if (i > 0) parts[p.slice(0, i)] = p.slice(i + 1);
  }
  if (!parts.t || !parts.v1 || Math.abs(Date.now() / 1000 - Number(parts.t)) > 300) return false;
  const expected = crypto.createHmac('sha256', secret).update(parts.t + '.').update(body).digest('hex');
  const a = Buffer.from(expected), b = Buffer.from(parts.v1);
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}

const app = express();
// express.raw garde le corps brut : pas express.json() sur cette route
app.post('/geny/webhook', express.raw({ type: 'application/json' }), (req, res) => {
  if (!verify(process.env.GENY_WEBHOOK_SECRET, req.get('Geny-Signature'), req.body)) return res.sendStatus(400);
  const event = JSON.parse(req.body.toString('utf8'));
  // dédoublonner sur event.id, puis traiter
  res.sendStatus(204);
});
```

### Règles de traitement

- Répondez vite par un `2xx` (en moins de 10 s), puis traitez à part. Toute autre réponse, une redirection (`3xx`, jamais suivie) ou un délai dépassé compte comme un échec ; un envoi entier (connexion, TLS, réponse) est abandonné après 15 s.
- Dédoublonnez sur `Geny-Event-Id` (le champ `id` du corps) : un même événement peut arriver plusieurs fois.
- Aucun ordre garanti : un `order.failed` peut arriver après un `order.succeeded` de la même commande. `GET /orders/{order_ref}` fait foi.
- Relances après un échec : 1 min, 5 min, 15 min, 1 h, 3 h, 6 h puis 12 h. Après la 8e tentative (environ 22 h), l’événement passe en `failed` ; Geny peut le renvoyer à votre demande, et `GET /events` le garde 30 jours.
- Geny vérifie à chaque envoi que votre nom d’hôte pointe vers une adresse publique ; un certificat TLS valide est exigé.
- Test et production sont séparés : événements de test (`livemode:false`) vers l’adresse de test, signés avec le secret de test ; idem en production.

## Autres routes

Compte, catalogue, commandes, codes, relevé et événements. Chemins relatifs à l’adresse de base.

| Méthode et chemin | Rôle |
| --- | --- |
| `GET /account` | Votre compte : modes, soldes, plafonds, webhook |
| `GET /plans` | Votre catalogue : forfaits, prix revendeur, fourchette de prix client, opérateurs |
| `POST /orders` | Créer une commande (direct ou prépayé, nouveau code ou recharge) |
| `GET /orders/{order_ref}` | Lire une commande, avec son code |
| `GET /orders` | Lister vos commandes (jamais de code) |
| `POST /orders/{order_ref}/otp` | Code de confirmation du client (mode direct) |
| `POST /codes/lookup` | Examiner un code avant de le recharger |
| `GET /ledger` | Mouvements du solde prépayé ou des marges |
| `GET /events` | Notifications émises et leur livraison |
| `PUT /webhook`, `DELETE /webhook`, `POST /webhook/test` | Régler, retirer, essayer votre webhook |
| `POST /test/orders/{order_ref}/simulate`, `POST /test/wallet/credit` | Clé de test seulement |

### GET /account

**GET /account**

```
curl http://localhost:18092/api/v1/partner/account -H "Authorization: Bearer gk_test_…"
# -> {"object":"account","id":"pt_…","name":"…","livemode":false,"modes":{"direct":true,"wallet":true},
#     "balances":{"wallet":…,"earnings":…,"currency":"XAF"},
#     "limits":{"wallet_daily_cap":0,"wallet_spent_today":…,"direct_daily_cap":1000,"direct_opened_today":…},
#     "webhook":{"url":"…","enabled":true,"disabled_by_admin":false},"code_days":30}
```

`balances.wallet` : solde prépayé disponible ; `balances.earnings` : marges du mode direct que Geny vous doit. `limits` : plafonds du jour (`0` = aucun) et ce qui en est consommé. `webhook` : `null` sans adresse. Tout est propre au mode de la clé.

### GET /plans

**GET /plans**

```
curl http://localhost:18092/api/v1/partner/plans -H "Authorization: Bearer gk_test_…"
# -> {"object":"list","data":[{"id":"…","name":"…","quota_bytes":…,"duration_value":30,"duration_unit":"days",
#     "window":null,"device_limit":null,"public_price":…,"wholesale_price":…,
#     "customer_price":{"min":…,"max":…,"default":…},"modes":["direct","wallet"]}],
#     "operators":[{"id":"mtn","name":"MTN Mobile Money","short":"MTN MoMo","prefixes":[…]},{"id":"orange",…}]}
```

Ce sont les forfaits en vente sur la page de vente, à leur prix (le prix revendeur), dans le même ordre : c’est exactement ce que `POST /orders` accepte. `quota_bytes` `null` = illimité ; `customer_price` vaut `null` si le mode direct n’est pas activé.

### GET /orders et pagination

Filtres : `order_ref`, `status` (`pending`, `succeeded`, `failed`, `expired`, `refunded`), `mode` (`direct`, `wallet`), `created_gte`, `created_lt` (secondes Unix), `limit` (1 à 100, 20 par défaut), `starting_after` (l’`order_ref` du dernier élément reçu). Plus récentes d’abord ; les éléments ne contiennent jamais de code.

**Parcourir toutes les commandes réussies**

```
curl "http://localhost:18092/api/v1/partner/orders?status=succeeded&limit=100" -H "Authorization: Bearer gk_test_…"
# -> {"object":"list","data":[…,{"order_ref":"CMD-0900",…}],"has_more":true}
curl "http://localhost:18092/api/v1/partner/orders?status=succeeded&limit=100&starting_after=CMD-0900" -H "Authorization: Bearer gk_test_…"
# … jusqu’à "has_more":false
```

### POST /codes/lookup

Avant une recharge, pour montrer au client l’état de son code et ce que chaque forfait lui donnerait. C’est un `POST` : le code va dans le corps, jamais dans l’adresse. 60 par minute.

**POST /codes/lookup**

```
curl http://localhost:18092/api/v1/partner/codes/lookup -H "Authorization: Bearer gk_test_…" -H "Content-Type: application/json" -d '{"code":"GENY-…"}'
# -> {"object":"code","rechargeable":true,
#     "balance":{"plan_name":"…","status":"active","quota_bytes":…,"remaining_bytes":…,"expires_at":…,"trial":false,…},
#     "plans":[{"id":"…","wholesale_price":…,"customer_price":{…},"effect":"stack","remaining_bytes":…,"expires_at":…}]}
```

- `balance.status` : `unused` (jamais activé), `active`, `expired` ou `used_up` (volume épuisé).
- `effect` : `stack` (volume ajouté, durée prolongée depuis la fin actuelle), `renew` (code expiré : nouvelle période dès aujourd’hui), `replace` (forfait d’une autre nature : nouvelle période, le reste est perdu), `start` (code d’essai pas encore activé : le forfait démarre à l’activation).
- Code non rechargeable : `422 topup_refused` avec le message à montrer au client. En test, seuls vos codes de test sont connus.

### GET /ledger

Votre relevé, compte par compte : `account=wallet` (solde prépayé, par défaut) ou `account=earnings` (marges du mode direct). `limit` (1 à 100) et `starting_after` (un `id` de mouvement). La réponse donne aussi `balance`, le solde actuel. `amount` est signé (négatif pour une sortie) ; `balance_after` n’est jamais négatif ; un mouvement n’est jamais modifié ni supprimé.

**GET /ledger**

```
curl "http://localhost:18092/api/v1/partner/ledger?account=earnings" -H "Authorization: Bearer gk_test_…"
# -> {"object":"list","balance":3200,"has_more":false,"data":[{"id":5121,"account":"earnings","kind":"margin",
#     "amount":300,"balance_after":3200,"ref":"GENY-…","note":"","created_at":1763020090,"currency":"XAF"}]}
```

| kind | Compte | Sens |
| --- | --- | --- |
| `credit` | `wallet` | Solde crédité : recharge Mobile Money (`GENY-…`), crédit de Geny (`ADM-…`), crédit de test (`TST-…`) |
| `sale` | `wallet` | Vente prépayée : prix revendeur débité (`ref` = référence de la commande) |
| `refund` | `wallet` | Vente prépayée remboursée par Geny : prix revendeur rendu |
| `margin` | `earnings` | Marge d’une commande directe confirmée |
| `payout` | `earnings` | Versement de vos marges par Geny sur Mobile Money |
| `payout_release` | `earnings` | Versement échoué : montant rendu |
| `transfer` | les deux | Marges passées vers le solde prépayé (`TRF-…`, un mouvement sur chaque compte) |
| `debit` | les deux | Correction par Geny |

### GET /events

Les notifications du mode de la clé, gardées 30 jours : journal de livraison de vos webhooks, et solution de repli si votre serveur ne peut pas en recevoir. Paramètres : `type`, `order_ref`, `limit`, `starting_after` (un `id` d’événement). `delivery.status` : `pending` (à envoyer ou en relance), `sending`, `delivered`, `failed` (abandonné après 8 tentatives) ou `skipped` (aucun webhook actif à ce moment).

**GET /events**

```
curl "http://localhost:18092/api/v1/partner/events?type=order.succeeded&limit=50" -H "Authorization: Bearer gk_test_…"
# -> {"object":"list","has_more":false,"data":[{"id":"evt_…","type":"order.succeeded","created_at":…,
#     "delivery":{"status":"delivered","attempts":1,"last_status":200,"next_attempt":…},"data":{"object":{…}}}]}
```

### Webhook

**PUT / DELETE /webhook, POST /webhook/test**

```
curl -X PUT http://localhost:18092/api/v1/partner/webhook -H "Authorization: Bearer gk_test_…" -H "Content-Type: application/json" -d '{"url":"https://boutique.example/geny/webhook"}'
curl -X PUT http://localhost:18092/api/v1/partner/webhook -H "Authorization: Bearer gk_test_…" -H "Content-Type: application/json" -d '{"rotate_secret":true}'
curl -X PUT http://localhost:18092/api/v1/partner/webhook -H "Authorization: Bearer gk_test_…" -H "Content-Type: application/json" -d '{"enabled":false}'
curl -X POST http://localhost:18092/api/v1/partner/webhook/test -H "Authorization: Bearer gk_test_…"
# -> 202 {"event_id":"evt_…"}
curl -X DELETE http://localhost:18092/api/v1/partner/webhook -H "Authorization: Bearer gk_test_…"
# -> 200 {"ok":true}
```

**En production : même chose avec la clé de production**

```
curl http://localhost:18092/api/v1/partner/account -H "Authorization: Bearer gk_live_…"
```

## Erreurs

Chaque code stable, son statut HTTP, ce qu’il signifie et quoi faire.

| Code | HTTP | Signification | Que faire |
| --- | --- | --- | --- |
| `invalid_api_key` | 401 | Clé absente, mal formée ou inconnue | Vérifier la clé et l’en-tête `Authorization: Bearer` |
| `api_key_expired` | 401 | Ancienne clé après son délai de grâce, ou clé révoquée | Utiliser la nouvelle clé (en générer une si besoin) |
| `ip_not_allowed` | 403 | Adresse IP hors de votre liste | Ajouter l’adresse de sortie de votre serveur dans Paramètres |
| `partner_suspended` | 403 | Compte suspendu par Geny (clé de production seulement) | Contacter Geny |
| `access_disabled` | 403 | Identifiant de page de vente suspendu, ou API coupée par Geny (toutes les clés) | Contacter Geny |
| `mode_not_enabled` | 403 | Mode `direct` ou `wallet` non activé sur votre compte | L’activer (Vue d’ensemble, Modes de vente) ou utiliser l’autre mode |
| `test_mode_only` | 403 | Route de test appelée avec une clé de production | Utiliser la clé de test |
| `webhook_disabled_by_admin` | 403 | `PUT` ou `DELETE /webhook` alors que Geny a désactivé ou retiré votre webhook | Contacter Geny |
| `invalid_request` | 400 | Champ manquant, inconnu ou invalide (`param` le nomme), JSON qui n’est pas un objet, paramètre de liste invalide | Corriger la requête |
| `invalid_phone` | 400 | Numéro qui n’est pas camerounais (9 chiffres commençant par 6) | Redemander le numéro au client |
| `invalid_operator` | 400 | Opérateur inconnu (en test : qui ne correspond pas au numéro) | Envoyer `mtn` ou `orange` selon le numéro |
| `invalid_otp` | 400 | Code de confirmation refusé | Redemander le code au client |
| `insufficient_balance` | 402 | Solde prépayé inférieur au prix revendeur (`balance`, `required`) | Recharger le solde (page Recharger ou Geny) |
| `payment_refused` | 402 | L’opérateur a refusé la demande ; `order` donne la commande (`failed`) | Prévenir le client ; réessayer avec un nouvel `order_ref` |
| `plan_not_found` | 404 | Forfait inconnu ou retiré de votre catalogue | Relire `GET /plans` |
| `order_not_found` | 404 | Aucune commande de cet `order_ref` pour cette clé | Vérifier `order_ref` et le mode de la clé |
| `idempotency_conflict` | 409 | `order_ref` déjà utilisé avec une requête différente | Renvoyer exactement la même requête, ou prendre un nouvel `order_ref` |
| `order_not_awaiting_otp` | 409 | OTP envoyé pour une commande qui n’en attend pas | Relire la commande |
| `order_not_simulable` | 409 | `simulate` sur une commande prépayée ou déjà réussie (test) | Simuler une commande directe pas encore réussie |
| `webhook_not_configured` | 409 | Test de webhook sans adresse enregistrée | `PUT /webhook` d’abord |
| `webhook_disabled` | 409 | Test de webhook alors qu’il est désactivé (par vous ou par Geny) | `PUT /webhook` avec `"enabled":true`, ou contacter Geny |
| `payload_too_large` | 413 | Corps de plus de 8 Kio | Alléger la requête |
| `unsupported_media_type` | 415 | `Content-Type` autre que `application/json` | Ajouter l’en-tête |
| `price_out_of_range` | 422 | `customer_price` hors de `min`…`max` (renvoyés) | Corriger le prix |
| `topup_refused` | 422 | Code à recharger inconnu, désactivé, jamais activé ou trop ancien (message explicite) | Montrer le message au client |
| `plan_rejected` | 422 | Ce forfait ne peut pas s’appliquer à ce code | Proposer un autre forfait |
| `daily_cap_reached` | 429 | Plafond du jour atteint (ventes prépayées ou commandes directes, heure de Douala) | Attendre minuit (`Retry-After`) ou contacter Geny |
| `rate_limited` | 429 | Trop de requêtes ; `Retry-After` donne l’attente en secondes | Attendre puis réessayer |
| `payment_unavailable` | 503 | Paiement Mobile Money momentanément indisponible (rien n’a été demandé au client) | Réessayer plus tard, même `order_ref` |
| `operator_unavailable` | 503 | Plus aucun moyen d’encaisser cet opérateur pour l’instant | Proposer l’autre opérateur, ou réessayer plus tard |
| `not_found` `method_not_allowed` `service_unavailable` | 404 / 405 / 5xx | Codes génériques : chemin inconnu, méthode non prévue, panne du service | Vérifier le chemin et la méthode ; pour un 5xx, réessayer avec le même `order_ref` |

> En cas d’erreur réseau, de délai dépassé ou de réponse 5xx, ne supposez rien : renvoyez la même requête avec le même order_ref, ou lisez la commande. Journalisez toujours request_id.

## Passer en production : checklist

À cocher avant de remplacer la clé de test par la clé de production.

- La clé de production est dans le coffre de secrets du serveur, jamais dans une page, une application ou un dépôt ; la clé de test n’est pas utilisée en production.
- Les appels partent uniquement de votre serveur ; si son adresse de sortie est fixe, elle est inscrite dans la liste d’adresses IP (Paramètres).
- Chaque commande a un `order_ref` unique, enregistré avant l’appel ; un délai dépassé est rattrapé en renvoyant la même requête ou par `GET /orders/{order_ref}`.
- Les erreurs sont traitées par leur `code` (pas par le message), `request_id` est journalisé, `Retry-After` est respecté.
- Mode direct : le code de confirmation (`requires_otp`) est demandé au client ; `failed` et `expired` ne sont pas traités comme définitifs ; un `succeeded` tardif livre le code.
- Mode direct : vos prix client sont fixés (page Prix) ou envoyés dans `customer_price`, toujours dans la fourchette relue depuis `GET /plans`.
- Mode prépayé : le solde de production est rechargé, surveillé (`GET /account`, webhook `wallet.low_balance`) et `402 insufficient_balance` est prévu.
- Le code est lu par `GET /orders/{order_ref}` et enregistré chez vous dès la réussite (il n’est plus renvoyé après `code_days` jours), puis remis au client.
- Webhook de production réglé avec la clé de production ; signature vérifiée sur le corps brut, tolérance de 5 minutes, dédoublonnage sur `Geny-Event-Id`, réponse `2xx` rapide ; `POST /webhook/test` reçu et vérifié.
- Tous les numéros de test ont été essayés : réussite, échec, OTP, refus immédiat, expiration puis réussite tardive, recharge d’un code, rejeu d’un `order_ref`.
- Le relevé `GET /ledger` est rapproché de vos ventes (chaque `sale` et chaque `margin`).

> Pour toute question, donnez à Geny le request_id de la réponse et l’order_ref concerné.
