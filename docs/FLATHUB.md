# Publier KidzWeb sur Flathub (Flatpak)

Publier **KidzWeb** sur **Flathub** permet aux utilisateurs Ubuntu, Fedora, Linux Mint, etc. de l'installer directement depuis leur logithèque **sans le bandeau jaune « Potentiellement non sécurisé »**, avec mises à jour automatiques et sandboxing Flatpak.

## Fichiers prêts dans ce dépôt

- `build/flatpak/org.kidzweb.browser.yml` — Manifeste Flatpak (base officielle `org.electronjs.Electron2.BaseApp//24.08`).
- `build/flatpak/kidzweb.sh` — Lanceur `zypak-wrapper`.
- `build/flatpak/org.kidzweb.browser.desktop` — Entrée bureau.
- `build/linux/org.kidzweb.browser.metainfo.xml` — Métadonnées **AppStream** (nom, licence MIT, captures d'écran, releases).

## Étapes pour soumettre à Flathub

1. Calculer le SHA-256 de l'AppImage de la release (ex. `v0.2.0`) :
   ```bash
   sha256sum KidzWeb-0.2.0.AppImage
   ```
2. Remplacer `REPLACE_WITH_SHA256_OF_APPIMAGE` dans `build/flatpak/org.kidzweb.browser.yml`.
3. Tester le build et l'installation en local :
   ```bash
   flatpak-builder --force-clean --user --install build-dir build/flatpak/org.kidzweb.browser.yml
   flatpak run org.kidzweb.browser
   ```
4. Valider les métadonnées AppStream et le manifeste :
   ```bash
   flatpak run org.flathub.flatpak-external-data-checker build/flatpak/org.kidzweb.browser.yml
   appstreamcli validate --pedantic build/linux/org.kidzweb.browser.metainfo.xml
   ```
5. Forker https://github.com/flathub/flathub, créer une branche `org.kidzweb.browser` contenant le manifeste et les fichiers associés, puis ouvrir une Pull Request.
