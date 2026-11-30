# 📓 Devlog — Appli Racourci

Journal de développement d'**Appli Racourci**, application de bureau Windows.

---

## Sommaire
1. [Les fondations](#1-les-fondations--v010)
2. [Et après ?](#2-et-après-)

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

## 2. Et après ?

- Définir les fonctionnalités de la première version.
- Ajouter une icône d'application (l'icône Electron par défaut est utilisée pour l'instant).
- Ajouter les secrets de signature au dépôt pour que GitHub Actions signe les installeurs.
