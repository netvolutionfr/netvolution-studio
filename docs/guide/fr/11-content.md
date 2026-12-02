---
title: "11. Collections de contenu"
---

Certains contenus ne sont pas des pages mais une **série de fiches du même genre** : produits, réalisations, membres de l’équipe, événements. Faire une page à la main par produit ne tient pas. Une **collection** réunit ces fiches, saisies dans des formulaires simples ; les pages les montrent par des **listes** et des **pages de fiche** conçues une seule fois.

Le Studio garde les fiches **à part des pages** : qui saisit un produit ne touche jamais à la mise en page, et une nouvelle maquette change d’un coup toutes les pages de produit.

## Créer une collection

1. Cliquez sur **Contenu** dans la barre d’outils (l’icône en cylindre) : l’espace de contenu remplace le canevas.
2. **Nouvelle collection** : donnez son **Nom** (Projets) et le **Nom d’une fiche** (Projet).
3. **Ajouter un champ** pour chaque information, avec son **Type** :

| Type | Pour | Affiché comme |
|---|---|---|
| Texte, Texte long | Un nom, un résumé | Du texte ; un texte long garde ses paragraphes |
| Texte mis en forme | Une description avec gras, italique, liens | Des paragraphes, liens compris |
| Nombre | Un prix, une surface | Écrit à la manière du site (89,9 en français) |
| Date, Date et heure | Un événement, une parution | En toutes lettres (12 mars 2026) |
| Oui / non, Choix | Un état, une catégorie prise dans une liste | Le libellé du choix |
| Image, Fichier | Une photo, une brochure | Un média de la médiathèque |
| Lien | Un site, une page | Un lien |
| Fiche d’une autre collection | La catégorie d’un produit | Un lien vers cette fiche |

4. Cochez **Obligatoire** pour les champs dont une fiche ne peut se passer, puis **Enregistrer**.

![La structure d’une collection : nom, champs et leurs types](images/collection-structure.png)

**Structure** rouvre cette fenêtre plus tard. Le type d’un champ enregistré ne change plus : ajoutez plutôt un nouveau champ. Un champ supprimé garde ses valeurs de côté, elles ne sont plus affichées.

## Saisir les fiches

**Projet : nouvelle fiche** ouvre le formulaire de la collection : un contrôle par champ. Le **Slug** (la fin de l’adresse de la page de la fiche) est proposé à partir du titre ; **Proposer** le recalcule après un changement de titre.

![Les fiches d’une collection et le formulaire de l’une d’elles](images/entry-form.png)

- **Statut** : une fiche en **Brouillon** n’est jamais en ligne. Seules les fiches **Prêtes** paraissent sur le site, dans le canevas et dans l’export.
- Un champ Image choisit un média de la médiathèque, ou en ajoute un (**Ajouter un fichier…**). Son **texte alternatif** est celui de la médiathèque : renseignez-le là.
- **Restaurer la version précédente** rend la fiche telle qu’elle était avant le dernier enregistrement, et inversement.
- Une fiche citée par une autre (une catégorie utilisée par un produit) ne se supprime pas.

Les fiches sont enregistrées **tout de suite**, sans le bouton **Enregistrer** du projet : elles vivent dans la base de contenu du projet, pas dans les pages.

## Afficher une liste de fiches

1. De retour dans le canevas (**Contenu** à nouveau), insérez une **Liste de fiches** (famille Structure).
2. Dans l’inspecteur, choisissez sa **Collection** : une carte apparaît pour chaque fiche prête, avec l’image, le titre et un texte de la fiche.
3. Réglez **Trier par**, l’**Ordre**, le **Nombre de fiches** et, si besoin, un filtre (**Filtrer sur**, **Condition**, **Valeur**).

![Une liste de fiches : ses réglages dans l’inspecteur, ses pages sous les cartes](images/collection-list.png)

La carte se conçoit **une fois**, comme toute composition : modifiez ses éléments, leurs styles, ajoutez un bouton. Chaque élément **lié à un champ** affiche « Champ : … » dans l’inspecteur ; **Lier « … » à un champ** lie une autre propriété, **Délier « … »** défait le lien, et l’élément montre de nouveau son propre texte (le **texte de remplacement**).

### Pages d’une liste

Cochez **Paginer** : la liste montre son **Nombre de fiches** par page, suivi de liens numérotés, **Précédente** et **Suivante**. Les pages suivantes sont à `…/page/2/`, `…/page/3/`. Le canevas montre la première page.

Une page a au plus une liste paginée, sur une page ordinaire (ni sur une page de fiche, ni dans le header, le footer ou un composant).

## Une page pour chaque fiche

1. Ajoutez une page (Produits, adresse `produits`).
2. Dans son inspecteur, **Page de fiche de la collection** : choisissez la collection. La page devient le **modèle** d’une page par fiche prête, à l’adresse `/produits/<slug>/`.
3. Placez ses éléments et liez-les aux champs, comme dans une carte : titre lié au nom, image à la photo, texte à la description.
4. Choisissez les champs qui donnent le **Titre pour les moteurs**, la **Description pour les moteurs** et l’**Image de partage** de la page de chaque fiche.

![Les réglages d’une page de fiche](images/detail-page.png)

**Fiche affichée**, au-dessus du canevas, choisit la fiche avec laquelle le modèle est montré.

Une liste placée sur une page de fiche peut montrer les fiches **liées** à celle affichée : la **Condition** « Identique à la fiche affichée » (les autres produits de la même catégorie) ou « Fait référence à la fiche affichée » (sur la page d’une catégorie, ses produits).

**Liens vers une fiche** : un bouton, un lien d’un texte ou d’un menu peut mener à une fiche : l’adresse de sa page suit son slug.

## Avant l’export

Les contrôles de l’export (chapitre [Publier et livrer](12-publish-and-deliver.md)) portent aussi sur le contenu :

- **Erreurs** : un élément lié à un champ supprimé ou qui a changé de type ; une fiche qui cite une fiche supprimée ; un lien vers une fiche supprimée ; une adresse de fiche qui entre en conflit avec une page.
- **Avertissements** : un lien vers une fiche en brouillon, ou vers une fiche d’une collection sans page de fiche ; des images de fiches sans texte alternatif dans la médiathèque ; une liste dont le filtre ne trouve aucune fiche prête.

Dans les sources exportées, les fiches sont des données qu’un développeur peut lire et compléter : `src/content/<collection>.json`, et `data/content.sqlite` (une copie des fiches prêtes pour d’autres outils). Le README de l’export explique comment ajouter une fiche à la main.

Un site de 500 fiches avec leurs images se construit en quelques secondes sur un ordinateur récent ; la première construction est la plus longue, le temps d’optimiser les images.
