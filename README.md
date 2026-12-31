# KidzWeb

Navigateur web open source basé sur **Electron / Chromium**, conçu pour permettre aux enfants et ados (moins de 16 ans) de naviguer librement, **sans configuration** et **sans compte à créer**.

- Site officiel & téléchargement : https://matthiasmaj.github.io/KidzWeb/
- Releases & installateurs (Windows / macOS / Linux) : https://github.com/MatthiasMaj/KidzWeb/releases
- Guide Flathub / Flatpak : [docs/FLATHUB.md](docs/FLATHUB.md)

## Aperçu

![Démo de KidzWeb](docs/assets/screenshots/demo.gif)

| Accueil & Carnet | Vikidia |
| :---: | :---: |
| ![Accueil](docs/assets/screenshots/home-fr.png) | ![Vikidia](docs/assets/screenshots/vikidia.png) |

| Google SafeSearch | ChatGPT • Bouclier IA -16 ans |
| :---: | :---: |
| ![Google SafeSearch](docs/assets/screenshots/google-safe.png) | ![ChatGPT Bouclier IA](docs/assets/screenshots/chatgpt-shield.png) |

## Protections codées en dur

- **DNS filtrant famille (DoH)** : `https://family.cloudflare-dns.com/dns-query` forcé dès le démarrage.
- **SafeSearch obligatoire** : Google SafeSearch par défaut (`safe=active`), réécriture des recherches Bing / DuckDuckGo / Yahoo.
- **Zéro compte / zéro connexion** :
  - blocage des domaines SSO/OAuth et des routes `/login`, `/signup`, `/register`, etc. (`rules/blocked-auth.json`) ;
  - désactivation des champs `input[type="password"]` et blocage de soumission côté page (`src/preload-guest.js`) ;
  - popups OAuth interceptés ;
  - session **100 % éphémère en mémoire** (purgée à la fermeture).
- **Bouclier IA (-16 ans)** : module modulaire `AIBehaviorInjector` (`src/ai-behavior-injector/`) avec niveaux de fiabilité honnêtes (`best_effort_request` pour ChatGPT, Claude, Mistral, Perplexity ; `best_effort_dom` pour Gemini, Microsoft Copilot et Google Mode IA `udm=50`).
- **Mode vidéo protégé** (`rules/video-safe.json` + `src/video-safe.js`) :
  - **YouTube** : `YouTube-Restrict: Strict`, redirection des `/shorts/<id>` vers le lecteur classique, commentaires et chat masqués.
  - **Dailymotion** : cookie `ff=on` (*Family Filter*) forcé + commentaires masqués.
  - **Twitch** : chat en direct masqué + blocage de catégories sensibles connues.
- **Multi-onglets & interface verrouillée** : onglets (`Ctrl+T` / `Ctrl+W`), pas de menu, pas de `DevTools`, pas de gestionnaire de mots de passe, pas de téléchargements, permissions sensibles refusées.

## Lancer en développement

```bash
npm install
npm start
```

> Sous Ubuntu récent, si Electron signale un problème sur `chrome-sandbox` :
> ```bash
> sudo chown root:root node_modules/electron/dist/chrome-sandbox
> sudo chmod 4755 node_modules/electron/dist/chrome-sandbox
> ```

## Générer les installateurs

Les installateurs Windows (`.exe`), macOS (`.dmg`/`.zip`) et Linux (`.AppImage`/`.deb`) sont construits automatiquement par GitHub Actions (`.github/workflows/release.yml`) à chaque tag `v*` :

```bash
git tag v0.1.0
git push origin v0.1.0
```

En local :

```bash
npm run dist:linux
npm run dist:win
npm run dist:mac
```

## Structure

```text
KidzWeb/
├── assets/                     # Icône vectorielle SVG & PNG 512x512
├── docs/                       # Site GitHub Pages (détection OS + téléchargement)
├── rules/                      # Règles communautaires JSON (auth, IA, SafeSearch, vidéo)
├── .github/workflows/          # Build & Release multi-OS (Win / macOS / Linux)
└── src/
    ├── main.js                 # Processus principal Electron durci + onglets
    ├── rules-loader.js         # Chargement et évaluation des règles
    ├── video-safe.js           # Mode vidéo protégé (YouTube, Dailymotion, Twitch)
    ├── ai-behavior-injector/   # Module modulaire AIBehaviorInjector
    ├── preload-ui.js           # Pont minimaliste pour la barre d'adresse & onglets
    ├── preload-guest.js        # Garde-fou formulaires mot de passe côté page
    └── ui/                     # Interface navigateur, accueil coloré & page de blocage
```

## Licence

MIT — 100 % open source, sans serveur central ni collecte de données.
