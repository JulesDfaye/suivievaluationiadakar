# Synthèse des évaluations des IEF – Inspection d'Académie de Dakar

Site web complet hébergé sur **Cloudflare** :

- **Front-end** : pages statiques dans `public/` (HTML, CSS, JavaScript), servies par Cloudflare.
- **Back-end** : API dans `src/worker.js` (Cloudflare Worker, sans dépendance).
- **Base de données** : Cloudflare D1 (SQLite), schéma dans `migrations/`.

Tout le monde travaille sur les mêmes données : ce que saisit un IEF est visible par l'administrateur depuis n'importe quel poste.

## Ce que fait le serveur

- Comptes et mots de passe : hachage PBKDF2-SHA256 avec sel, verrouillage après N échecs, politique de mot de passe, changement obligatoire à la première connexion.
- Sessions : cookie `HttpOnly`, `Secure`, `SameSite=Strict`, signé (HMAC), durée 8 h, révoqué dès que le mot de passe change ou que le compte est désactivé.
- Protection CSRF : en-tête `X-Requested-With` obligatoire et contrôle de l'en-tête `Origin`.
- Saisie : un IEF n'écrit que pour son propre IEF, uniquement tant que le trimestre est en brouillon. Les valeurs sont contrôlées (champs connus, entiers de 0 à 1 000 000).
- Soumission : le serveur refuse si évalués > inscrits, moyenne > évalués ou élèves sans classe.
- Validation / renvoi en brouillon : réservés à l'administrateur.
- Correction par l'IEF : le bouton « Modifier la saisie » rouvre une saisie soumise ou validée (elle repasse en brouillon et doit être soumise puis validée de nouveau). Pour une saisie validée, un motif de 5 caractères minimum est exigé ; il est inscrit au journal.
- Journal d'activité : connexions, échecs, comptes, statuts, paramètres (jamais de mot de passe).
- Synchronisation : l'interface interroge le serveur toutes les 5 s (30 s si l'onglet est masqué ou inactif depuis 3 min), à chaque changement d'écran et au clic sur « ↻ Actualiser ». Un indicateur « ● Synchronisé hh:mm:ss » est affiché dans la barre de contexte. Chaque interrogation est une requête Worker : avec beaucoup d'utilisateurs simultanés, surveillez le quota de requêtes de votre offre Cloudflare.

## Déploiement sur Cloudflare

Prérequis : un compte Cloudflare (gratuit) et Node.js 20 ou plus récent.

1. **Installer les outils**
   ```
   npm install
   npx wrangler login
   ```
2. **Créer la base D1**
   ```
   npx wrangler d1 create synthese-ia-dakar
   ```
   Copiez le `database_id` affiché dans `wrangler.jsonc` (remplace `REMPLACER-PAR-L-ID-RENVOYE-PAR-d1-create`).
3. **Créer les tables**
   ```
   npx wrangler d1 migrations apply synthese-ia-dakar --remote
   ```
4. **Définir les secrets** (le mot de passe administrateur n'est jamais écrit dans le code)
   ```
   npx wrangler secret put SESSION_SECRET   # chaîne aléatoire, p. ex. openssl rand -base64 48
   npx wrangler secret put ADMIN_PASSWORD   # mot de passe du compte administrateur
   ```
   L'e-mail de l'administrateur est déjà renseigné dans `wrangler.jsonc` (`ADMIN_EMAIL` : sdftechnologie@gmail.com).
5. **Publier**
   ```
   npx wrangler deploy
   ```
   Wrangler affiche l'adresse du site (`https://synthese-ia-dakar.<votre-compte>.workers.dev`).
6. **Se connecter** : le compte administrateur est créé automatiquement par le serveur à la première visite, avec l'e-mail et le mot de passe définis ci-dessus (uniquement si aucun compte n'existe encore). Créez ensuite les comptes des IEF dans « Gestion des comptes ».
7. **Domaine personnalisé** (facultatif) : tableau de bord Cloudflare → Workers & Pages → votre Worker → Settings → Domains & Routes.

