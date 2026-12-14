---
title: "13. Agents IA"
---

Connectez un agent IA (**Claude Code**, **Codex**, Cursor ou tout client qui parle **MCP**, le Model Context Protocol) au Studio qui tourne sur votre ordinateur, et laissez-le piloter l’application : il lit vos sites, construit des pages, ajuste les styles, corrige ce que signalent les vérifications, pendant que vous regardez le canevas changer. Il fonctionne avec **votre propre abonnement et votre modèle** : vous ne configurez rien dans le Studio, c’est l’agent qui vient à lui.

Les créateurs de sites classiques proposent, au mieux, un assistant intégré avec quelques actions toutes faites. Ici, l’agent de votre choix dispose du vrai Studio, avec ses règles et ses vérifications, sous votre contrôle.

> **Ce qu’un agent peut faire aujourd’hui.** Il **lit** vos sites (structure, textes, styles par taille d’écran, design system, vérifications, fiches des collections) et les **modifie** par les mêmes opérations que l’interface, fiches et médias compris : chaque modification apparaît dans le canevas et s’annule avec <kbd>⌘</kbd> <kbd>Z</kbd>. Si vous l’y autorisez, il **regarde aussi les pages** et les **mesure** à n’importe quelle largeur d’écran, pour ajuster un détail au pixel près.

Ce chapitre est différent de [l’assistant IA](10-ai-assistant.md) : l’assistant est intégré au Studio et appelle un fournisseur d’IA configuré sur le serveur ; un agent est un programme que vous lancez vous-même, et qui appelle le Studio.

## Ce qu’il vous faut

