// Seeing the result (ADR-0033 §6, MC-08): the Studio preview, the same rendering as the canvas, in
// the Chromium-based browser installed on the machine, headless, with a temporary profile of its own
// (never the user's profile, cookies or extensions). It opens only the Studio's local pages and is
// closed after a few idle minutes. Launched only after the user allowed it (settings `browser`).
import { pagePath, type Site } from '@ns/core';
import { type Browser, chromium, type Page } from 'playwright-core';

/** Installed browsers tried in order (Playwright channels); the first found is used. */
const CHANNELS = [
  'chrome',
  'msedge',
  'chrome-beta',
  'msedge-beta',
  'chrome-dev',
  'msedge-dev',
  'chrome-canary',
  'msedge-canary',
];
const IDLE = 5 * 60_000;
export const MAX_HEIGHT = 6000;

export class NoBrowser extends Error {}

export type View = {
  /** Origin of this Studio server, seen from the machine (http://127.0.0.1:<port>). */
  base: string;
  site: Site;
  pageId: string;
  width: number;
  height: number;
};

export function createBrowser(options: { executablePath?: string | undefined } = {}) {
  let browser: Promise<Browser> | null = null;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let busy = 0;

  async function launch() {
    if (options.executablePath) return chromium.launch({ executablePath: options.executablePath });
    for (const channel of CHANNELS) {
      try {
        return await chromium.launch({ channel });
      } catch {
        // not installed: next channel
      }
    }
    throw new NoBrowser();
  }
  const close = () => {
    clearTimeout(timer);
    const current = browser;
    browser = null;
    void current?.then((b) => b.close()).catch(() => undefined);
  };
  const idle = () => {
    clearTimeout(timer);
    // unref: an idle browser never keeps the process alive.
    if (!busy) timer = setTimeout(close, IDLE).unref();
  };

  /** Opens the page of `view.site` in the preview, ready (fonts, images, no animation), and runs `work`. */
  async function withPage<T>(view: View, work: (page: Page) => Promise<T>): Promise<T> {
    busy++;
    clearTimeout(timer);
    try {
      if (!browser) {
        const launching: Promise<Browser> = launch().then(
          (b) => {
            // Chrome closed or crashed: the next call launches it again.
            b.on('disconnected', () => {
              if (browser === launching) browser = null;
            });
            return b;
          },
          (e: unknown) => {
            browser = null;
            throw e;
          },
        );
        browser = launching;
      }
      const context = await (await browser).newContext({
        viewport: { width: view.width, height: view.height },
        deviceScaleFactor: 1,
        // Entrance animations show their final state (the preview honors reduced motion).
        reducedMotion: 'reduce',
        serviceWorkers: 'block',
      });
      try {
        const projectId = view.site.id;
        // Nothing but the Studio's own pages and media; the site itself is the one given (saved, or
        // with a batch not applied yet), served in place of the API's.
        await context.route('**/*', (route) => {
          const url = new URL(route.request().url());
          if (url.origin !== view.base) return route.abort();
          if (url.pathname === `/api/projects/${projectId}`) return route.fulfill({ json: view.site });
          if (url.pathname.startsWith('/api/')) return route.abort();
          return route.continue();
        });
        const page = await context.newPage();
        const target = view.site.pages.find((p) => p.id === view.pageId);
        await page.goto(`${view.base}/preview.html#/${projectId}${pagePath(target?.slug ?? '')}`);
        await page.waitForFunction(
          () => (document.getElementById('ns-root')?.childElementCount ?? 0) > 0,
          null,
          {
            timeout: 15_000,
          },
        );
        await page.waitForLoadState('networkidle');
        await page.evaluate(async () => {
          await document.fonts.ready;
          await Promise.all(
            [...document.images].map((img) =>
              img.complete
                ? null
                : new Promise((done) => img.addEventListener('loadend', done, { once: true })),
            ),
          );
        });
        return await work(page);
      } finally {
        await context.close().catch(() => undefined);
      }
    } finally {
      busy--;
      idle();
    }
  }

  return { withPage, close };
}
export type BrowserPool = ReturnType<typeof createBrowser>;

/** Box, spacing and computed values of elements, in CSS pixels of the page (MC-08). */
export const measureScript = (ids: string[]) =>
  ids.map((id) => {
    const el = document.querySelector(`.ns-${CSS.escape(id)}`);
    if (!el) return { id, found: false };
    const r = el.getBoundingClientRect();
    const cs = getComputedStyle(el);
    const px = (v: string) => Math.round(Number.parseFloat(v) * 100) / 100;
    const round = (v: number) => Math.round(v * 100) / 100;
    const sides = (p: string) => ({
      top: px(cs.getPropertyValue(`${p}-top`)),
      right: px(cs.getPropertyValue(`${p}-right`)),
      bottom: px(cs.getPropertyValue(`${p}-bottom`)),
      left: px(cs.getPropertyValue(`${p}-left`)),
    });
    return {
      id,
      found: true,
      visible: cs.display !== 'none' && cs.visibility !== 'hidden' && r.width > 0 && r.height > 0,
      box: {
        x: round(r.left + scrollX),
        y: round(r.top + scrollY),
        width: round(r.width),
        height: round(r.height),
      },
      margin: sides('margin'),
      padding: sides('padding'),
      style: {
        display: cs.display,
        fontFamily: cs.fontFamily,
        fontSize: cs.fontSize,
        fontWeight: cs.fontWeight,
        lineHeight: cs.lineHeight,
        letterSpacing: cs.letterSpacing,
        textAlign: cs.textAlign,
        color: cs.color,
        backgroundColor: cs.backgroundColor,
        borderRadius: cs.borderRadius,
        gap: cs.gap,
      },
    };
  });
