// A dashboard of every project in the lab, for development only: never built into out/ or deployed.
//
// Lists each project, hidden ones included, with its codename, where it stands (a green light if it's
// published, i.e. listed on the site; orange if it's in progress, i.e. hidden; on the front page, last built, uncommitted changes, last commit) and links: the live site, the local
// build, its variations, and the command to run it in development on its own.
//
// It's also the lab in development, hot: every project at /<its path>/ runs from its source through its own
// Vite (in this one server, started the first time it's asked for), so an edit shows at once, CSS and the
// shared nav included. The lab's last full build (out/) is at /build/<its path>/, and the rest of out/
// (the projects page) where the live site has it. This page reloads itself when the lab changes.
//
// Usage: node scripts/lab-dashboard.mjs [port]     (from anywhere; default port 4100)

import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync, statSync, watch } from 'node:fs';
import { createServer } from 'node:http';
import { extname, join, normalize } from 'node:path';
import { pathToFileURL } from 'node:url';
import { serveFont, TYPES } from './lab-dev.mjs';
import { findProjects, label, labLogo, labManifest } from './lab-manifest.mjs';

const ROOT = new URL('..', import.meta.url).pathname;
const OUT = join(ROOT, 'out');
const LIVE = 'https://lab.len.studio';
const PORT = Number(process.argv[2] ?? 4100);

/** @type {import('node:http').Server} */
let http;

/** @type {Map<string, Promise<import('vite').ViteDevServer | null>>} each project's Vite, by its path */
const vites = new Map();

/**
 * A project's Vite, in development: from its own node_modules and vite.config, at /<its path>/, its hot
 * updates over this server's socket. Started the first time it's asked for; null if it can't be (no
 * node_modules: `npm install` in it), when its last build stands in.
 * @param {{ path: string }} p
 */
function vite(p) {
  if (!vites.has(p.path)) {
    const dir = join(ROOT, p.path);
    const entry = join(dir, 'node_modules', 'vite', 'dist', 'node', 'index.js');
    vites.set(
      p.path,
      !existsSync(entry)
        ? Promise.resolve(null)
        : import(pathToFileURL(entry).href)
            .then(({ createServer: createVite }) =>
              createVite({
                root: dir,
                base: `/${p.path}/`,
                clearScreen: false,
                server: { middlewareMode: true, hmr: { server: http }, fs: { allow: [ROOT] } },
              }),
            )
            .then((server) => {
              console.log(`  hot: /${p.path}/`);
              // (The nav reads the lab's list: when it changes, reload, as for an edit to the page.)
              server.watcher.add(LAB_FILES());
              server.watcher.on('change', (file) => {
                if (LAB_FILES().includes(file)) server.ws.send({ type: 'full-reload' });
              });
              return server;
            })
            .catch((e) => {
              console.error(`  ${p.path}: Vite didn't start, serving its last build.`, e);
              return null;
            }),
    );
  }
  return vites.get(p.path);
}

/** What the lab's list is made from: lab.json and every project's package.json. */
const LAB_FILES = () => [join(ROOT, 'lab.json'), ...findProjects(ROOT).map((p) => join(ROOT, p.path, 'package.json'))];

/** This page's open tabs, told when the lab changes (a project, the list, a build) so they reload. */
const tabs = new Set();
let soon;
const changed = () => {
  clearTimeout(soon);
  soon = setTimeout(() => tabs.forEach((res) => res.write('data: reload\n\n')), 300);
};
for (const file of LAB_FILES()) watch(file, changed);
if (existsSync(OUT)) watch(OUT, { recursive: true }, changed);

const escape = (s) =>
  String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);

const git = (...args) => {
  try {
    return execFileSync('git', args, { cwd: ROOT, encoding: 'utf8' }).trim();
  } catch {
    return '';
  }
};

const ago = (ms) => {
  const min = Math.round((Date.now() - ms) / 60000);
  if (min < 60) return `${min} min ago`;
  const h = Math.round(min / 60);
  if (h < 48) return `${h} h ago`;
  return `${Math.round(h / 24)} days ago`;
};