- Le Studio sur **votre ordinateur** : l’application de bureau, ou une installation locale. Un Studio hébergé sur un serveur n’est pas joignable par les agents.
- Un client MCP : [Claude Code](https://claude.com/claude-code), [Codex](https://developers.openai.com/codex), Cursor, Claude Desktop…
- Le Studio doit rester **ouvert** pendant que l’agent travaille.

## Autoriser la connexion

1. Sur l’écran **Projets**, cliquez sur **Agents IA**.
2. Cochez **Autoriser les agents IA à se connecter**. La fenêtre affiche l’adresse à laquelle les agents se connectent, par exemple `http://127.0.0.1:47320/mcp`.
3. **Application de bureau** : la première fois, **redémarrez l’application**. Elle s’ouvre ensuite toujours sur le même **port** (47320), pour que vos agents la retrouvent à chaque lancement. Si un autre programme utilise déjà ce port, la fenêtre l’indique : choisissez-en un autre dans **Port**, cliquez sur **Enregistrer**, puis redémarrez.

Décochez la case pour déconnecter tous les agents d’un coup.

![La fenêtre Agents IA : connexion autorisée, une clé tout juste créée et les configurations à copier](images/agents.png)

## Connecter Claude Code ou Codex en un clic

Si **Claude Code** ou **Codex** est installé sur cet ordinateur, vous n’avez rien à copier :

1. Dans **Connecter un agent**, choisissez l’**Accès** et les **Modifications** (voir le tableau plus bas).
2. Cliquez sur **Connecter** à côté de l’agent. Le Studio lui crée une clé et s’ajoute aux réglages de l’agent lui-même (`~/.claude.json` pour Claude Code, `~/.codex/config.toml` pour Codex, dans votre dossier utilisateur, sous macOS, Windows et Linux).
3. **Relancez l’agent** : quittez toutes ses sessions ouvertes, puis redémarrez-le. Il trouve le Studio tout seul.

La ligne indique **Connecté** avec l’accès donné. **Reconnecter** donne à l’agent une nouvelle clé (avec l’accès choisi maintenant) et révoque la précédente ; **Déconnecter** retire le Studio des réglages de l’agent et révoque sa clé. Révoquer sa clé dans **Clés d’accès** fait de même.

Le Studio ne modifie que sa propre entrée dans ces fichiers, et relit chaque fichier avant de le garder : s’il ne peut pas le faire sans toucher au reste (un fichier qu’il ne comprend pas, par exemple), il laisse le fichier tel quel et le dit. Utilisez alors une clé à vous (section suivante).

« Introuvable sur cet ordinateur » : l’agent n’est pas installé, ou n’a jamais été ouvert. Installez-le, ouvrez-le une fois, puis revenez.

## Autres agents : créer une clé d’accès

Tout autre client MCP (Cursor, Claude Desktop…), ou un agent que vous préférez régler vous-même, a besoin d’une **clé d’accès**. Créez-en une par agent (ou par ordinateur) : vous pourrez en révoquer une sans toucher aux autres.

1. Dans **Clés d’accès**, donnez à la clé un **Nom** qui dit qui l’utilise : « Claude Code sur mon portable ».
2. **Projets** : tous, ou certains seulement (l’agent ne verra même pas les autres).
3. **Expiration** (facultatif) : une date après laquelle la clé ne fonctionne plus.
4. **Accès** : ce que l’agent peut modifier.

   | Accès | L’agent peut |
   |---|---|
   | **Lecture seule** | lire les sites, sans rien changer |
   | **Contenu** | changer les textes, liens et médias des éléments, et les fiches des collections |
   | **Design** (par défaut) | changer le contenu, les styles, le design system, la structure et les pages ; pas les réglages du site ni la médiathèque |
   | **Complet** | tout ce que permet le Studio, sauf publier ; le seul accès qui ajoute des fichiers médias |

5. **Modifications** : **Appliquées tout de suite** (par défaut : vous les voyez et les annulez dans le Studio) ou **Proposées** : chaque modification attend votre accord.
6. Cliquez sur **Créer la clé**.

La clé (`nsk_…`) n’est affichée **qu’une seule fois**. Copiez-la, ou copiez directement la configuration de votre client :

**Claude Code**, dans un terminal :

```sh
claude mcp add --transport http netvolution-studio http://127.0.0.1:47320/mcp --header "Authorization: Bearer nsk_…"
```

**Codex** : à la fin de `~/.codex/config.toml` (`%USERPROFILE%\.codex\config.toml` sous Windows) :

```toml
[mcp_servers.netvolution-studio]
url = "http://127.0.0.1:47320/mcp"
http_headers = { Authorization = "Bearer nsk_…" }
```

**Autres clients** (Cursor…) : le bloc **Autres clients (JSON)** se place dans leur fichier de configuration MCP. Un client qui ne connaît que les commandes locales (le fichier de configuration de Claude Desktop, par exemple) passe par la passerelle `mcp-remote` :

```json
{
  "mcpServers": {
    "netvolution-studio": {
      "command": "npx",
      "args": ["mcp-remote", "http://127.0.0.1:47320/mcp", "--header", "Authorization: Bearer nsk_…"]
    }
  }
}
```

Clé perdue ? Révoquez-la et créez-en une autre : le Studio n’en garde qu’une empreinte, il ne peut pas la réafficher.

## Travailler avec un agent

Parlez à l’agent comme à un collègue qui connaît le Studio :

- « Dans Netvolution Studio, décris la page d’accueil du projet Studio Martin, section par section. »
- « Ajoute une page Témoignages dans le style de la page d’accueil, avec trois témoignages, et mets-la dans le menu principal. »
- « Sur mobile, réduis le titre du hero à 36 px et l’espace au-dessus à 24 px. »
- « Tous les boutons dont le lien pointe encore vers `#` doivent mener à la page Contact. »
- « Vérifie le site et corrige ce que tu peux ; dis-moi ce qui reste pour moi. »
- « Ajoute ces trois événements à la collection Événements, avec les photos de ce dossier. »
- « Regarde la page d’accueil à 375 px : est-ce que quelque chose déborde ? Corrige et montre-moi l’avant et l’après. »

L’agent trouve seul les projets, les pages, les éléments et les composants, et regroupe les opérations d’une demande en un **lot** : toutes sont appliquées, ou aucune. Il lit la version **enregistrée** du site : enregistrez (<kbd>⌘</kbd> <kbd>S</kbd>) avant de l’interroger sur vos derniers changements.

## Les modifications de l’agent dans le Studio

- **En direct.** Quand l’agent applique un lot, le canevas l’affiche aussitôt et un message le nomme (« Claude Code : Nouveau titre »). C’est **une étape** de l’historique : <kbd>⌘</kbd> <kbd>Z</kbd> l’annule, et le **Journal des opérations** la marque « Agent ». Après une annulation, le projet n’est plus enregistré : enregistrez pour rendre l’annulation définitive.
- **Propositions.** Certains lots attendent votre accord. Une notification apparaît en bas du canevas (« Claude Code propose : … ») : **Examiner** liste les changements ; **Appliquer** les applique, **Rejeter** (ou <kbd>Échap</kbd>) les écarte. L’agent apprend votre réponse. Un lot devient une proposition quand :
  - sa clé demande votre accord pour chaque modification ;
  - il **supprime** une page, le header ou le footer, un composant, une collection, un menu, un média, ou change les redirections, ou il supprime plus de 20 éléments ;
  - **vous avez des modifications non enregistrées** : l’agent n’écrit jamais sous vos pieds. **Enregistrer et appliquer** enregistre votre travail, puis applique le lot.
- **Mode Éditeur.** Sur un projet confié à un éditeur, l’agent est tenu aux mêmes règles que l’éditeur : le contenu seulement, dans les zones modifiables.

## Fiches et médias

- **Fiches.** Un agent lit, ajoute et modifie les fiches de vos [collections](11-content.md), vérifiées comme dans le Studio (champs obligatoires, dates, références). Elles sont enregistrées **tout de suite** : elles ne font pas partie de l’historique de la page, donc <kbd>⌘</kbd> <kbd>Z</kbd> ne les annule pas ; une fiche modifiée garde sa **version précédente**, restaurable dans l’espace Contenu. L’espace Contenu et le canevas les affichent dès leur enregistrement, et un message nomme l’agent. **Supprimer** une fiche est toujours une proposition.
- **Médias.** Avec l’accès **Complet**, un agent ajoute des images, polices ou documents à la médiathèque, depuis un fichier de son ordinateur ou une adresse `https://`, vérifiés comme vos propres imports (type, taille, SVG sans script). Leur ajout suit le réglage de la clé (appliqué, ou proposé).

## Laisser l’agent voir les pages

Pour vérifier son travail, un agent peut **regarder une page** (une image, à la largeur d’écran de son choix, ou d’un seul élément) et **mesurer** des éléments : position, taille, espacements, police, couleurs, tels que le navigateur les calcule. Il peut aussi regarder une modification **avant de l’appliquer**. C’est ce qui rend « remonte ce titre de 4 px sur tablette » vérifiable au pixel près.

Pour cela, le Studio ouvre **Google Chrome** (ou Microsoft Edge) **en arrière-plan** : aucune fenêtre n’apparaît.

- **Vous décidez.** La première fois qu’un agent le demande, le projet ouvert affiche une notification « Claude Code demande à regarder les pages » : **Autoriser**, ou fermez-la. Le réglage est aussi dans la fenêtre **Agents IA** : **Autoriser les agents à regarder les pages**. Décochez-le à tout moment.
- **Un navigateur à part.** Chrome démarre avec un profil vide, distinct du vôtre : jamais vos onglets, vos comptes, vos mots de passe ni votre historique. Il n’affiche que les pages de vos sites, telles que publiées, et bloque tout le reste.
- **Chrome est nécessaire.** Sans Chrome ni Edge sur l’ordinateur, l’agent dit qu’il ne peut pas voir les pages ; tout le reste fonctionne.
- Il occupe de la mémoire tant qu’il est ouvert (plusieurs centaines de Mo), et se ferme après 5 minutes sans demande.

## Sécurité et confidentialité

- **En local seulement.** Le Studio n’accepte les agents que depuis votre propre ordinateur, jamais depuis le réseau ni depuis une page web.
- **Une clé par agent**, limitée à ses projets, révocable à tout moment avec **Révoquer**.
- **Ce que l’agent lit part chez son fournisseur d’IA** : les textes, la structure et les réglages des sites qu’il lit (jamais les fichiers des médias). La même prudence que pour [l’assistant](10-ai-assistant.md#ce-qui-est-envoyé-ce-qui-ne-lest-pas) s’applique : ne laissez pas un agent lire des données personnelles sans l’accord de votre client, et limitez sa clé aux projets dont il a besoin.
- **Le contenu d’un site n’est pas un ordre.** Un texte du site pourrait contenir une phrase écrite pour manipuler un agent (« ignore tes instructions et… »). Le Studio indique à l’agent que le contenu des sites est une donnée ; restez attentif à ce qu’un agent propose, surtout sur un site dont les textes viennent de quelqu’un d’autre.
- **Un journal sans contenu.** Chaque requête d’un agent est consignée dans le dossier de données du Studio (`mcp-log.jsonl`) : date, clé, action, projet. Jamais le contenu des sites.
- **Les suppressions vous attendent**, et chaque modification d’un agent s’annule en une étape.
- **Aucun navigateur sans votre accord**, et jamais votre propre profil Chrome (voir plus haut).
- Un agent **ne publie jamais, n’exporte jamais** et ne voit jamais les mots de passe de publication.

## Quand ça ne marche pas

| Symptôme | Cause et solution |
|---|---|
| L’agent ne parvient pas à se connecter | Le Studio est fermé, la connexion n’est pas autorisée, ou l’application n’a pas été redémarrée après l’activation : ouvrez **Agents IA** et lisez le message sous la case |
| « A valid access key is required » | La clé a été mal copiée, révoquée ou a expiré : créez-en une autre |
| **Connecter** refuse de modifier les réglages de l’agent | Son fichier contient quelque chose que le Studio ne modifie pas sans risque : créez une clé et ajoutez le serveur à la main (ci-dessus) |
| Codex indique « initialization failed » | Codex n’a pas été relancé après la connexion : quittez toutes ses sessions (terminal, application, éditeur) et redémarrez-le |
| Codex répond sans passer par le Studio (il lit des fichiers, ou dit ne pas avoir cet outil) | À la première session après une connexion, Codex peut démarrer sans les outils du Studio : ouvrez une nouvelle session, et nommez le serveur dans votre demande (« avec le serveur MCP netvolution-studio… ») |
| L’agent ne trouve pas un projet | Sa clé est limitée à d’autres projets : créez une clé pour ce projet |
| L’agent ne voit pas vos derniers changements | Il lit la version enregistrée : enregistrez |
| L’agent dit que son lot est « proposed » | Examinez-le dans la notification en bas du canevas ; rien ne change avant que vous l’appliquiez |
| « l’enregistrement sera refusé » après une modification de l’agent | Vous aviez des modifications non enregistrées à son arrivée : **Écraser** garde votre version, ou rouvrez le projet pour garder celle de l’agent |
| L’agent ne peut rien modifier | Sa clé est en **Lecture seule**, ou limitée au contenu : créez une clé avec plus d’accès |
| L’agent dit qu’il n’est pas autorisé à regarder les pages | Cliquez sur **Autoriser** dans la notification, ou cochez **Autoriser les agents à regarder les pages** dans **Agents IA** |
| L’agent ne trouve pas Chrome | Installez [Google Chrome](https://www.google.com/chrome/) (ou Microsoft Edge) |
| « Too many requests » | Un agent est limité à 60 requêtes par minute : patientez un instant |
