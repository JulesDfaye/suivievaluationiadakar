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
- Journal d'activité : connexions, échecs, comptes, statuts, paramètres (jamais de mot de passe).
- Synchronisation : l'interface se met à jour toutes les 30 s si un autre utilisateur a modifié des données.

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
4. **Définir les deux secrets** (chaînes aléatoires, p. ex. `openssl rand -base64 48`)
   ```
   npx wrangler secret put SESSION_SECRET
   npx wrangler secret put SETUP_TOKEN
   ```
5. **Publier**
   ```
   npx wrangler deploy
   ```
   Wrangler affiche l'adresse du site (`https://synthese-ia-dakar.<votre-compte>.workers.dev`).
6. **Créer les comptes initiaux** (une seule fois)
   ```
   curl -X POST https://VOTRE-ADRESSE/api/setup -H "Content-Type: application/json" -H "X-Requested-With: synthese" -d '{"token":"VOTRE_SETUP_TOKEN"}'
   ```
   La réponse contient les mots de passe temporaires de `admin` et `ief1` à `ief4` : notez-les, ils ne sont plus affichés ensuite. Chacun doit en choisir un nouveau à sa première connexion. Une fois fait, supprimez le secret : `npx wrangler secret delete SETUP_TOKEN`.
7. **Domaine personnalisé** (facultatif) : tableau de bord Cloudflare → Workers & Pages → votre Worker → Settings → Domains & Routes.

Mise à jour du site : modifiez les fichiers, puis `npx wrangler deploy`. Les données ne sont pas touchées. Pour changer la base, ajoutez un fichier `migrations/0002_….sql` et relancez l'étape 3.

## Développement en local

```
cp .dev.vars.example .dev.vars
npx wrangler d1 migrations apply synthese-ia-dakar --local
npx wrangler dev
```
Créez les comptes avec la même commande `curl` sur `http://localhost:8787`.

## Test local sans Cloudflare

`npm test` lance 80 tests d'API contre le vrai Worker avec une base SQLite temporaire (Node 20 et Python 3 requis). Pour l'interface : `python3 tests/bridge.py &`, puis `node tests/dev_server.mjs`, puis `python3 tests/e2e.py` (Playwright).

## À savoir

- **Coût CPU du hachage.** PBKDF2 à 100 000 itérations (maximum accepté par Workers) est volontairement coûteux. Si Cloudflare signale un dépassement de temps CPU à la connexion sur l'offre gratuite, passez à l'offre payante des Workers ou réduisez `PBKDF2_ITER` dans `src/worker.js` (les comptes déjà créés gardent leur propre nombre d'itérations).
- **Visibilité des données.** Comme dans la version précédente, tout compte connecté peut consulter les résultats de tous les IEF (classement, comparaisons). Seule l'écriture est restreinte à son propre IEF. Pour cloisonner la lecture, filtrer `bootstrap()` dans `src/worker.js`.
- **Ajouter un IEF.** Modifier la liste `IEFS` dans `src/worker.js` et dans `public/app.js`.
- **Connexion IA.** L'adresse et le jeton du serveur d'IA (dossier `ia_backend`) sont enregistrés dans la base et visibles uniquement des administrateurs. Ajoutez l'adresse du site dans `ALLOWED_ORIGINS` de ce serveur.
- **Sauvegardes.** Planifiez des exports réguliers de la base D1 (commande d'export de Wrangler).
- **Anciennes données.** Les données saisies avec la version à fichier unique restent dans le navigateur concerné et ne sont pas migrées automatiquement.
