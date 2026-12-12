# Tests

Tests d'API exécutés contre le vrai Worker avec une base SQLite temporaire (pont Python) à la place de D1.

```
npm test
```

Nécessite Node 20+ et Python 3. Le fichier `e2e.py` (Playwright) teste l'interface complète : lancez `node dev_server.mjs` (voir README principal, section « Test local sans Cloudflare »).
