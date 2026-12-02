# Netvolution Studio

A visual studio to design, fill and publish static websites, used by designers and, for content only, by the people they hand a site over to.

## Sites and pages

**Site template** (FR: *modèle de site*):
A whole site saved to start new projects from.
_Avoid_: template, model (alone)

**Page template** (FR: *modèle de page*):
A page the designer marks so that an editor can create new pages from it.
_Avoid_: page model, template (alone)

**Slug** (FR: *slug*, kept in English):
The last part of the web address of a page or of an entry's page, such as `transat-bleu`.
_Avoid_: address (alone), URL, permalink

**Included page** (FR: *page incluse*):
A page that is part of the exported site; a page that is not included stays in the project only.
_Avoid_: published page

## Building blocks

**Component** (FR: *composant*):
A building block of the registry: Heading, Text, Image, Button, Grid…
_Avoid_: module, widget, element

**Section** (FR: *section*):
A ready-made arrangement of components from the library, inserted as an independent copy.
_Avoid_: block, preset

**Reusable component** (FR: *composant réutilisable*):
A shared definition whose copies, its **instances**, stay linked to it and follow its new versions.
_Avoid_: symbol (code name only), global component

## Content collections

**Collection** (FR: *collection*):
A set of entries of the same kind, defined by its fields: products, articles, events.
_Avoid_: table, database, content type

**Field** (FR: *champ*):
One typed piece of information of every entry of a collection.
_Avoid_: column, attribute, property

**Entry** (FR: *fiche*):
One item of a collection, such as one product.
_Avoid_: record, row, element, item (FR: *entrée*, *élément*)

**Draft** / **Ready** (FR: *brouillon* / *prête*):
The two states of an entry: only ready entries go into the exported site.
_Avoid_: published, online

**Collection list** (FR: *liste de fiches*):
A component that repeats a card for the ready entries of a collection.
_Avoid_: loop, repeater, query

**Detail page** (FR: *page de fiche*):
A page designed once for a collection, from which one page per ready entry is made.
_Avoid_: template page, single page, dynamic page

## Roles and modes

**Designer** (FR: *concepteur*):
The person who designs the site and decides what an editor may change.
_Avoid_: creator, admin, developer

**Editor** (FR: *rédacteur*):
The person who changes the content of a delivered site, within what the designer allowed.
_Avoid_: client, user, author

**Design mode** / **Editor mode** (FR: *mode Conception* / *mode Rédaction*):
The two modes of a project: everything can be changed, or only the content the designer marked.
_Avoid_: creator mode, admin mode, edit mode

## Going online

**Publish** (FR: *publier*):
Send the exported site to a host, such as an SFTP server. Nothing else is called publishing.
_Avoid_: deploy, upload, put online
