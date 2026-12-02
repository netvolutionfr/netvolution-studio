---
title: "12. Publish and deliver"
---

The Studio produces the site as files, which go to a host: by hand, or, in the desktop application, sent by the Studio itself over SFTP. That is what makes the site fast, secure and independent: nothing runs on the server, no link to the Studio remains.

## Before exporting

- [ ] Each published page has a **title**, a **meta description** and a single **H1 heading**.
- [ ] The **site's canonical URL** is filled in (inspector, Site section): without it, no sitemap.
- [ ] Each page has been checked on **Tablet** and **Mobile**.
- [ ] The **links** all lead somewhere (no "#" button).
- [ ] The **images** have an alternative text or are marked decorative.
- [ ] Draft pages are unticked in **Publish**.
- [ ] The project is **saved**.

The Studio's checks cover a good part of this list, not all of it: responsive behavior and the quality of the texts remain your judgment.

## Downloading the site

1. **⋯** menu (More actions) > **Download the site (ZIP)…**
2. Read the **Pre-export checks**. **Blocking errors** prevent the download (an unpublished home page, a link to an unpublished page, a missing media file); **warnings** allow it. Click a line to go to the element concerned, fix it, then reopen the window.
3. Click **Prepare the ZIP**. In the desktop application, this needs neither Node.js nor an Internet connection; it takes a few seconds to a few minutes. Its progress shows in the window, and **Cancel** stops it.
4. Click **Save the ZIP…** and choose where to save it, then **Show in folder** to find it. (In the web version of the Studio: **Download the ZIP**.)

The ZIP is the finished site: the HTML pages, the CSS, the optimized images, the `sitemap.xml`, the `robots.txt`, the `404.html` page and the redirects. That is what goes to the host.

### For a developer: the Astro sources

**⋯** menu > **Export for a developer (Astro sources)…** produces the site's source code (**Save the sources…** once exported), readable and documented, for a developer who takes the site over or evolves it without the Studio. You do not need it to put the site online.

![The export for a developer: the Astro sources, with their download link](images/export-result.png)

Ignore the path shown (it designates the folder on the Studio's server). **Download right away**: the export window does not keep the list of previous exports. Each export is a dated snapshot: exporting again does not change a previous export.

### Opening the archives

- **The static site (.zip)** has its `index.html` at the root: double-click it on macOS, right-click > **Extract all** on Windows.
- **The Astro sources (.tar.gz)**: double-click on macOS; on Windows 11, right-click > **Extract all**; on an older version, with [7-Zip](https://www.7-zip.org). The archive contains a folder named after the project and the date of the export.

## Going online

The static site is uploaded **to the root** of a domain or subdomain (`www.client.com`, `new.client.com`), not into a subfolder.

### Publishing from the Studio (SFTP, desktop application)

Most hosts give an **SFTP** access (a login, a password, a server address): the Studio can then send the site itself.

1. **⋯** menu > **Publish (SFTP)…**
2. The first time, fill in the server: a **name** for you, the **server** (for instance `ssh.cluster0.example.net`), the **port** (22 unless your host says otherwise), the **user**, the **password** (or a **private key** file and its passphrase) and the **remote folder** (`www`, `public_html`…). Click **Save the server**. The password is kept in your computer's keychain, never in the project, its archive or its exports.
3. Click **Test the connection**. On the first connection, the Studio shows the server's **fingerprint**: compare it with the one your host gives (customer area or support), then click **Accept this server**. If the fingerprint changes one day, the Studio stops and warns you: nothing is sent until you accept the new one, which you should only do if your host confirms the change.
4. Click **Prepare the publishing**: the Studio prepares the site, then compares it with what is online and shows how many files it will send.
5. Click **Publish now**. Only new and modified files are sent; each file only replaces the online one once it has fully arrived.

Files that are no longer in the site (a deleted page) are **kept** online unless you tick the deletion offered after the preparation. The Studio only ever deletes files it published itself: the host's other files stay untouched.

### At a classic host, by hand

1. Connect with **FTP** or **SFTP** (FileZilla, Cyberduck, Transmit).
2. Open the site's root folder (`www`, `public_html` or `htdocs` depending on the host).
3. **Delete** the old content if there is any, then copy **the content** of the extracted ZIP (the files, not a folder around them). Show hidden files in your client: the `.htaccess` file starts with a dot. It declares the 404 page and the redirects to Apache, the server of most shared hosts.

### On Netlify

No account setting is needed: Netlify accepts the **ZIP** of the static site as it is.

1. Log in to Netlify, then open [Netlify Drop](https://app.netlify.com/drop) (or **Add new project > Deploy manually**).
2. Drag the **.zip** file into the drop zone. The site is online a few seconds later, at an address in `.netlify.app`, which you can rename or replace with your domain in Netlify.
3. **To update it**: export again, open the site in Netlify, **Deploys** page, and drag the new ZIP into the drop zone at the bottom of the page.

The 404 page and the redirects (`_redirects` file) are recognized automatically.

### On Cloudflare Pages

Extract the ZIP, then drag the folder into the deployment interface. The 404 page and the redirects are recognized automatically.

### On an nginx server

Copy the content into the site's root (`root`) and add `error_page 404 /404.html;` in the `server` block.

### Redirects

If you defined **redirects** (chapter [The site](06-the-site.md)), the static site already contains a page at each old address that leads to a page of the site, and this page sends the visitor to the new one. A redirect to an outside address only exists in the host's configuration. For a real **301 redirect**, the one Google understands best, the host reads a configuration file. The static site already contains two of them, at its root:

| Hosting | File | What to do |
|---|---|---|
| Apache (most shared hosts) | `.htaccess` | Nothing, if it is uploaded with the rest |
| Netlify, Cloudflare Pages | `_redirects` | Nothing |
| nginx | `nginx.conf`, in the **Astro sources** (`redirects/` folder) | Directives to include in the `server` block |

## Updating the site

**With Publish (SFTP)**, publish again: only what changed is sent; tick the deletion if pages were removed. **By hand**, change the project in the Studio, download it again, then **replace** all the online files with those of the new ZIP. Delete the old content first: otherwise, a page deleted or renamed in the Studio would stay reachable online.

## Delivering to the client or a developer

- **The static site** is enough for a client who only wants to host it.
- **The Astro sources** let any developer take the site over without the Studio. Their `README.md` file explains how to build them (Node.js, `npm ci`, `npm run build`), how they are organized, and lists the pages, the design system tokens and the media.

Once a developer has changed the sources by hand, they cannot be imported back into the Studio: decide at that point who evolves the site, the Studio or the code.

No secret and no link to the Studio appears in the exported files.

## Backing up and transferring a project

The export produces a site; it does not let you reopen the project in the Studio. For that, two other commands of the **⋯** menu:

- **Export archive (site and media)**: a single file that contains the whole project. It is imported again from the Projects screen (**Import (archive or JSON)…**), in this Studio or another one: a backup before a big change, a transfer, archiving a delivered site;
- **Export JSON**: the structure of the site alone, without the media.
