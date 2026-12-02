---
title: "12. Publier et livrer"
---

Le Studio produit le site sous forme de fichiers, qui vont chez un hébergeur : à la main, ou, dans l’application de bureau, envoyés par le Studio lui-même en SFTP. C’est ce qui rend le site rapide, sûr et indépendant : rien ne tourne côté serveur, aucun lien ne subsiste avec le Studio.

## Avant d’exporter

- [ ] Chaque page publiée a un **titre**, une **meta description** et un seul **titre H1**.
- [ ] L’**URL canonique du site** est renseignée (inspecteur, section Site) : sans elle, pas de sitemap.
- [ ] Chaque page a été vérifiée en **Tablette** et en **Mobile**.
- [ ] Les **liens** mènent tous quelque part (pas de bouton « # »).
- [ ] Les **images** ont un texte alternatif ou sont marquées décoratives.
- [ ] Les pages de brouillon sont décochées dans **Publier**.
- [ ] Le projet est **enregistré**.

Les contrôles du Studio vérifient une bonne partie de cette liste, pas toute : le responsive et la qualité des textes restent votre regard.

## Télécharger le site

1. Menu **⋯** (Plus d’actions) > **Télécharger le site (ZIP)…**
2. Lisez les **Contrôles avant export**. Les **erreurs bloquantes** empêchent le téléchargement (une page d’accueil non publiée, un lien vers une page non publiée, un média introuvable) ; les **avertissements** le permettent. Cliquez sur une ligne pour aller à l’élément concerné, corrigez, puis rouvrez la fenêtre.
3. Cliquez sur **Préparer le ZIP**. Dans l’application de bureau, cela ne demande ni Node.js ni connexion Internet ; comptez de quelques secondes à quelques minutes. La progression s’affiche dans la fenêtre, et **Annuler** l’arrête.
4. Cliquez sur **Enregistrer le ZIP…** et choisissez où l’enregistrer, puis **Afficher dans le dossier** pour le retrouver. (Dans la version web du Studio : **Télécharger le ZIP**.)

Le ZIP est le site terminé : les pages HTML, le CSS, les images optimisées, le `sitemap.xml`, le `robots.txt`, la page `404.html` et les redirections. C’est lui que l’on dépose chez l’hébergeur.

### Pour un développeur : les sources Astro

Menu **⋯** > **Exporter pour un développeur (sources Astro)…** produit le code source du site (**Enregistrer les sources…** une fois exporté), lisible et documenté, pour un développeur qui reprend ou fait évoluer le site sans le Studio. Vous n’en avez pas besoin pour mettre le site en ligne.

![L’export pour un développeur : les sources Astro, avec leur lien de téléchargement](images/export-result.png)

Ignorez le chemin affiché à côté (il désigne le dossier sur le serveur du Studio). **Téléchargez tout de suite** : la fenêtre d’export ne garde pas la liste des exports précédents. Chaque export est un instantané daté : réexporter ne modifie pas un export précédent.

### Ouvrir les archives

- **Le site statique (.zip)** a son `index.html` à la racine : double-cliquez dessus sur macOS, clic droit > **Extraire tout** sur Windows.
- **Les sources Astro (.tar.gz)** : double-clic sur macOS ; sur Windows 11, clic droit > **Extraire tout** ; sur une version plus ancienne, avec [7-Zip](https://www.7-zip.org). L’archive contient un dossier au nom du projet et de la date de l’export.

## Mettre en ligne

Le site statique se dépose **à la racine** d’un domaine ou d’un sous-domaine (`www.client.fr`, `nouveau.client.fr`), pas dans un sous-dossier.

### Publier depuis le Studio (SFTP, application de bureau)

La plupart des hébergeurs donnent un accès **SFTP** (un identifiant, un mot de passe, une adresse de serveur) : le Studio peut alors envoyer le site lui-même.

1. Menu **⋯** > **Publier (SFTP)…**
2. La première fois, renseignez le serveur : un **nom** pour vous, le **serveur** (par exemple `ssh.cluster0.example.net`), le **port** (22 sauf indication de l’hébergeur), l’**utilisateur**, le **mot de passe** (ou un fichier de **clé privée** et sa phrase de passe) et le **dossier distant** (`www`, `public_html`…). Cliquez sur **Enregistrer le serveur**. Le mot de passe est gardé dans le trousseau de votre ordinateur, jamais dans le projet, son archive ou ses exports.
3. Cliquez sur **Tester la connexion**. À la première connexion, le Studio affiche l’**empreinte** du serveur : comparez-la avec celle que donne votre hébergeur (espace client ou support), puis cliquez sur **Accepter ce serveur**. Si l’empreinte change un jour, le Studio s’arrête et vous prévient : rien n’est envoyé tant que vous n’acceptez pas la nouvelle, ce qu’il ne faut faire que si votre hébergeur confirme le changement.
4. Cliquez sur **Préparer la publication** : le Studio prépare le site, le compare avec ce qui est en ligne et indique combien de fichiers il va envoyer.
5. Cliquez sur **Publier maintenant**. Seuls les fichiers nouveaux ou modifiés partent ; chaque fichier ne remplace celui en ligne qu’une fois arrivé en entier.

Les fichiers qui ne sont plus dans le site (une page supprimée) sont **gardés** en ligne, sauf si vous cochez la suppression proposée après la préparation. Le Studio ne supprime jamais que des fichiers qu’il a lui-même publiés : les autres fichiers de l’hébergement restent intacts.

### Chez un hébergeur classique (OVH, o2switch, Ionos…), à la main

1. Connectez-vous en **FTP** ou **SFTP** (FileZilla, Cyberduck, Transmit).
2. Ouvrez le dossier racine du site (`www`, `public_html` ou `htdocs` selon l’hébergeur).
3. **Supprimez** l’ancien contenu s’il y en a un, puis copiez **le contenu** du ZIP décompressé (les fichiers, pas un dossier qui les contiendrait). Affichez les fichiers cachés dans votre client : le fichier `.htaccess` commence par un point. Il déclare la page 404 et les redirections à Apache, le serveur de la plupart des hébergeurs mutualisés.

### Sur Netlify

Aucun réglage de compte n’est nécessaire : Netlify accepte le **ZIP** du site statique tel quel.

1. Connectez-vous à Netlify, puis ouvrez [Netlify Drop](https://app.netlify.com/drop) (ou **Add new project > Deploy manually**).
2. Glissez le fichier **.zip** dans la zone de dépôt. Le site est en ligne quelques secondes plus tard, à une adresse en `.netlify.app`, que vous pouvez renommer ou remplacer par votre domaine dans Netlify.
3. **Pour le mettre à jour** : réexportez, ouvrez le site dans Netlify, page **Deploys**, et glissez le nouveau ZIP dans la zone de dépôt en bas de la page.

La page 404 et les redirections (fichier `_redirects`) sont reconnues automatiquement.

### Sur Cloudflare Pages

Décompressez le ZIP, puis glissez le dossier dans l’interface de déploiement. La page 404 et les redirections sont reconnues automatiquement.

### Sur un serveur nginx

Copiez le contenu dans la racine du site (`root`) et ajoutez `error_page 404 /404.html;` dans le bloc `server`.

### Les redirections

Si vous avez défini des **redirections** (chapitre [Le site](06-the-site.md)), le site statique contient déjà une page à chaque ancienne adresse qui mène vers une page du site, et cette page renvoie le visiteur vers la nouvelle. Une redirection vers une adresse extérieure, elle, n’existe que dans la configuration de l’hébergeur. Pour une vraie **redirection 301**, celle que Google comprend le mieux, l’hébergeur lit un fichier de configuration. Le site statique en contient déjà deux, à sa racine :

| Hébergement | Fichier | Que faire |
|---|---|---|
| Apache (la plupart des hébergeurs mutualisés) | `.htaccess` | Rien, s’il est déposé avec le reste |
| Netlify, Cloudflare Pages | `_redirects` | Rien |
| nginx | `nginx.conf`, dans les **sources Astro** (dossier `redirects/`) | Directives à inclure dans le bloc `server` |

## Mettre à jour le site

**Avec Publier (SFTP)**, publiez à nouveau : seul ce qui a changé part ; cochez la suppression si des pages ont été retirées. **À la main**, modifiez le projet dans le Studio, téléchargez-le à nouveau, puis **remplacez** tous les fichiers en ligne par ceux du nouveau ZIP. Supprimez d’abord l’ancien contenu : sinon, une page supprimée ou renommée dans le Studio resterait accessible en ligne.

## Livrer au client ou à un développeur

- **Le site statique** suffit au client qui veut seulement l’héberger.
- **Les sources Astro** permettent à n’importe quel développeur de reprendre le site sans le Studio. Leur fichier `README.md` explique comment les construire (Node.js, `npm ci`, `npm run build`), comment elles sont organisées, et liste les pages, les tokens du design system et les médias.

Une fois modifiées à la main par un développeur, les sources ne se réimportent pas dans le Studio : décidez à ce moment-là qui fait évoluer le site, le Studio ou le code.

Aucun secret ni aucun lien vers le Studio ne figure dans les fichiers exportés.

## Sauvegarder et transférer un projet

L’export produit un site ; il ne permet pas de rouvrir le projet dans le Studio. Pour cela, deux autres commandes du menu **⋯** :

- **Exporter l’archive (site et médias)** : un fichier unique qui contient tout le projet. Il se réimporte depuis l’écran Projets (**Importer (archive ou JSON)…**), dans ce Studio ou dans un autre : sauvegarde avant une grosse modification, transfert, archivage d’un site livré ;
- **Exporter JSON** : la structure du site seule, sans les médias.
