---
title: "11. Content collections"
---

Some content is not a page but a **series of entries of the same kind**: products, projects, team members, events. Building a page per product by hand does not last. A **collection** holds these entries, typed in simple forms; the pages show them through **lists** and **detail pages** designed once.

The Studio keeps the entries **separate from the pages**: whoever enters a product never touches the layout, and a new design changes every product page at once.

## Creating a collection

1. Click **Content** in the toolbar (the cylinder icon): the content space replaces the canvas.
2. **New collection**: give its **Name** (Projects) and the **Name of one entry** (Project).
3. **Add a field** for each piece of information, with its **Type**:

| Type | For | Shown as |
|---|---|---|
| Text, Long text | A name, a summary | Text; a long text keeps its paragraphs |
| Formatted text | A description with bold, italic, links | Paragraphs, with the links working |
| Number | A price, a surface area | Written the site's way (89,9 in French) |
| Date, Date and time | An event, a publication | Written in full (12 March 2026) |
| Yes / no, Choice | A status, a category from a list | The label of the choice |
| Image, File | A photo, a brochure | A media of the library |
| Link | A website, a page | A link |
| Entry of another collection | The category of a product | A link to that entry |

4. Tick **Required** for the fields an entry cannot do without, then **Save**.

![The structure of a collection: name, fields and their types](images/collection-structure.png)

**Structure** reopens this window later. The type of a saved field no longer changes: add a new field instead. A removed field keeps its values aside, they are no longer shown.

## Entering entries

**New Project** opens the form of the collection: one control per field. The **Slug** (the end of the address of the entry's page) is suggested from the title; **Suggest** computes it again after a change of title.

![The entries of a collection and the form of one of them](images/entry-form.png)

- **Status**: a **Draft** entry is never online. Only **Ready** entries appear on the site, in the canvas and in the export.
- An Image field picks a media of the library, or adds one (**Add a file…**). Its **alternative text** is the one of the library: fill it in there.
- **Restore the previous version** brings back the entry as it was before the last save, and the reverse.
- An entry referred to by another one (a category used by a product) cannot be deleted.

The entries are saved **straight away**, without the project's **Save**: they live in the project's content database, not in the pages.

## Showing a list of entries

1. Back in the canvas (**Content** again), insert a **Collection list** (Layout family).
2. In the inspector, choose its **Collection**: a card appears for each ready entry, with the picture, the title and a text of the entry.
3. Set the **Sort by**, the **Order**, the **Number of entries** and, if you wish, a filter (**Filter on**, **Condition**, **Value**).

![A collection list: its settings in the inspector, its pages under the cards](images/collection-list.png)

The card is designed **once**, like any composition: change its elements, their styles, add a button. Each element **bound to a field** shows "Field: …" in the inspector; **Bind “…” to a field** binds another property, **Unbind “…”** undoes it, and the element shows its own text again (the **placeholder**).

### Pages of a list

Tick **Paginate**: the list shows its **Number of entries** per page, followed by numbered links, **Previous** and **Next**. The following pages are at `…/page/2/`, `…/page/3/`. The canvas shows the first page.

A page has at most one paginated list, on an ordinary page (not on a detail page, in the header, the footer or a component).

## A page for each entry

1. Add a page (Products, address `products`).
2. In its inspector, **Detail page of the collection**: choose the collection. The page becomes the **model** of a page per ready entry, at `/products/<slug>/`.
3. Place its elements and bind them to the fields, as in a card: heading bound to the name, image to the photo, text to the description.
4. Choose the fields that give the **Search title**, the **Search description** and the **Sharing image** of each entry's page.

![The detail page settings](images/detail-page.png)

**Entry shown**, above the canvas, chooses the entry the model is shown with.

A list placed on a detail page can show the entries **related** to the one shown: the **Condition** "Same as the entry shown" (the other products of the same category) or "Refers to the entry shown" (on a category page, its products).

**Links to an entry**: a button, a link of a text or of a menu can lead to an entry: its page address follows its slug.

## Before exporting

The checks of the export (chapter [Publish and deliver](12-publish-and-deliver.md)) also cover the content:

- **Errors**: an element bound to a field that was removed or changed type; an entry referring to a deleted entry; a link to a deleted entry; an entry address colliding with a page.
- **Warnings**: a link to a draft entry, or to an entry of a collection without a detail page; pictures of entries without alternative text in the library; a list whose filter finds no ready entry.

In the exported sources, the entries are data a developer can read and complete: `src/content/<collection>.json`, and `data/content.sqlite` (a copy of the ready entries for other tools). The README of the export explains how to add an entry by hand.

A site of 500 entries with their pictures builds in a few seconds on a recent computer; the first build takes the longest, while the pictures are optimized.
