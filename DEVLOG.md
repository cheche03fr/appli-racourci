# 📓 Devlog — Appli Racourci

Journal de développement d'**Appli Racourci**, l'application Windows qui transforme un clavier dédié en Stream Deck.

---

## Sommaire
1. [Les fondations](#1-les-fondations--v010)
2. [Le clavier devient un Stream Deck](#2-le-clavier-devient-un-stream-deck--v020)
3. [Raccourcis : enregistrement et clavier AZERTY](#3-raccourcis--enregistrement-et-clavier-azerty--v021)
4. [Leçons techniques](#4-leçons-techniques)
5. [Et après ?](#5-et-après-)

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
- Vérifié : l'appli et sa version installée démarrent sans erreur et détectent l'absence du pilote, et l'installeur est signé `cheche03fr`.
- **Vérifié en conditions réelles** (après installation du pilote et redémarrage) : un clavier Corsair est choisi comme Stream Deck parmi 5 périphériques de type clavier. Sa touche Q baisse le volume de Windows, **aucun « q » n'arrive dans le Bloc-notes**, et le clavier principal écrit normalement.

## 3. Raccourcis : enregistrement et clavier AZERTY — v0.2.1
*30 novembre 2026*

Premier retour du terrain : impossible de configurer un raccourci.

- **Bouton « Enregistrer la combinaison »** : on appuie sur la combinaison voulue avec le clavier principal (par exemple Ctrl + Maj + M), et elle s'écrit toute seule dans le champ. Échap annule. Le champ reste modifiable à la main, ce qui est nécessaire pour les raccourcis avec la touche Windows, que Windows intercepte avant l'appli.
- **Bug corrigé, clavier AZERTY** : les lettres étaient envoyées à leur position sur un clavier américain, donc `Ctrl+A` arrivait comme `Ctrl+Q` et `Ctrl+Z` comme `Ctrl+W`. Les lettres et les chiffres suivent maintenant la disposition réelle du clavier : l'appli demande à Windows (`MapVirtualKeyW`) quelle touche porte quelle lettre.
- Pour la même raison, les touches du clavier Stream Deck portent maintenant le nom imprimé dessus : la touche appelée « Q » sur un AZERTY s'appelle désormais « A ».
- 4 tests de plus (20 au total), dont un qui interroge la vraie disposition du PC.

**v0.2.2** — Deuxième retour : `Alt+Tab` s'exécutait au lieu d'être enregistré, parce que Windows traite ce raccourci avant toute application. L'enregistrement passe donc maintenant par le **pilote Interception**. Pendant quelques secondes, tous les claviers sont capturés : la combinaison est lue et avalée **avant Windows**. `Alt+Tab`, `Win+D` ou `Ctrl+Échap` sont donc enregistrés sans être exécutés. Le mécanisme est le même que pour choisir le clavier Stream Deck : une « session exclusive » courte, qui s'arrête dès que la combinaison est lue, sur Échap ou au bout de 20 secondes. Une touche déjà enfoncée au début de la session est relâchée normalement, pour qu'elle ne reste pas « coincée » dans Windows. 4 tests de plus (24 au total).

**v0.2.3** — Troisième retour : `Alt+Tab` était bien enregistré, mais la touche du Corsair ne faisait plus rien. Le diagnostic s'est fait par élimination. L'envoi direct d'`Alt+Tab` par le pilote marchait, et l'action déclenchée de l'intérieur de l'appli (via le débogueur Chromium) aussi. Seul l'appui physique échouait, et un simple redémarrage de l'appli le réparait. La cause : pour ignorer les répétitions d'une touche maintenue, l'appli retenait les touches « enfoncées » jusqu'à leur relâchement. Pendant une session exclusive, ce relâchement était avalé par la session, et la touche restait marquée enfoncée pour toujours. Correctifs : la liste est vidée à la fin de chaque session, et une touche silencieuse depuis plus de 1,1 s compte comme un nouvel appui (les répétitions de Windows arrivent toujours avant). Une touche ne peut donc plus rester bloquée. 3 tests de plus (27 au total).

**v0.2.4** — La connexion à OBS quitte l'écran principal pour une fenêtre **Paramètres**, ouverte par un bouton en haut à droite. La grille des touches prend toute la largeur. L'aide explique maintenant où trouver le mot de passe dans OBS (*Afficher les informations de connexion*).

**v0.2.5** — **Mode clair et mode sombre**, au choix dans *Paramètres → Apparence*. Le choix est enregistré dans la configuration et appliqué par Electron (`nativeTheme.themeSource`). La page suit donc `prefers-color-scheme`, et la barre de titre Windows change aussi. Le thème est appliqué avant l'ouverture de la fenêtre, donc il n'y a pas d'éclair de la mauvaise couleur au démarrage. Le thème clair est un fond « papier » chaud, avec des touches en relief clair, et garde l'ambre du logo. Les ambres utilisés comme texte sont assombris pour rester lisibles sur fond clair. Toutes les couleurs écrites en dur sont devenues des variables CSS.

**v0.3.0** — **Mises à jour automatiques**, sur le modèle de Twitch Mod Manager : même module `updater.js` (electron-updater), même comportement, aux couleurs d'Appli Racourci.
- Recherche au démarrage dans les Releases GitHub. Par défaut, une fenêtre « Installer maintenant / Plus tard » : rien ne s'installe sans accord.
- *Paramètres → Mises à jour* : versions bêta, mode automatique (bouton **Mettre à jour** dans l'en-tête, sinon installation au démarrage suivant derrière un écran « Mise à jour en cours »), bouton **Rechercher une mise à jour**, et version installée.
- Une mise à jour en attente est installée **avant** que l'appli capture le clavier, donc rien n'est à relâcher.
- Le workflow GitHub lance maintenant les tests, et un tag `v…` publie une Release (installeur, `latest.yml`, `.blockmap`). Un tag avec un tiret publie une pré-version.
- Les erreurs d'electron-updater contiennent des pages entières de détails HTTP. Elles sont traduites en une phrase : « Aucune version publiée… », « GitHub injoignable… ».
- Le dépôt est passé en **public**, comme Twitch Mod Manager, et la v0.3.0 est la première Release publiée : une appli installée ne peut pas lire les Releases d'un dépôt privé sans y embarquer une clé d'accès, qui serait extractible.
- 33 tests.

**v0.3.1** — Le choix du clavier rejoint les **Paramètres** (section « Clavier Stream Deck », en tête), avec l'installation du pilote, **Changer de clavier** et **Oublier**. L'écran principal ne garde que la grille des touches. Tant que le pilote ou le clavier manque, un bandeau ambré y propose **Ouvrir les paramètres**, ce qui préserve la mise en route au premier lancement. C'est aussi la première version publiée **après** la 0.3.0 : elle sert de vrai test des mises à jour automatiques. **Test réussi** : l'appli 0.3.0, en mode automatique, a trouvé et téléchargé la 0.3.1 dans les 5 secondes suivant son lancement, puis affiché le bouton « Mettre à jour (v0.3.1) ».

**v0.3.2** — **L'installeur installe le pilote Interception** s'il manque. Un script NSIS (`build/installer.nsh`, macro `customInstall` d'electron-builder) lit la clé de registre du service `keyboard`. S'il ne la trouve pas, il lance `install-interception.exe /install` avec les droits administrateur (Windows demande l'autorisation), et la page de fin propose de redémarrer. Il ne fait rien si le pilote est déjà là, ni pendant une installation silencieuse : les mises à jour automatiques relancent l'installeur avec `/S`, et ne doivent jamais afficher de demande de Windows. Si l'autorisation est refusée, l'appli s'installe quand même, et le bouton des Paramètres reste disponible. Non testé de bout en bout : le pilote est déjà installé sur le PC de développement, seule la compilation du script est vérifiée.

**Incident après la mise à jour 0.3.2** — « Raccourcis disparus, OBS déconnecté ». Ce n'était pas un bug de l'appli, mais un piège de l'environnement de développement. Les programmes lancés depuis l'appli Claude tournent dans son conteneur MSIX, où les écritures dans `%APPDATA%` vont dans une **copie virtuelle** (`…\Packages\Claude_…\LocalCache\Roaming\appli-racourci`). L'appli avait été ouverte depuis ce conteneur après les installations de test, et les touches et le mot de passe OBS configurés dans cette fenêtre y étaient restés. La mise à jour a relancé l'appli normalement, et elle a donc lu la vraie configuration, plus ancienne (2 touches, pas de mot de passe). Le problème a été reproduit (installation de la 0.3.1 publiée, puis mise à jour par le bouton), puis réparé en recopiant `config.json` **et** `Local State` (qui contient la clé du mot de passe chiffré) depuis un PowerShell ouvert hors de Claude. Leçon : ne jamais lancer l'appli de l'utilisateur depuis l'outil de développement.

**v0.3.3** — **Connexion automatique à OBS** : dès le lancement, puis toutes les 10 secondes tant qu'elle n'est pas établie (OBS fermé, ou ouvert après l'appli). Si OBS est fermé puis rouvert, l'appli se reconnecte toute seule. Les échecs restent silencieux, puisque OBS peut tout simplement être fermé. La pastille « OBS connecté » reflète donc l'état réel dès le démarrage. Testé : 3 tentatives en 21 s vers un OBS absent, sans erreur, et arrêt propre de la boucle.

**v0.3.4** — **Touches classées par action** : l'écran principal regroupe les touches en **OBS**, **Sons**, **Raccourcis clavier** et **Média et volume**. Chaque groupe a un titre avec un repère de sa couleur et le nombre de touches, et les groupes vides sont masqués. Sans nom personnalisé, une carte n'affiche plus deux fois la même description (« Ctrl+Z / Ctrl+Z »).

**v0.3.5** — **Une page par type de touche** : les groupes deviennent des onglets (**OBS**, **Sons**, **Raccourcis clavier**, **Média et volume**), chacun avec la couleur de ses cartes et son nombre de touches. **Ajouter une touche** préremplit le type de la page ouverte, et après un enregistrement l'appli affiche la page du type enregistré. La dernière page ouverte est retenue. Une touche pressée sur le clavier Stream Deck illumine aussi l'onglet de son type, visible même depuis une autre page. Chaque page vide affiche un exemple de ce qu'on peut y mettre.

## 4. Leçons techniques

- **`contextBridge` crée une variable globale** : `exposeInMainWorld('api', …)` définit `api` dans la page. Écrire `const api = window.api` dans un script classique provoque une `SyntaxError` qui bloque tout le script, et la fenêtre restait vide sans message visible. L'erreur n'est apparue qu'avec `ELECTRON_ENABLE_LOGGING=1`.
- **Ne refiltrer qu'en cas de changement** : modifier le filtre d'Interception se fait en deux appels, et une touche pourrait passer entre les deux. L'appli ne le refait donc que si le clavier a vraiment changé de place.
- **npm 11 bloque les scripts d'installation** : le binaire d'Electron a dû être téléchargé avec `node node_modules/electron/install.js`. koffi n'en a pas besoin, puisque son binaire Windows arrive dans le paquet `@koromix/koffi-win32-x64`.

- **Un code de touche n'est pas une lettre** : Interception parle en positions physiques (codes de balayage). Une même position porte un A sur un AZERTY et un Q sur un QWERTY. Tout ce qui est montré à l'utilisateur ou envoyé comme lettre doit passer par la disposition du clavier.

## 5. Et après ?

- Vérifié sur le clavier réel : média (volume), raccourcis (`Alt+Tab`) et OBS (connexion avec mot de passe, changement de scène). Reste à confirmer : les sons, couper une source OBS, enregistrement et stream on/off.
- Ajouter les secrets de signature au dépôt pour que GitHub Actions signe les installeurs.
- Idées : plusieurs pages de touches, actions enchaînées (macros), lancer un programme ou un site, démarrage automatique avec Windows.