Mise à jour du site : modifiez les fichiers, puis `npx wrangler deploy`. Les données ne sont pas touchées. Pour changer la base, ajoutez un fichier `migrations/0002_….sql` et relancez l'étape 3.

## Développement en local

```
cp .dev.vars.example .dev.vars
npx wrangler d1 migrations apply synthese-ia-dakar --local
npx wrangler dev
```
Le compte administrateur est créé automatiquement à partir de `ADMIN_EMAIL` (dans `wrangler.jsonc`) et de `ADMIN_PASSWORD` (dans `.dev.vars`).

## Test local sans Cloudflare

`npm test` lance 80 tests (plus `node tests/seed.test.mjs` pour la création automatique de l'administrateur et `node tests/ai.test.mjs` pour la synthèse par IA, avec un simulateur d'IA). Chaque fichier de test demande une base vierge : relancez `python3 tests/bridge.py` entre deux d'API contre le vrai Worker avec une base SQLite temporaire (Node 20 et Python 3 requis). Pour l'interface : `python3 tests/bridge.py &`, puis `node tests/dev_server.mjs`, puis `python3 tests/e2e.py` (Playwright).

## À savoir

- **Coût CPU du hachage.** PBKDF2 à 100 000 itérations (maximum accepté par Workers) est volontairement coûteux. Si Cloudflare signale un dépassement de temps CPU à la connexion sur l'offre gratuite, passez à l'offre payante des Workers ou réduisez `PBKDF2_ITER` dans `src/worker.js` (les comptes déjà créés gardent leur propre nombre d'itérations).
- **Visibilité des données.** Comme dans la version précédente, tout compte connecté peut consulter les résultats de tous les IEF (classement, comparaisons). Seule l'écriture est restreinte à son propre IEF. Pour cloisonner la lecture, filtrer `bootstrap()` dans `src/worker.js`.
- **Ajouter un IEF.** Modifier la liste `IEFS` dans `src/worker.js` et dans `public/app.js`.
- **Synthèse par IA.** Elle est intégrée au Worker : route `POST /api/ai/synthese`, réservée aux administrateurs, via Cloudflare Workers AI (binding `AI` déjà déclaré dans `wrangler.jsonc`). Aucune adresse ni clé à saisir. Activez-la dans Administration → Connexion IA. Modèle par défaut : `@cf/meta/llama-3.1-8b-instruct`, modifiable avec la variable `AI_MODEL`. Seuls des chiffres agrégés sont envoyés. Limite : 10 générations par heure et par administrateur. Le serveur signale tout pourcentage du texte absent des données.
- **Sauvegardes.** Planifiez des exports réguliers de la base D1 (commande d'export de Wrangler).
- **Anciennes données.** Les données saisies avec la version à fichier unique restent dans le navigateur concerné et ne sont pas migrées automatiquement.

## Dépannage : « les données de l'IEF n'apparaissent pas chez l'administrateur »

1. **Un seul compte par navigateur.** La session est un cookie partagé par tous les onglets d'un même navigateur. Si vous ouvrez l'IEF dans un onglet puis l'administrateur dans un autre, l'onglet IEF travaille en réalité avec la session administrateur et le serveur refuse l'enregistrement. Testez avec une fenêtre de navigation privée ou un second navigateur. La page détecte désormais ce cas et se recharge sur le bon compte.
2. **Message sous le tableau de saisie.** « ✓ Enregistré sur le serveur » signifie que la saisie est en base. « ⚠ Non enregistré » indique la cause.
3. **Même année et même trimestre.** Chaque utilisateur choisit sa période : l'administrateur doit sélectionner la même (barre « Année » et boutons de trimestre).
4. **Contrôle direct dans la base :**
   ```
   npx wrangler d1 execute synthese-ia-dakar --remote --command "SELECT ief, period, disc, updated_at, updated_by FROM data"
   ```
   Des lignes présentes : les données sont enregistrées, il s'agit d'un problème d'affichage (période ou filtre). Aucune ligne : la saisie n'a pas atteint le serveur.
