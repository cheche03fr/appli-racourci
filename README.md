# Appli Racourci

Transforme un **clavier dédié** (par exemple un pavé numérique USB) en **Stream Deck** pour Windows. Ses touches changent de scène dans OBS, jouent des sons, envoient des raccourcis clavier ou contrôlent la musique et le volume. **Aucun autre programme ne reçoit ces touches**, et ton clavier principal continue de fonctionner normalement.

Application Electron. Les installeurs sont signés avec le certificat `cheche03fr`. Historique du projet : [DEVLOG.md](DEVLOG.md).

## Ce que peuvent faire les touches

| Action | Exemples |
|---|---|
| **OBS** | Changer de scène, couper ou rétablir une source audio, démarrer ou arrêter l'enregistrement ou le stream |
| **Jouer un son** | mp3, wav, ogg, m4a ou flac, avec un réglage du volume |
| **Raccourci clavier** | `Ctrl+Shift+M` (couper le micro dans Discord), `Alt+F4`, `F13`, `Win+D` |
| **Média et volume** | Volume +/−, couper le son, lecture/pause, piste suivante/précédente |

## Mise en route

Le pilote et le clavier se règlent dans **Paramètres → Clavier Stream Deck** (bouton en haut à droite). Tant qu'il manque l'un des deux, un bandeau sur l'écran principal y mène directement.