function card(p, current) {
  const built = join(OUT, p.path, 'index.html');
  const builtAt = existsSync(built) ? statSync(built).mtimeMs : null;
  const changed = git('status', '--porcelain', '--', p.path).split('\n').filter(Boolean).length;
  const lastCommit = git('log', '-1', '--format=%cs', '--', p.path);
  const tags = [
    p.path === current && '<span class="tag on">front page</span>',
    changed && `<span class="tag warn">${changed} uncommitted</span>`,
  ].filter(Boolean);
  const variations = (p.variations ?? [])
    .filter((v) => v.href)
    .map((v) => `<a href="${escape(`${LIVE}/${p.path}/${v.href}`)}">${escape(v.title)}</a>`);
  const dev = `cd ${p.path} && npm run dev`;
  return `<li class="card">
        <div class="head">
          ${p.hidden
            ? '<span class="light wip" title="In progress: built, but not listed"></span>'
            : '<span class="light pub" title="Published: listed on the site"></span>'}
          <a class="title" href="${LIVE}/${p.path}/">${escape(p.title)}</a>
          ${p.codename ? `<span class="codename">${escape(p.codename)}</span>` : ''}
        </div>
        <p>${escape(p.summary ?? '')}</p>
        <div class="tags"><span class="state ${p.hidden ? 'wip' : 'pub'}">${p.hidden ? 'In progress' : 'Published'}</span>${tags.join('')}</div>
        <dl>
          <dt>Path</dt><dd>/${escape(p.path)}/</dd>
          <dt>Built</dt><dd>${builtAt ? ago(builtAt) : 'not yet'}</dd>
          <dt>Committed</dt><dd>${lastCommit || 'never'}</dd>
        </dl>
        <div class="links">
          <a href="${LIVE}/${p.path}/">Live</a>
          <a href="/${p.path}/" title="From its source, hot">Local</a>
          ${builtAt ? `<a href="/build/${p.path}/">Local build</a>` : '<span class="off">Local build</span>'}
          ${variations.join('\n          ')}
        </div>
        <button class="cmd" data-cmd="${escape(dev)}" title="Copy">${escape(dev)}</button>
      </li>`;
}

function dashboard() {
  const { current } = JSON.parse(readFileSync(join(ROOT, 'lab.json'), 'utf8'));
  const projects = findProjects(ROOT);
  const groups = Map.groupBy(projects, (p) => p.path.split('/')[0]);
  const sections = [...groups]
    .map(
      ([folder, items]) => `<section>
      <h2>${escape(label(folder))}</h2>
      <ul>
      ${items.map((p) => card(p, current)).join('\n      ')}
      </ul>
    </section>`,
    )
    .join('\n    ');
  const hidden = projects.filter((p) => p.hidden).length;
  const branch = git('branch', '--show-current');
  return `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <title>Lab dashboard</title>
  <style>
${readFileSync(join(ROOT, 'shared', 'fonts.css'), 'utf8')}
    :root { color-scheme: light dark; --ink: #111214; --muted: #6c7078; --paper: #ffffff; --card: #f4f4f2;
      --line: #e2e2de; --on: #1f7a4d; --warn: #a15c00; }
    @media (prefers-color-scheme: dark) { :root { --ink: #eceae6; --muted: #8c8a86; --paper: #0b0b0c;
      --card: #161618; --line: #2a2a2d; --on: #5fd39a; --warn: #f0a94a; } }
    * { box-sizing: border-box; }
    body { margin: 0; padding: 40px 20px; background: var(--paper); color: var(--ink);
      font: 14px/1.5 'TWKEverettMono', ui-monospace, SFMono-Regular, Menlo, monospace; }
    main { max-width: 1100px; margin: 0 auto; }
    header { display: flex; flex-wrap: wrap; gap: 8px 24px; align-items: baseline; margin-bottom: 40px; }
    h1 { margin: 0; line-height: 0; }
    .logo { height: 15px; width: auto; }
    header span { color: var(--muted); }
    header a { margin-left: auto; }
    h2 { font-size: 12px; font-weight: 500; letter-spacing: 0.2em; text-transform: uppercase; color: var(--muted);
      margin: 0 0 12px; }
    section { margin-bottom: 36px; }
    ul { list-style: none; margin: 0; padding: 0; display: grid; gap: 12px;
      grid-template-columns: repeat(auto-fill, minmax(320px, 1fr)); }
    .card { background: var(--card); border: 1px solid var(--line); border-radius: 10px; padding: 16px;
      display: flex; flex-direction: column; gap: 10px; }
    .head { display: flex; gap: 10px; align-items: baseline; flex-wrap: wrap; }
    .title { font-weight: 600; font-size: 15px; }
    .codename { color: var(--muted); }
    p { margin: 0; color: var(--muted); }
    a { color: inherit; }
    .tags { display: flex; gap: 6px; flex-wrap: wrap; }
    .tag { font-size: 11px; letter-spacing: 0.05em; border: 1px solid var(--line); border-radius: 4px; padding: 1px 8px;
      color: var(--muted); }
    .light { width: 10px; height: 10px; border-radius: 50%; flex: none; align-self: center; }
    .light.pub { background: #2fbf71; box-shadow: 0 0 8px #2fbf71; }
    .light.wip { background: #f08c1a; box-shadow: 0 0 8px #f08c1a; }
    .state { font-size: 11px; letter-spacing: 0.05em; padding: 1px 4px 1px 0; }
    .state.pub { color: #2fbf71; }
    .state.wip { color: #f08c1a; }
    .tag.on { color: var(--on); border-color: currentColor; }
    .tag.warn { color: var(--warn); border-color: currentColor; }
    dl { display: grid; grid-template-columns: max-content 1fr; gap: 2px 12px; margin: 0; font-size: 12px; }
    dt { color: var(--muted); }
    dd { margin: 0; }
    .links { display: flex; gap: 14px; flex-wrap: wrap; margin-top: auto; }
    .off {color: var(--muted); text-decoration: line-through; }
    .cmd { font: inherit; font-size: 12px; text-align: left; color: var(--muted); background: var(--paper);
      border: 1px solid var(--line); border-radius: 6px; padding: 6px 8px; cursor: copy; }
    .cmd:hover { color: var(--ink); }
    .cmd.done::after { content: '  copied'; color: var(--on); }
  </style>
</head>
<body>
  <main>
    <header>
      <h1>${labLogo(ROOT)}</h1>
      <span>${projects.length - hidden} published · ${hidden} in progress · front page /${escape(current)}/${branch ? ` · on ${escape(branch)}` : ''}</span>
      <a href="${LIVE}/projects/">Public listing</a>
    </header>
    ${sections}
  </main>
  <script>
    new EventSource('/__lab-events').onmessage = () => location.reload();
    for (const b of document.querySelectorAll('.cmd')) b.addEventListener('click', async () => {
      await navigator.clipboard.writeText(b.dataset.cmd);
      b.classList.add('done');
      setTimeout(() => b.classList.remove('done'), 1200);
    });
  </script>
</body>
</html>
`;
}

