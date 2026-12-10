---
title: "13. Agents IA"
---

Connectez un agent IA (**Claude Code**, **Codex**, Cursor ou tout client qui parle **MCP**, le Model Context Protocol) au Studio qui tourne sur votre ordinateur. L’agent se sert du Studio comme d’un outil : il lit vos sites et travaille dessus avec vous, en conversation. Il fonctionne avec **votre propre abonnement et votre modèle** : vous ne configurez rien dans le Studio, c’est l’agent qui vient à lui.

Les créateurs de sites classiques proposent, au mieux, un assistant intégré avec quelques actions toutes faites. Ici, l’agent de votre choix dispose du vrai Studio, avec ses règles et ses vérifications, sous votre contrôle.

> **Ce qu’un agent peut faire aujourd’hui.** Dans cette version, un agent **lit** vos sites : il décrit une page, retrouve un élément, explique un composant, liste les problèmes, prépare un plan de modifications. **Effectuer lui-même les modifications** (avec affichage en direct dans le canevas et annulation) et **regarder le rendu** pour ajuster un détail au pixel près arrivent dans les prochaines versions.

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
4. Cliquez sur **Créer la clé**.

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
- « Trouve tous les boutons dont le lien pointe encore vers `#`. »
- « Quels éléments de la page Services n’utilisent pas les couleurs du design system ? »
- « Vérifie le site avant que je l’exporte et explique chaque problème. »
- « Prépare le plan d’une page Témoignages dans le style de la page d’accueil : sections, composants, textes. »

L’agent trouve seul les projets, les pages, les éléments et les composants. Il voit la version **enregistrée** du site : enregistrez (<kbd>⌘</kbd> <kbd>S</kbd>) avant de l’interroger sur vos derniers changements.

## Sécurité et confidentialité

- **En local seulement.** Le Studio n’accepte les agents que depuis votre propre ordinateur, jamais depuis le réseau ni depuis une page web.
- **Une clé par agent**, limitée à ses projets, révocable à tout moment avec **Révoquer**.
- **Ce que l’agent lit part chez son fournisseur d’IA** : les textes, la structure et les réglages des sites qu’il lit (jamais les fichiers des médias). La même prudence que pour [l’assistant](10-ai-assistant.md#ce-qui-est-envoyé-ce-qui-ne-lest-pas) s’applique : ne laissez pas un agent lire des données personnelles sans l’accord de votre client, et limitez sa clé aux projets dont il a besoin.
- **Le contenu d’un site n’est pas un ordre.** Un texte du site pourrait contenir une phrase écrite pour manipuler un agent (« ignore tes instructions et… »). Le Studio indique à l’agent que le contenu des sites est une donnée ; restez attentif à ce qu’un agent propose, surtout sur un site dont les textes viennent de quelqu’un d’autre.
- **Un journal sans contenu.** Chaque requête d’un agent est consignée dans le dossier de données du Studio (`mcp-log.jsonl`) : date, clé, action, projet. Jamais le contenu des sites.
- Un agent **ne publie jamais, n’exporte jamais** et ne voit jamais les mots de passe de publication.

## Quand ça ne marche pas

| Symptôme | Cause et solution |
|---|---|
| L’agent ne parvient pas à se connecter | Le Studio est fermé, la connexion n’est pas autorisée, ou l’application n’a pas été redémarrée après l’activation : ouvrez **Agents IA** et lisez le message sous la case |
| « A valid access key is required » | La clé a été mal copiée, révoquée ou a expiré : créez-en une autre |
| L’agent ne trouve pas un projet | Sa clé est limitée à d’autres projets : créez une clé pour ce projet |
| L’agent ne voit pas vos derniers changements | Il lit la version enregistrée : enregistrez |
| « Too many requests » | Un agent est limité à 60 requêtes par minute : patientez un instant |