1. **Installer le pilote** : l'installeur d'Appli Racourci l'installe lui-même s'il manque (Windows demande l'autorisation, puis la dernière page propose de redémarrer). Si tu refuses, clique plus tard sur **Installer le pilote**. Windows demande l'autorisation, puis **redémarre le PC**. Le pilote gratuit [Interception](https://github.com/oblitum/Interception) est ce qui permet de bloquer les touches du clavier Stream Deck avant qu'elles n'atteignent les autres programmes.
2. **Choisir ton clavier Stream Deck** : branche-le, clique sur **Choisir mon clavier**, puis appuie sur une de ses touches. ⚠️ Pas sur ton clavier principal, sinon c'est lui qui serait réservé. Si ça arrive, clique sur **Oublier** à la souris. **Changer de clavier** et **Oublier** sont aussi dans cette section.
3. **Configurer les touches** : clique sur **Ajouter une touche**, appuie sur la touche voulue du clavier Stream Deck, choisis l'action, clique sur **Tester**, puis **Enregistrer**.
4. **OBS** (facultatif) : dans OBS, ouvre *Outils → Paramètres du serveur WebSocket* et coche *Activer le serveur WebSocket*. Clique sur *Afficher les informations de connexion* et recopie le mot de passe dans **Paramètres → Connexion à OBS** (bouton en haut à droite de l'appli). L'adresse par défaut, `ws://127.0.0.1:4455`, convient quand OBS est sur le même PC.

Fermer la fenêtre garde le Stream Deck actif dans la zone de notification, en bas à droite de la barre des tâches. Pour arrêter l'appli, fais un clic droit sur son icône puis choisis **Quitter**. Tant que l'appli est arrêtée, le clavier Stream Deck redevient un clavier normal.

## Mises à jour

L'appli cherche une nouvelle version au démarrage, dans les [Releases GitHub](https://github.com/cheche03fr/appli-racourci/releases). Les réglages sont dans **Paramètres → Mises à jour** :

- **Par défaut**, la nouvelle version se télécharge en arrière-plan, puis une fenêtre demande « Installer maintenant / Plus tard ». Rien ne s'installe sans ton accord.
- **Mises à jour automatiques** : la nouvelle version se télécharge seule, et un bouton **Mettre à jour** apparaît en haut. Si tu ne l'utilises pas, elle s'installe au prochain démarrage, derrière un écran « Mise à jour en cours ».
- **Recevoir les versions bêta** : propose aussi les pré-versions (tags `v1.2.3-beta.1`).
- Le bouton **Rechercher une mise à jour** lance une recherche tout de suite.

## Bon à savoir

- Le clavier est reconnu par son identifiant matériel. Le débrancher puis le rebrancher, même sur un autre port USB, ne pose pas de problème : il est retrouvé en quelques secondes.
- Deux claviers **identiques** (même modèle) ont le même identifiant. L'appli s'appuie alors sur leur ordre de branchement, ce qui est moins fiable.
- La configuration est enregistrée dans `%APPDATA%\appli-racourci\config.json`. Le mot de passe OBS y est chiffré avec ton compte Windows.

## Développement

Prérequis : Windows 10 ou 11, et [Node.js](https://nodejs.org/) 22 ou plus récent.

```powershell
npm install
npm start
npm test
```

Le pilote Interception doit être installé sur le PC de développement pour tester la capture des touches.

## Construire l'installeur

| Commande | Signature | Usage |
|---|---|---|
| `npm run dist:local` | Certificat `cheche03fr` du magasin Windows de ce PC (aucun mot de passe demandé) | Compilation sur ce PC |
| `npm run dist` | Secrets `CSC_LINK` et `CSC_KEY_PASSWORD` | GitHub Actions |

L'installeur est créé dans `dist/Appli-Racourci-Setup-<version>.exe`. Il contient le pilote Interception, que l'appli installe à la demande.

```powershell
Get-AuthenticodeSignature "dist\Appli-Racourci-Setup-0.2.0.exe"
```

## Compilation automatique (GitHub Actions)

Le workflow [`.github/workflows/build.yml`](.github/workflows/build.yml) lance les tests, puis compile et signe l'installeur à chaque push sur `main`. Il est téléchargeable dans l'onglet **Actions** du dépôt (artefact `appli-racourci-setup`).

**Publier une version** : un tag `v…` fixe la version de l'installeur et crée une **Release GitHub** avec l'installeur, `latest.yml` et le `.blockmap`. C'est là que les applis installées vont chercher leurs mises à jour.

```powershell
git tag v0.3.1
git push origin v0.3.1
```

Un tag avec un tiret (`v0.4.0-beta.1`) crée une pré-version, proposée seulement si « Recevoir les versions bêta » est coché. Le dépôt doit être **public** : une appli installée ne peut pas lire les Releases d'un dépôt privé.

Avant la première compilation, ajouter les secrets de signature au dépôt (une seule fois) :

```powershell
C:\Users\cheche\Antigravity\certificat\ajouter-au-projet.ps1 cheche03fr/appli-racourci
```

## Structure

| Fichier | Rôle |
|---|---|
| `src/main.js` | Processus principal : fenêtre, icône de notification, liaison entre le clavier, la configuration et les actions |
| `src/keyboard/interception.js` | Capture du clavier Stream Deck avec le pilote Interception, via [koffi](https://koffi.dev/) |
| `src/keyboard/keymap.js` | Codes des touches, noms affichés, conversion d'un raccourci comme `Ctrl+Shift+M` en frappes |
| `src/config.js` | Lecture, validation et enregistrement de la configuration |
| `src/actions.js` | Exécution d'une action (raccourci, média, son, OBS) |
| `src/obs.js` | Connexion à OBS (obs-websocket v5) |
| `src/preload.js`, `src/renderer.js`, `src/index.html`, `src/style.css` | Interface |
| `vendor/interception/` | Bibliothèque et installeur du pilote Interception v1.0.1 (licence LGPL-3.0, usage non commercial) |
| `test/` | Tests (`npm test`) |

## Certificat

Le certificat `cheche03fr` est **auto-signé**. Sur un PC où il n'est pas installé, Windows SmartScreen affiche « éditeur inconnu ». Sur un PC où `installer-certificat.ps1` a été lancé, l'éditeur affiché est `cheche03fr`.

## Licence

Copyright (c) 2026 cheche03fr. Tous droits réservés.

Le pilote Interception (`vendor/interception/`) appartient à son auteur, Francisco Lopes. Il est distribué sous licence LGPL-3.0 pour un usage non commercial ; un usage commercial demande une licence commerciale.