http = createServer((req, res) => {
  const path = decodeURIComponent((req.url ?? '/').split('?')[0]);
  // The projects' nav, here: every project, in progress too (the live site lists only published ones).
  if (path === '/projects/index.json') {
    res.setHeader('Content-Type', TYPES['.json']);
    return res.end(JSON.stringify(labManifest(ROOT, { all: true })));
  }
  if (path.startsWith('/fonts/')) return void serveFont(path.slice('/fonts/'.length), res);
  if (path === '/') {
    res.setHeader('Content-Type', TYPES['.html']);
    return res.end(dashboard());
  }
  if (path === '/__lab-events') {
    res.writeHead(200, { 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-cache' });
    tabs.add(res);
    return void req.on('close', () => tabs.delete(res));
  }
  // A project, from its source, hot.
  const project = findProjects(ROOT).find((p) => path === `/${p.path}` || path.startsWith(`/${p.path}/`));
  if (project) {
    if (path === `/${project.path}`) {
      res.statusCode = 302;
      res.setHeader('Location', `${path}/${req.url.includes('?') ? req.url.slice(req.url.indexOf('?')) : ''}`);
      return res.end();
    }
    // (A built page's own files, from the build: it links them at /<its path>/assets/.)
    if (path.startsWith(`/${project.path}/assets/`) && existsSync(join(OUT, path))) return fromOut(path, req, res);
    return void vite(project).then((server) => {
      if (server) return server.middlewares(req, res);
      fromOut(path, req, res);
    });
  }
  // The lab's last full build, at /build/<its path>/.
  if (path === '/build' || path.startsWith('/build/')) return fromOut(path.slice('/build'.length) || '/', req, res, '/build');
  fromOut(path, req, res);
});

/** A file of the lab's last full build (out/), as the live site serves it. */
function fromOut(path, req, res, prefix = '') {
  let file = normalize(join(OUT, path));
  if (!file.startsWith(OUT)) file = '';
  if (file && existsSync(file) && statSync(file).isDirectory()) {
    if (!path.endsWith('/')) {
      res.statusCode = 302;
      res.setHeader('Location', prefix + path + '/' + (req.url.includes('?') ? req.url.slice(req.url.indexOf('?')) : ''));
      return res.end();
    }
    file = join(file, 'index.html');
  }
  if (!file || !existsSync(file)) {
    res.statusCode = 404;
    return res.end('Not in out/. Run node scripts/build-lab.mjs from the repo root.');
  }
  res.setHeader('Content-Type', TYPES[extname(file)] ?? 'application/octet-stream');
  res.end(readFileSync(file));
}

http.listen(PORT, '127.0.0.1', () => {
  console.log(`Lab dashboard: http://localhost:${PORT}/ (every project hot at /<its path>/)`);
});
