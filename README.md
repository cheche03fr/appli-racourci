# Appli Racourci

Application de bureau Windows, construite avec **Electron**. Les installeurs sont signés avec le certificat `cheche03fr`.

> Projet en démarrage : la fenêtre de base est en place, les fonctionnalités restent à définir (voir [DEVLOG.md](DEVLOG.md)).

## Prérequis

- Windows 10 ou 11
- [Node.js](https://nodejs.org/) 22 ou plus récent

## Démarrer en développement

```powershell
npm install
npm start
```

## Construire l'installeur

| Commande | Signature | Usage |
|---|---|---|
| `npm run dist:local` | Certificat `cheche03fr` du magasin Windows de ce PC (aucun mot de passe demandé) | Compilation sur ce PC |
| `npm run dist` | Secrets `CSC_LINK` et `CSC_KEY_PASSWORD` | GitHub Actions |

L'installeur est créé dans `dist/Appli-Racourci-Setup-<version>.exe`.

Vérifier la signature :

```powershell
Get-AuthenticodeSignature "dist\Appli-Racourci-Setup-0.1.0.exe"
```

## Compilation automatique (GitHub Actions)

Le workflow [`.github/workflows/build.yml`](.github/workflows/build.yml) compile et signe l'installeur à chaque push sur `main`. Il est téléchargeable dans l'onglet **Actions** du dépôt (artefact `appli-racourci-setup`).

Un tag `v1.2.3` fixe la version de l'installeur :

```powershell
git tag v0.2.0
git push origin v0.2.0
```

Avant la première compilation, ajouter les secrets de signature au dépôt (une seule fois) :

```powershell
C:\Users\cheche\Antigravity\certificat\ajouter-au-projet.ps1 cheche03fr/appli-racourci
```

## Structure

- `src/main.js` : processus principal Electron (création de la fenêtre).
- `src/index.html` : interface de la fenêtre.
- `.github/workflows/build.yml` : compilation et signature Windows.

## Certificat

Le certificat `cheche03fr` est **auto-signé**. Sur un PC où il n'est pas installé, Windows SmartScreen affiche « éditeur inconnu ». Sur un PC où `installer-certificat.ps1` a été lancé, l'éditeur affiché est `cheche03fr`.

## Licence

Copyright (c) 2026 cheche03fr. Tous droits réservés.
