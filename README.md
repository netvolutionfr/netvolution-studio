# Netvolution Studio

**A desktop application for designers to build professional showcase websites visually, and deliver them as fast, secure, standalone sites.**

**Download:** [macOS](https://github.com/netvolutionfr/netvolution-studio/releases/latest/download/Netvolution-Studio_darwin_aarch64.dmg) · [Windows](https://github.com/netvolutionfr/netvolution-studio/releases/latest/download/Netvolution-Studio_windows_x64-setup.exe) · [Linux](https://github.com/netvolutionfr/netvolution-studio/releases/latest/download/Netvolution-Studio_linux_amd64.AppImage) · [User guide](docs/guide/index.md) ([français](docs/guide/fr/index.md)) · Free and open source (Apache-2.0)

![The Studio editing the Studio Orbe template: pages, component library and layers on the left, the page in the canvas, the inspector on the right](docs/images/studio.png)

## The need

A showcase website (an agency, a studio, a craftsman, a small company) is usually built with WordPress and a page builder, or with a hosted site builder. Both work, and both cost more over time than they seem at first:

- **WordPress** needs a server, a database, plugins and their updates. The back office stays exposed on the Internet, and the pages are rebuilt on each visit.
- **Hosted builders** keep the site on their platform: a subscription for as long as the site lives, and no files of your own to take elsewhere.

Netvolution Studio keeps the comfort of a page builder and removes the rest. You compose the pages with the mouse; the Studio produces **plain static files**: HTML, CSS and optimized images. They go online on any host, and nothing of the Studio stays behind them.

## Who it is for

- **Graphic and web designers** who create showcase websites for their clients and want to control the result to the pixel, without writing code.
- **Small agencies and freelancers** who deliver sites that must stay fast, secure and cheap to host for years.
- **Developers** who take a site over: the export is a standard, documented [Astro](https://astro.build) project.

It is not meant for online shops, blogs with many authors or web applications.

## Why use it

- **Visual and precise.** Drag and drop, layers, an inspector for every setting, a design system (colors, typography, spacing) shared by the whole site, desktop, tablet and mobile settings, undo and redo.
- **The real rendering, on your own phone.** Scan a QR code: the site opens on your phone or tablet, on the same Wi-Fi, and follows each change as you make it, saved or not ([ADR-0027](docs/architecture/adr/ADR-0027-device-preview-on-the-local-network.md)).
- **Fast and secure sites.** Pre-rendered pages, no database, no back office online, JavaScript only where a component needs it. There is nothing to patch on the published site.
- **Yours, everywhere.** Projects stay on your computer. The site goes to any host: shared hosting over FTP, Netlify, Cloudflare Pages, your own server. No subscription, no lock-in.
- **A complete showcase site.** Pages and menus, shared header and footer, media library, SEO and redirects, reusable sections and components, site templates, accessible animations, rich text, gallery, marquee, carousel, contact form, controlled custom CSS.
- **Content collections.** Products, projects, events: entries typed in forms, shown by lists (sorted, filtered, paginated) and by a page per entry, all designed once; still a static site, the entries read at build time ([ADR-0032](docs/architecture/adr/ADR-0032-content-collections.md)).
- **Driven by your own AI agent.** Connect Claude Code, Codex or any MCP client to the Studio on your computer, and let it build and adjust your sites with you: it works through the same operations as the interface, looks at the pages and measures them to the pixel at any screen width, every change shows live in the canvas and is undone in one step, removals wait for your approval ([guide](docs/guide/13-ai-agents.md), [ADR-0033](docs/architecture/adr/ADR-0033-mcp-server.md)).
- **AI assistance under control** (optional, web version for now): the assistant proposes changes, which you preview and approve before anything is applied.
- **English and French** interface; the content the Studio writes into a site follows the site's language.

<p align="center">
  <img src="docs/images/device-preview.png" alt="The Preview on a phone dialog in the Studio, with a QR code to scan" width="68%">
  &nbsp;
  <img src="docs/images/phone-preview.png" alt="The same site, Studio Orbe, displayed on a phone" width="24%">
</p>

## Download and install

The links below always download the latest version (all versions: [releases page](https://github.com/netvolutionfr/netvolution-studio/releases)).

| System | Download | First launch |
|---|---|---|
| macOS (Apple Silicon) | [**Netvolution Studio for macOS**](https://github.com/netvolutionfr/netvolution-studio/releases/latest/download/Netvolution-Studio_darwin_aarch64.dmg) (`.dmg`) | Drag **Netvolution Studio** into **Applications**. The application is signed and notarized by Apple. |
| Windows (x64) | [**Netvolution Studio for Windows**](https://github.com/netvolutionfr/netvolution-studio/releases/latest/download/Netvolution-Studio_windows_x64-setup.exe) (`.exe`), or the [`.msi`](https://github.com/netvolutionfr/netvolution-studio/releases/latest/download/Netvolution-Studio_windows_x64.msi) | Not signed yet: on "Windows protected your PC", click **More info**, then **Run anyway**. |
| Linux (x64) | [**`.AppImage`**](https://github.com/netvolutionfr/netvolution-studio/releases/latest/download/Netvolution-Studio_linux_amd64.AppImage) · [`.deb`](https://github.com/netvolutionfr/netvolution-studio/releases/latest/download/Netvolution-Studio_linux_amd64.deb) · [`.rpm`](https://github.com/netvolutionfr/netvolution-studio/releases/latest/download/Netvolution-Studio_linux_x86_64.rpm) | Make the `.AppImage` executable and open it, or install the `.deb` / `.rpm`. |

The [user guide](docs/guide/01-getting-started.md) then walks you through a first site in 20 minutes. Exporting the Astro sources works as is; building the ready-to-host static site also needs [Node.js](https://nodejs.org) installed. Known limits of this first version: [docs/limitations.md](docs/limitations.md). How the application is built: [ADR-0028](docs/architecture/adr/ADR-0028-desktop-application.md) and [desktop/README.md](desktop/README.md).

## Web version (self-hosted)

The same Studio also runs as a web application, for a team that prefers one shared instance on a server. It is the way to use the AI assistant today. It is meant for technical users: it is installed from the sources or with Docker.

### Trying it from the sources

Requirements: Node.js 26 LTS (or 24 LTS) and npm 11.

```sh
git clone https://github.com/netvolutionfr/netvolution-studio.git
cd netvolution-studio
npm ci
npm run dev        # http://127.0.0.1:5173/
```

Projects are saved in `data/projects/`, exports in `exports/`. To enable the AI assistant, copy `.env.example` to `.env` and fill in the provider and its key.

### Installing it on a machine or server

The production Studio is a single Node process: the compiled application and its API on one port, with the data in a folder.

> **The Studio has no authentication.** Anyone who reaches its port has full rights over the projects. Keep it listening on `127.0.0.1` and, for remote access, put it behind a proxy that provides HTTPS and proven authentication (nginx password, Authelia, Cloudflare Access…).

#### With Docker (recommended)

```sh
docker build -t netvolution-studio .
docker run -d --name netvolution-studio --restart unless-stopped \
  -p 127.0.0.1:8080:8080 \
  -v "$PWD/data:/data" \
  --env-file .env \
  netvolution-studio
```

The Studio is at http://127.0.0.1:8080/. The `data/` folder holds the projects, media, templates and exports: that is what to back up. The container runs as the `node` user (uid 1000): the folder must belong to it. Remove `--env-file .env` if you do not use the AI assistant.

#### Without Docker

```sh
npm ci
npm run build -w @ns/studio
NS_DATA_DIR=/path/to/data node --env-file-if-exists=.env apps/studio/server.ts
```

| Variable | Role | Default |
|---|---|---|
| `HOST` | Listening address | `127.0.0.1` |
| `PORT` | Port | `8080` |
| `NS_DATA_DIR` | Projects, media, templates, AI log | `data/` in the repository |
| `NS_EXPORTS_DIR` | Generated exports | `<NS_DATA_DIR>/exports` |
| `NS_ALLOWED_HOSTS` | Extra host names accepted in the `Host` header, comma-separated (the reverse proxy's public name) | `localhost`, `127.0.0.1`, `[::1]` only |
| `NS_AI_*`, `ANTHROPIC_API_KEY`, `OPENAI_API_KEY` | AI assistant | disabled (see `.env.example`) |

#### On a server

Run the Studio as above, on `127.0.0.1`, then expose it through a reverse proxy. nginx example:

```nginx
server {
    listen 443 ssl;
    server_name studio.example.org;
    # ssl_certificate … (Let's Encrypt)

    auth_basic "Netvolution Studio";
    auth_basic_user_file /etc/nginx/htpasswd/studio;   # one user per person (bcrypt)
    client_max_body_size 200m;                          # project archive imports

    location / {
        proxy_pass http://127.0.0.1:8080;
        proxy_set_header Host $host;
        proxy_set_header X-Forwarded-Proto $scheme;
        proxy_read_timeout 600s;                        # static site build
    }
}
```

- Set `NS_ALLOWED_HOSTS=studio.example.org`: any other `Host` is refused (protection against DNS rebinding), so the proxy must forward `Host` as above.
- With Docker, keep the published port on `127.0.0.1`: Docker publishes its ports bypassing most firewalls.
- Building the static site runs `npm ci` in the export: the server must reach the npm registry.
- One user at a time per project: a concurrent save is refused, not merged.
- Automatic deployment from GitHub (GHCR image, SSH, approval on a version tag): see [deploy/README.md](deploy/README.md) and [ADR-0015](docs/architecture/adr/ADR-0015-docker-hosting.md).

## Working with an AI agent

The Studio is also a tool for AI agents. In the desktop application, open **AI agents** on the projects screen, allow the connection, restart once, then click **Connect** next to Claude Code or Codex: the Studio adds itself to the agent's settings with a new key, and you restart the agent. Any other MCP client gets an access key and a configuration to copy, for example:

```sh
claude mcp add --transport http netvolution-studio http://127.0.0.1:47320/mcp --header "Authorization: Bearer nsk_…"
```

Then ask: "In Netvolution Studio, add a Testimonials page in the style of the home page and link it in the main menu." The agent uses your own subscription and model; the Studio sends nothing to anyone. Each key is limited to its projects and its access (read only, content, design, full), changes appear live and are undone with ⌘Z, removals wait for your approval, and nothing is ever published by an agent. Details: [guide, chapter 13](docs/guide/13-ai-agents.md).

## Putting an exported site online

The Studio does not publish the site itself: it exports files, which you upload to any host. Nothing runs on the server and no link to the Studio remains. The details, for designers, are in the guide's [publishing chapter](docs/guide/12-publish-and-deliver.md).

1. **Download**: in the Studio, **⋯** menu > **Download the site (ZIP)…**, then **Prepare the ZIP** and **Download the ZIP**. Fix the blocking errors of the checks before export first. (**Export for a developer (Astro sources)…** gives the source code instead.)
2. **Extract** the ZIP. It contains the site ready to serve: HTML, CSS, images, `sitemap.xml`, `robots.txt`, `404.html`, and the redirects (`.htaccess`, `_redirects`).
3. **Upload the content** of the static folder (the files, not the folder) **to the root** of a domain or subdomain, not into a subfolder:

| Hosting | Upload | 404 page |
|---|---|---|
| Shared hosting (Apache) | FTP/SFTP into `www`, `public_html` or `htdocs` | Automatic (`.htaccess` included) |
| Netlify | Drop the ZIP on Netlify Drop | Automatic |
| Cloudflare Pages | Drag the extracted folder into the deployment interface | Automatic |
| nginx | Copy into the site's `root` | `error_page 404 /404.html;` |
| Any static file server | Copy the files | Depends on the server |

4. **Redirects**: Apache (`.htaccess`) and Netlify or Cloudflare Pages (`_redirects`) read the files included in the ZIP; for nginx, add `redirects/nginx.conf` of the **Astro sources**.
5. **Update**: export again, then replace **all** the online files, after deleting the old content (otherwise a deleted page would stay reachable).

The **Astro sources** archive is for a developer who wants to take the site over without the Studio: `npm ci && npm run build` produces the same site in `dist/`. Its `README.md` describes the pages, the tokens and the media. Once edited by hand, these sources cannot be imported back into the Studio.

A document can also be exported from the command line:

```sh
npm run export -- fixtures/grid.json ../site-grid
cd ../site-grid && npm ci && npm run build      # static site in dist/
```

## How it works

- **Versioned JSON document** as the source of truth, independent of React, Astro and any CMS.
- **Faithful rendering**: the editor preview and the export use the same components and the same stylesheet; the difference is measured automatically.
- **Static sites by default**: pre-rendered HTML, no JavaScript shipped without need, no back office exposed with the site.
- **Security by design**: validated documents, typed styles, no arbitrary HTML or JavaScript; custom CSS is parsed and republished by the Studio, never inserted as typed (ADR-0023).
- **Reversibility**: the export is a standard Astro project, which builds without the Studio, and projects export as archives.

Tatsu (a WordPress page builder) is an ergonomic reference only; none of its code is reused or versioned.

### Project status

The three planned milestones are delivered and validated (10/30/2026): visual editor of a page, complete showcase site, then creativity and productivity (reuse, animations, AI). Changes followed (ADR-0017 to ADR-0026), then the desktop application and the device preview (ADR-0027, ADR-0028). Known limitations: [docs/limitations.md](docs/limitations.md).

In progress: the Editor mode ([ADR-0031](docs/architecture/adr/ADR-0031-editor-mode.md)).

Out of the current scope: accounts and roles in the Studio, real-time collaboration, editorial administration for the client, e-commerce, WordPress migration.

## Development

```sh
npm run check              # typecheck + lint + unit tests (documentation links included)
npm run test:fidelity      # fidelity bench preview ↔ export; report in test-results/
npm run test:e2e           # end-to-end checks of the shell
npm run demo               # milestone 1 demonstration (page edited, exported)
npm run demo:site          # milestone 2 demonstration (five-page showcase site)
npm run demo:creative      # milestone 3 demonstration (simulated AI)
npm run demo:catalog       # content collections demonstration (catalog, pagination, detail pages)
npm run measure:content    # build time of a site of 500 entries with pictures
npm run templates:check    # creates, exports, builds and checks each site template
npm run guide:screenshots  # replays the guide's tutorial and regenerates its screenshots
npm run fonts:catalog      # regenerates the catalog of free fonts (ADR-0018)
npm run templates:build    # regenerates the templates written in code (templates/*.ts), in every language
npm run dev -w @ns/guide   # user guide alone, on http://127.0.0.1:4321/guide/
```

The fidelity bench and the end-to-end tests need `npx playwright install chromium-headless-shell` once. The CI tests Node 26 and 24. To contribute, see [CONTRIBUTING.md](CONTRIBUTING.md).

```text
apps/studio/            web application (Vite + React): shell, canvas, preview; server.ts for production
apps/guide/             user guide (Astro Starlight); sources in docs/guide/
packages/core/          document model, validation, registry, styles and CSS, protocol, i18n — no React
packages/components/    components: schemas and pure React views, shared by preview and export
packages/export-astro/  generator of a standalone Astro project, template with lockfile, CLI
templates/              built-in site templates, and their translations
fonts/                  catalog of free fonts, with their licenses
fixtures/               reference documents (starter pages, fidelity bench)
tests/                  fidelity bench, end-to-end scenarios (Playwright), documentation checks
deploy/                 automated deployment (GitHub Actions, Docker, nginx)
desktop/                desktop application (Tauri): shell, staging of the server, bundled Node
docs/                   guide, specifications, architecture, ADRs and history
prototypes/             throwaway prototypes
```

## Documentation

- [User guide](docs/guide/index.md) ([French](docs/guide/fr/index.md)) · [Known limitations](docs/limitations.md)
- Specifications: [Foundations](docs/specifications/00-foundations.md) · [Milestone 1](docs/specifications/01-visual-editor.md) · [Milestone 2](docs/specifications/02-site-builder.md) · [Milestone 3](docs/specifications/03-creative-studio.md)
- [Architecture decisions (ADRs)](docs/architecture/adr/) · [Studio design system](docs/ui/README.md)
- [History](docs/history/README.md): milestone reports, architecture studies and research (French)

## License

[Apache License 2.0](LICENSE) — see also [NOTICE](NOTICE). The fonts of `fonts/files/` each keep their license (SIL OFL 1.1, or Apache 2.0 for Roboto), whose text is in `fonts/licenses/`. The license does not grant the right to use the name "Netvolution".

To report a security vulnerability, see [SECURITY.md](SECURITY.md).
