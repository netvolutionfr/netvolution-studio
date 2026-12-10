---
title: "13. Agents IA"
---

Connectez un agent IA (**Claude Code**, **Codex**, Cursor ou tout client qui parle **MCP**, le Model Context Protocol) au Studio qui tourne sur votre ordinateur, et laissez-le piloter l’application : il lit vos sites, construit des pages, ajuste les styles, corrige ce que signalent les vérifications, pendant que vous regardez le canevas changer. Il fonctionne avec **votre propre abonnement et votre modèle** : vous ne configurez rien dans le Studio, c’est l’agent qui vient à lui.

Les créateurs de sites classiques proposent, au mieux, un assistant intégré avec quelques actions toutes faites. Ici, l’agent de votre choix dispose du vrai Studio, avec ses règles et ses vérifications, sous votre contrôle.

> **Ce qu’un agent peut faire aujourd’hui.** Il **lit** vos sites (structure, textes, styles par taille d’écran, design system, vérifications) et les **modifie** par les mêmes opérations que l’interface : chaque modification apparaît dans le canevas et s’annule avec <kbd>⌘</kbd> <kbd>Z</kbd>. **Regarder le rendu** pour ajuster un détail au pixel près arrive dans une prochaine version : pour l’instant, l’agent travaille sur les valeurs exactes (tailles, espacements, couleurs), et vous vérifiez le résultat.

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

## Créer une clé d’accès

Un agent a besoin d’une **clé d’accès**. Créez-en une par agent (ou par ordinateur) : vous pourrez en révoquer une sans toucher aux autres.

1. Dans **Clés d’accès**, donnez à la clé un **Nom** qui dit qui l’utilise : « Claude Code sur mon portable ».
2. **Projets** : tous, ou certains seulement (l’agent ne verra même pas les autres).
3. **Expiration** (facultatif) : une date après laquelle la clé ne fonctionne plus.
4. **Accès** : ce que l’agent peut modifier.

   | Accès | L’agent peut |
   |---|---|
   | **Lecture seule** | lire les sites, sans rien changer |
   | **Contenu** | changer les textes, liens et médias des éléments |
   | **Design** (par défaut) | changer le contenu, les styles, le design system, la structure et les pages ; pas les réglages du site ni la médiathèque |
   | **Complet** | tout ce que permet le Studio, sauf publier |

5. **Modifications** : **Appliquées tout de suite** (par défaut : vous les voyez et les annulez dans le Studio) ou **Proposées** : chaque modification attend votre accord.
6. Cliquez sur **Créer la clé**.

La clé (`nsk_…`) n’est affichée **qu’une seule fois**. Copiez-la, ou copiez directement la configuration de votre client :

**Claude Code**, dans un terminal :

```sh
claude mcp add --transport http netvolution-studio http://127.0.0.1:47320/mcp --header "Authorization: Bearer nsk_…"
```

**Codex** : la clé reste dans une variable d’environnement, hors du fichier de configuration de Codex :

```sh
export NS_MCP_KEY=nsk_…
codex mcp add netvolution-studio --url http://127.0.0.1:47320/mcp --bearer-token-env-var NS_MCP_KEY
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

L’agent trouve seul les projets, les pages, les éléments et les composants, et regroupe les opérations d’une demande en un **lot** : toutes sont appliquées, ou aucune. Il lit la version **enregistrée** du site : enregistrez (<kbd>⌘</kbd> <kbd>S</kbd>) avant de l’interroger sur vos derniers changements.

## Les modifications de l’agent dans le Studio

- **En direct.** Quand l’agent applique un lot, le canevas l’affiche aussitôt et un message le nomme (« Claude Code : Nouveau titre »). C’est **une étape** de l’historique : <kbd>⌘</kbd> <kbd>Z</kbd> l’annule, et le **Journal des opérations** la marque « Agent ». Après une annulation, le projet n’est plus enregistré : enregistrez pour rendre l’annulation définitive.
- **Propositions.** Certains lots attendent votre accord. Une notification apparaît en bas du canevas (« Claude Code propose : … ») : **Examiner** liste les changements ; **Appliquer** les applique, **Rejeter** (ou <kbd>Échap</kbd>) les écarte. L’agent apprend votre réponse. Un lot devient une proposition quand :
  - sa clé demande votre accord pour chaque modification ;
  - il **supprime** une page, le header ou le footer, un composant, une collection, un menu, un média, ou change les redirections, ou il supprime plus de 20 éléments ;
  - **vous avez des modifications non enregistrées** : l’agent n’écrit jamais sous vos pieds. **Enregistrer et appliquer** enregistre votre travail, puis applique le lot.
- **Mode Éditeur.** Sur un projet confié à un éditeur, l’agent est tenu aux mêmes règles que l’éditeur : le contenu seulement, dans les zones modifiables.

## Sécurité et confidentialité

- **En local seulement.** Le Studio n’accepte les agents que depuis votre propre ordinateur, jamais depuis le réseau ni depuis une page web.
- **Une clé par agent**, limitée à ses projets, révocable à tout moment avec **Révoquer**.
- **Ce que l’agent lit part chez son fournisseur d’IA** : les textes, la structure et les réglages des sites qu’il lit (jamais les fichiers des médias). La même prudence que pour [l’assistant](10-ai-assistant.md#ce-qui-est-envoyé-ce-qui-ne-lest-pas) s’applique : ne laissez pas un agent lire des données personnelles sans l’accord de votre client, et limitez sa clé aux projets dont il a besoin.
- **Le contenu d’un site n’est pas un ordre.** Un texte du site pourrait contenir une phrase écrite pour manipuler un agent (« ignore tes instructions et… »). Le Studio indique à l’agent que le contenu des sites est une donnée ; restez attentif à ce qu’un agent propose, surtout sur un site dont les textes viennent de quelqu’un d’autre.
- **Un journal sans contenu.** Chaque requête d’un agent est consignée dans le dossier de données du Studio (`mcp-log.jsonl`) : date, clé, action, projet. Jamais le contenu des sites.
- **Les suppressions vous attendent**, et chaque modification d’un agent s’annule en une étape.
- Un agent **ne publie jamais, n’exporte jamais** et ne voit jamais les mots de passe de publication.

## Quand ça ne marche pas

| Symptôme | Cause et solution |
|---|---|
| L’agent ne parvient pas à se connecter | Le Studio est fermé, la connexion n’est pas autorisée, ou l’application n’a pas été redémarrée après l’activation : ouvrez **Agents IA** et lisez le message sous la case |
| « A valid access key is required » | La clé a été mal copiée, révoquée ou a expiré : créez-en une autre |
| L’agent ne trouve pas un projet | Sa clé est limitée à d’autres projets : créez une clé pour ce projet |
| L’agent ne voit pas vos derniers changements | Il lit la version enregistrée : enregistrez |
| L’agent dit que son lot est « proposed » | Examinez-le dans la notification en bas du canevas ; rien ne change avant que vous l’appliquiez |
| « l’enregistrement sera refusé » après une modification de l’agent | Vous aviez des modifications non enregistrées à son arrivée : **Écraser** garde votre version, ou rouvrez le projet pour garder celle de l’agent |
| L’agent ne peut rien modifier | Sa clé est en **Lecture seule**, ou limitée au contenu : créez une clé avec plus d’accès |
| « Too many requests » | Un agent est limité à 60 requêtes par minute : patientez un instant |
