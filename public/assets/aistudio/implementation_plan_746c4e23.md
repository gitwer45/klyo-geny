# Dossier PDF Complet du Projet & Envoi par E-mail (Gmail)

Ce plan détaille la génération d'un document PDF professionnel, exhaustif et structuré couvrant l'intégralité du projet depuis sa création jusqu'à aujourd'hui (incluant un cahier des charges complet pour redémarrer une V2 avec votre propre clé API), ainsi que son envoi direct par Gmail à l'adresse `hermannsidi0@gmail.com` et son téléchargement instantané depuis la console Super-Admin.

---

## Revue Utilisateur & Décisions Clés

> [!IMPORTANT]
> Vérifiez les choix ci-dessous avant le lancement de l'implémentation. Après validation du plan, une carte d'autorisation Google vous sera présentée afin d'activer l'envoi d'e-mails via votre compte Gmail.

- **Décision confirmée — Destinataire e-mail** : L'envoi du PDF par e-mail sera préconfiguré vers **`hermannsidi0@gmail.com`** (modifiable avant envoi si nécessaire).
- **Option recommandée — Double accès au document** : En plus de l'envoi par Gmail, un bouton **Télécharger le PDF** sera disponible dans la console Super-Admin pour consulter ou archiver immédiatement le fichier.
- **Option recommandée — Niveau de détail** : Dossier complet combinant **vision produit & métier**, **architecture technique exhaustive** et **feuille de route V2 clé en main** (où vous fournissez votre propre clé API).
- **Option recommandée — Confidentialité** : Le PDF documente l'ensemble des mécanismes réels du projet de manière professionnelle et réutilisable, **sans jamais inclure de clés API réelles, mots de passe, adresses IP serveur ou données personnelles de clients**.

---

## 1. Vue d'Ensemble & Contenu du Dossier PDF

- **Ce que cela fait** : Produit un document PDF vectoriel A4 de qualité éditoriale (multi-pages avec page de garde, sommaire détaillé, tableaux structurés, schémas de flux, encadrés de bonnes pratiques et numérotation de pages) qui ne laisse aucun module de côté, puis permet de l'envoyer en pièce jointe via Gmail vers `hermannsidi0@gmail.com` ou de le télécharger localement.
- **Public cible** : Porteur de projet / Super-Admin souhaitant disposer d'une documentation de référence complète pour relancer, piloter ou confier à une équipe technique la construction d'une plateforme similaire en V2.
- **Valeur clé** : Capitaliser sur 100 % des fonctionnalités livrées, des règles financières éprouvées et des enseignements de production sans repartir de zéro ni oublier aucun cas limite.

### Structure complète en 12 chapitres du PDF généré

1. **Page de Garde & Synthèse Exécutive** — Contexte, vision du projet, modèle de distribution multi-niveaux et fiche d'identité fonctionnelle complète.
2. **Hiérarchie Multi-Tenant à 4 Niveaux & Gouvernance** — Super-Admin principal, Partenaires API externes, Distributeurs (sous-partenaires à marges isolées) et Revendeurs finaux ; cycle de vie, suspension, transfert et migration de comptes.
3. **Vitrine Boutique & Moteur de Vente** — Catalogue dynamique, tarification à 3 niveaux (globale, par revendeur, dédiée bots), paiements Mobile Money Direct (MTN MoMo / Orange Money avec OTP), mode Wallet, pass gratuit, recharge de code existant, vérification de code / appareils connectés et distribution des applications (Android APK, Windows EXE, guides).
4. **Moteur Financier, Comptabilité & Retraits Mobile Money 24/7** — Séparation stricte des fonds propriétaire/distributeurs, calcul de marges, retraits automatisés 24h/24, vérification de liquidité en direct, plafonds de sécurité (journalier, par numéro, délai entre retraits), grand livre (ledger) et réconciliation.
5. **Résilience, Bascule Automatique & Continuité de Service** — Activation automatique du forçage sur l'API principale lors d'une clé partenaire expirée ou bloquée (`401`/`403`) avec isolation comptable des sous-distributeurs, cache persistant sur disque avec repli jusqu'à 7 jours, séparation entre plafonds métier et saturation API amont, et partage de plateforme avec consentement.
6. **Bots de Vente Automatisés : WhatsApp & Telegram** — Bot WhatsApp multi-tenant (appairage par code ou QR, reconnexion automatique, protection des contacts enregistrés, bannières visuelles dynamiques, cartes/boutons interactifs natifs, panneau `.admin`, commandes réservées propriétaire) et Bot Telegram natif (configuration BotFather, ventes et suivi).
7. **API Publique Marque Blanche & Webhooks** — Endpoints partenaires (compte, forfaits, commandes, OTP, consultation, ledger, événements, retraits), gestion/rotation de clés, webhooks signés HMAC, outil de test et réconciliateur asynchrone.
8. **Communications, Régie Publicitaire Interne & Expérience PWA** — Annonces obligatoires ciblées par rôle, gestionnaire d'encarts publicitaires avec médias et statistiques d'impressions/clics, installation Progressive Web App et mode hors-ligne.
9. **Sécurité, Contrôles d'Accès & Audit Continu** — Sessions sécurisées (`HttpOnly`), limitation anti-force brute, verrouillage du numéro de paiement revendeur, protection optionnelle anti-capture d'écran et audit périodique de validité des clés API partenaires.
10. **Architecture Technique, Performance & Infrastructure** — Organisation applicative (interface web, serveur API, bots, cache), configuration reverse proxy HTTPS/HTTP2/Gzip, optimisation mémoire et réseau IPv4 en production.
11. **Retours d'Expérience & Leçons de Production** — Incidents réels résolus (clés expirées, saturation cache/API, stabilité mémoire et connexions WhatsApp, déploiement fiable) et règles d'or opérationnelles.
12. **Cahier des Charges & Feuille de Route V2 (Avec Votre Propre Clé API)** — Architecture cible recommandée (base relationnelle PostgreSQL, worker bots isolé, backend modulaire, gestion propre de votre clé API unique), découpage en phases de développement (MVP → Finances & Multi-tenant → Bots & API → Industrialisation) et checklist complète de mise en production.

