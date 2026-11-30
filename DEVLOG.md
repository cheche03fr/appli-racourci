# 📓 Devlog — Appli Racourci

Journal de développement d'**Appli Racourci**, l'application Windows qui transforme un clavier dédié en Stream Deck.

---

## Sommaire
1. [Les fondations](#1-les-fondations--v010)
2. [Le clavier devient un Stream Deck](#2-le-clavier-devient-un-stream-deck--v020)
3. [Leçons techniques](#3-leçons-techniques)
4. [Et après ?](#4-et-après-)

---

## 1. Les fondations — v0.1.0
*30 novembre 2026*

Le projet est reparti de zéro : la première idée, un plugin pour Touch Portal, a été abandonnée au profit d'un **logiciel autonome**. Le dépôt GitHub a été renommé `appli-racourci` et son historique effacé.

- **Electron 45** : une fenêtre « Appli Racourci » sans menu.
- **Sécurité dès le départ** : isolation du contexte et bac à sable activés, navigation et ouverture de nouvelles fenêtres bloquées, Content Security Policy stricte.
- **Installeur NSIS** (electron-builder) : choix du dossier d'installation, désinstalleur.
- **Signature avec le certificat `cheche03fr`**, horodatée :
  - en local avec `npm run dist:local`, qui utilise le certificat du magasin Windows ;
  - dans **GitHub Actions** avec `npm run dist` et les secrets `CSC_LINK` et `CSC_KEY_PASSWORD`.
- Vérifié : la fenêtre s'ouvre sans erreur ; l'installeur et l'exécutable ont une signature **valide** `CN=cheche03fr`.

## 2. Le clavier devient un Stream Deck — v0.2.0
*30 novembre 2026*

L'objectif : un clavier en plus (un pavé numérique USB, par exemple) dont les touches déclenchent des actions **sans jamais atteindre les autres programmes**, pendant que le clavier principal fonctionne normalement.

- **Pilote [Interception](https://github.com/oblitum/Interception) v1.0.1** : Windows ne sait pas, à lui seul, à la fois reconnaître *quel* clavier a envoyé une touche et *bloquer* cette touche. Interception s'insère sous Windows et fait les deux. Il est embarqué dans l'installeur, et l'appli lance son installation à la demande (droits administrateur, puis redémarrage).
- **[koffi](https://koffi.dev/)** appelle la bibliothèque d'Interception directement depuis JavaScript : il n'y a aucun programme natif à compiler.
- **Seul le clavier Stream Deck est filtré.** Le clavier principal n'est jamais intercepté, donc il continue de fonctionner même si l'appli plante. Le clavier choisi est retrouvé par son identifiant matériel quand on le rebranche, même sur un autre port, et une touche maintenue enfoncée ne déclenche son action qu'une fois.
- **Actions** :
  - **OBS** (obs-websocket v5) : changer de scène, couper ou rétablir une source audio, enregistrement on/off, stream on/off. Les noms des scènes et des sources se chargent depuis OBS.
  - **Sons** : mp3, wav, ogg, m4a, flac, avec un volume par touche. Ils sont joués même quand la fenêtre est cachée.
  - **Raccourcis clavier** (`Ctrl+Shift+M`, `Alt+F4`, `F13`…) et **média/volume**. Ils sont envoyés à travers le pilote, donc fonctionnent aussi dans les jeux.
- **Interface « console de régie »** : un assistant en deux étapes (pilote, puis choix du clavier), une grille des touches colorée par type d'action, une touche qui s'illumine quand on appuie dessus, et un éditeur avec un bouton **Tester**.
- **Zone de notification** : fermer la fenêtre garde le Stream Deck actif, et l'appli ne peut pas être lancée deux fois.
- **Sécurité** : toute donnée venant de la fenêtre ou du fichier de configuration est validée (types d'action autorisés, fichiers son par extension, adresse OBS en `ws://` ou `wss://`). Le mot de passe OBS est chiffré avec le compte Windows (DPAPI). Un fichier de configuration corrompu est mis de côté, jamais écrasé.
- **Nouvelle icône** : quatre touches, dont une ambrée.
- **16 tests** : codes des touches, conversion des raccourcis, retrouver le clavier après un débranchement, validation de la configuration, répartition des actions.
- Vérifié : l'appli et sa version installée démarrent sans erreur et détectent l'absence du pilote, et l'installeur est signé `cheche03fr`. **Pas encore vérifié** : la capture réelle des touches, parce que le pilote n'est pas installé sur le PC de développement.

## 3. Leçons techniques

- **`contextBridge` crée une variable globale** : `exposeInMainWorld('api', …)` définit `api` dans la page. Écrire `const api = window.api` dans un script classique provoque une `SyntaxError` qui bloque tout le script, et la fenêtre restait vide sans message visible. L'erreur n'est apparue qu'avec `ELECTRON_ENABLE_LOGGING=1`.
- **Ne refiltrer qu'en cas de changement** : modifier le filtre d'Interception se fait en deux appels, et une touche pourrait passer entre les deux. L'appli ne le refait donc que si le clavier a vraiment changé de place.
- **npm 11 bloque les scripts d'installation** : le binaire d'Electron a dû être téléchargé avec `node node_modules/electron/install.js`. koffi n'en a pas besoin, puisque son binaire Windows arrive dans le paquet `@koromix/koffi-win32-x64`.

## 4. Et après ?

- Tester la capture réelle après installation du pilote, et ajuster si besoin.
- Ajouter les secrets de signature au dépôt pour que GitHub Actions signe les installeurs.
- Idées : plusieurs pages de touches, actions enchaînées (macros), lancer un programme ou un site, démarrage automatique avec Windows.
