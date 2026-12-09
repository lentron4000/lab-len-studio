// In development, the lab around an experiment as the live site has it: its navigation
// (/projects/index.json, as the lab's build writes it), and the other experiments, served from the
// lab's last full build (out/; `node scripts/build-lab.mjs` from the repo root makes it).
//
// A Vite plugin: labDevServer('sound-toys/01') in that experiment's vite.config.

import { existsSync, readFileSync, statSync } from 'node:fs';
import { dirname, extname, join, normalize } from 'node:path';
import { findProjects, labManifest } from './lab-manifest.mjs';

const ROOT = new URL('..', import.meta.url).pathname;
const OUT = join(ROOT, 'out');
export const TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript',
  '.css': 'text/css',
  '.json': 'application/json',
  '.map': 'application/json',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.webp': 'image/webp',
  '.woff2': 'font/woff2',
};

const FONTS = 'https://len.studio/fonts/';
/** @type {Map<string, Promise<{ type: string, body: Buffer } | null>>} */
const fonts = new Map();

/**
 * The studio's font, passed through from len.studio as the live site does (netlify.toml): it isn't in
 * this repo. Fetched once per file, then kept for as long as the server runs.
 * @param {string} name the file's name, e.g. TWKEverettMono-Regular.woff2
 */
export async function serveFont(name, res) {
  if (!/^[\w.-]+$/.test(name)) {
    res.statusCode = 404;
    return res.end();
  }
  if (!fonts.has(name)) {
    fonts.set(
      name,
      fetch(FONTS + name)
        .then(async (r) =>
          r.ok ? { type: r.headers.get('content-type') ?? 'font/woff2', body: Buffer.from(await r.arrayBuffer()) } : null,
        )
        .catch(() => null),
    );
  }
  const font = await fonts.get(name);
  if (!font) {
    fonts.delete(name); // (to try again next time: offline, say)
    res.statusCode = 404;
    return res.end();
  }
  res.setHeader('Content-Type', font.type);
  res.end(font.body);
}

/**
 * The page with the styles its script imports (directly, as `import './x.css'`) in it, in that order, at
 * the end of its head, as Vite will add them; and a script after its own to take them out again.
 * @param {string} html
 * @param {string | undefined} root the experiment's folder
 * @param {string} [base] where it's served (its script's address may start with it, or not yet)
 */
function firstStyles(html, root, base = '/') {
  const src = html.match(/<script type="module" src="([^"]+\.ts)"/)?.[1];
  if (!root || !src) return html;
  const entry = (src.startsWith(base) ? src.slice(base.length) : src).replace(/^\.?\//, '');
  const main = join(root, entry);
  if (!existsSync(main)) return html;
  const sheets = [...readFileSync(main, 'utf8').matchAll(/^import '([^']+\.css)';/gm)]
    .map((m) => join(dirname(main), m[1]))
    .filter((file) => existsSync(file))
    .map((file) => `<style data-lab-first>\n${readFileSync(file, 'utf8')}</style>`);
  if (sheets.length === 0) return html;
  return html
    .replace('</head>', `${sheets.join('\n')}\n</head>`)
    .replace(
      '</body>',
      `<script type="module">for (const s of document.querySelectorAll('style[data-lab-first]')) s.remove();</script>\n</body>`,
    );
}

/** @param {string} here this experiment's path (it's served by Vite itself, as usual) */
export function labDevServer(here) {
  return {
    name: 'lab-dev-server',
    apply: 'serve',
    // In development, the styles a page's script imports (the lab's nav and controls, say) come in only
    // once it's run (Vite adds them from it), so the browser would first paint the page without them: its
    // hidden nav and notes as plain text, top left, on the way in. So they're in the page from the start
    // too, and taken out once the script's run and added its own (which hot updates replace). Built,
    // they're stylesheets, there from the first paint anyway.
    transformIndexHtml: (html, ctx) => firstStyles(html, ctx.server?.config.root, ctx.server?.config.base),
    configureServer(server) {
      server.middlewares.use('/projects/index.json', (_req, res) => {
        res.setHeader('Content-Type', 'application/json');
        // (Every project, in progress too: in development, the nav lists them all.)
        res.end(JSON.stringify(labManifest(ROOT, { all: true })));
      });
      server.middlewares.use('/fonts', (req, res) => {
        void serveFont(decodeURIComponent((req.url ?? '').split('?')[0].replace(/^\//, '')), res);
      });
      server.middlewares.use((req, res, next) => {
        const url = req.url ?? '/';
        const path = decodeURIComponent(url.split('?')[0]);
        // (Hidden ones too: they're not listed, but they're there.)
        const others = findProjects(ROOT);
        const project = others.find(
          (p) => p.path !== here && (path === `/${p.path}` || path.startsWith(`/${p.path}/`)),
        );
        if (!project) return next();
        if (path === `/${project.path}`) {
          res.statusCode = 302;
          res.setHeader(
            'Location',
            `/${project.path}/${url.includes('?') ? url.slice(url.indexOf('?')) : ''}`,
          );
          return res.end();
        }
        let file = normalize(join(OUT, path));
        if (!file.startsWith(OUT)) return next();
        if (existsSync(file) && statSync(file).isDirectory()) file = join(file, 'index.html');
        if (!existsSync(file)) {
          res.statusCode = 404;
          res.setHeader('Content-Type', 'text/html; charset=utf-8');
          return res.end(
            `<body style="font:14px/1.5 system-ui;background:#0b0b0c;color:#f2f2f0;padding:40px">` +
              `<p><b>${project.path}</b> isn't built yet.</p>` +
              `<p>From the repo root, run <code>node scripts/build-lab.mjs</code>, then come back.</p></body>`,
          );
        }
        res.setHeader('Content-Type', TYPES[extname(file)] ?? 'application/octet-stream');
        res.end(readFileSync(file));
      });
    },
  };
}