---

## 2. Expérience Utilisateur & Design Visuel

### Parcours Utilisateur (Super-Admin)

1. Le Super-Admin ouvre sa console habituelle (onglet **Vue d'ensemble**) et retrouve la carte dédiée **Dossier Bilan PDF & Envoi Gmail**.
2. Il consulte en un coup d'œil le périmètre du document (12 chapitres, format A4 vectoriel, sans données sensibles).
3. **Téléchargement direct** : un clic sur **Télécharger le PDF** génère le fichier à la volée côté serveur et déclenche immédiatement l'enregistrement du PDF.
4. **Envoi par Gmail** :
   - Si aucun compte Google n'est connecté, le bouton officiel **Sign in with Google** s'affiche.
   - Une fois connecté, le formulaire pré-rempli affiche le destinataire (`hermannsidi0@gmail.com`), l'objet professionnel et un message d'accompagnement personnalisable.
   - Un clic sur **Envoyer le PDF par Gmail** ouvre une **fenêtre de confirmation explicite** récapitulant le destinataire exact, l'objet et le nom du fichier PDF joint.
   - Après confirmation, le PDF est récupéré, encodé en pièce jointe MIME et envoyé via l'API Gmail, avec un retour clair confirmant l'envoi réussi.

### Identité Visuelle (Interface & Document PDF)

- **Interface Console (cohérente avec le design existant)** :
  - *Direction esthétique* : Éditorial monochrome sobre et précis, aligné avec l'interface SaaS existante.
  - *Palette* : Fond blanc pur (`#FFFFFF`), surfaces neutres légères (`#F8FAFC`), encre noire (`#0A0A0A`), bordures fines 1px (`#E2E8F0`), accents sémantiques réservés aux états (vert `#16A34A` envoyé, ambre `#D97706` confirmation, rouge `#DC2626` erreur).
  - *Typographie* : `Outfit` pour les titres, `Manrope` pour le texte courant, `IBM Plex Mono` avec chiffres tabulaires pour les compteurs et métadonnées (aucun badge pilule décoratif).
  - *Retours interactifs* : États de chargement explicites lors de la génération PDF et de l'envoi Gmail, fenêtre modale de confirmation obligatoire avant tout envoi, messages d'erreur exploitables et possibilité de renvoyer ou télécharger sans recharger la page.
- **Mise en page du PDF A4** :
  - Page de garde professionnelle sombre/ivoire à fort contraste avec titre, sous-titre, date de génération et mention de confidentialité.
  - Hiérarchie typographique stricte (titres de chapitres numérotés, sous-sections, tableaux comparatifs à lignes alternées, encadrés de synthèse, schémas d'architecture vectoriels propres et en-têtes/pieds de page courants).

---

## 3. Décisions Produit & Compromis

- **Décision 1 — Génération PDF vectorielle côté serveur**
  - *Approche retenue* : Génération native d'un PDF vectoriel structuré côté serveur, téléchargeable directement et réutilisable pour la pièce jointe Gmail.
  - *Pourquoi* : Garantit une pagination maîtrisée, aucun texte coupé en milieu de ligne, des tableaux alignés, une taille de fichier légère compatible Gmail et un rendu identique sur mobile comme sur ordinateur.
  - *Alternatives écartées* : Impression navigateur (`window.print`), dont les sauts de page et marges varient fortement selon les appareils et ne permettent pas l'attachement direct dans un e-mail.

- **Décision 2 — Envoi réel via l'API Google Gmail côté client**
  - *Approche retenue* : Connexion Google sécurisée via Firebase Auth côté client avec l'autorisation minimale d'envoi d'e-mails (`gmail.send`), suivie de l'envoi MIME avec pièce jointe PDF après confirmation explicite.
  - *Pourquoi* : L'e-mail part réellement depuis le compte Gmail de l'utilisateur vers `hermannsidi0@gmail.com` sans nécessiter de mot de passe SMTP ni de fournisseur tiers payant, tout en respectant strictement le principe du moindre privilège.
  - *Alternatives écartées* : Serveur SMTP personnalisé (nécessiterait de stocker des identifiants sensibles et risquerait un classement en spam).

- **Décision 3 — Documentation exhaustive mais assainie**
  - *Approche retenue* : Couvrir l'ensemble des flux métier, règles techniques, routes, bots et leçons de production avec des exemples structurés, sans jamais injecter de secrets d'exécution ni de données clients.
  - *Pourquoi* : Le PDF peut être partagé en toute sécurité par e-mail (notamment vers `hermannsidi0@gmail.com` ou un futur prestataire technique) sans risque de fuite d'identifiants.

---

## 4. Architecture Technique & Stratégie de Données *(Référence Technique)*

### Schéma d'Architecture & Flux de Données

```text
┌─────────────────────────────────────────────────────────────────────────┐
│                    Console Super-Admin (Navigateur)                     │
│                                                                         │
│  ┌──────────────────────────────┐   ┌────────────────────────────────┐  │
│  │  Carte Bilan PDF & Envoi     │   │  Authentification Google       │  │
│  │  • Aperçu 12 chapitres       │   │  (Sign in with Google)         │  │
│  │  • Bouton Télécharger PDF    │   │  • Jeton OAuth en mémoire RAM  │  │
│  │  • Formulaire Gmail          │──▶│  • Portée minimale gmail.send  │  │
│  │    (hermannsidi0@gmail.com)  │   └───────────────┬────────────────┘  │
│  │  • Modale Confirmation Envoi │                   │                   │
│  └──────────────┬───────────────┘                   │                   │
└─────────────────┼───────────────────────────────────┼───────────────────┘
                  │                                   │
     1. Requête GET authentifiée          2. Construction MIME + PDF (base64url)
        (Session Super-Admin)                & POST Bearer Token
                  ▼                                   ▼
┌─────────────────────────────────┐   ┌───────────────────────────────────┐
│   Serveur Applicatif (Express)  │   │      Google Gmail API (v1)        │
│                                 │   │                                   │
│  • Vérification Super-Admin     │   │  • Envoi réel avec pièce jointe   │
│  • Générateur PDF A4 Vectoriel  │   │    bilan-projet-complet.pdf       │
│    (12 chapitres + tableaux +   │   │  • Boîte de réception cible :     │
│     feuille de route V2)        │   │    hermannsidi0@gmail.com         │
│  • Flux binaire application/pdf │   └───────────────────────────────────┘
└─────────────────────────────────┘
```

### Modèle de Données & États Interactifs

- **État du document PDF** : Généré dynamiquement à la demande en mémoire serveur à partir d'un contenu structuré en 12 chapitres, puis retourné avec en-têtes `Content-Type: application/pdf` et nom de fichier horodaté.
- **État d'authentification Google** : Utilisateur Google connecté et jeton d'accès conservés **uniquement en mémoire vive JavaScript** (effacés automatiquement à la déconnexion ou fermeture de l'onglet, jamais écrits dans `localStorage` ou `sessionStorage`).
- **Mapping des interactions UI** :
  - *Télécharger le PDF* → vérifie la session Super-Admin, télécharge le binaire PDF, gère les états `idle / generating / error`.
  - *Se connecter avec Google* → déclenche la fenêtre d'authentification Google, met à jour l'identité connectée et déverrouille le bouton d'envoi.
  - *Envoyer par Gmail* → valide le format d'adresse e-mail et l'objet, ouvre la **modale de confirmation obligatoire**, puis récupère le PDF, assemble le message RFC 2822 `multipart/mixed`, l'envoie à l'API Gmail et affiche l'état de confirmation avec l'horodatage.

### Garanties de Sécurité Intégrées

- **Accès strictement réservé au Super-Admin** : La route serveur de génération du PDF vérifie la session Super-Admin authentifiée avant toute génération.
- **Moindre privilège et validation avant envoi** : Seule l'autorisation d'envoi Gmail (`gmail.send`) est demandée, aucun jeton n'est stocké de façon persistante côté navigateur, et une boîte de confirmation explicite bloque tout envoi involontaire.
- **Assainissement des en-têtes e-mail et zéro secret** : L'adresse destinataire et l'objet sont validés et nettoyés contre toute injection de saut de ligne MIME, et le document PDF ne contient aucune clé API, mot de passe ou donnée client réelle.
