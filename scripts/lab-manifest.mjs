// The lab's projects, as the build and each project's navigation see them.
//
// A project is any folder, one or two levels down, whose package.json has a "lab" entry:
//   { "title": "…", "summary": "…", "variations": [{ "title": "…", "href": "?m=…" }], "hidden": true }
// ("variations" is optional: the ways into it, each a query or path relative to the project's URL.
// "hidden" is optional too: built and served at its URL, but not listed, so only those given it find it.
// "codename" is optional: an internal reference name. It never reaches the site; only "title" is shown.)

import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join, relative } from 'node:path';

const SKIP = new Set(['node_modules', 'out', 'scripts', 'dist']);

/** Folders one or two levels down with a package.json that has a "lab" entry, sorted by path. */
export function findProjects(root) {
  const projects = [];
  const visit = (dir, depth) => {
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      if (!entry.isDirectory() || entry.name.startsWith('.') || SKIP.has(entry.name)) continue;
      const path = join(dir, entry.name);
      const pkgPath = join(path, 'package.json');
      if (existsSync(pkgPath)) {
        const pkg = JSON.parse(readFileSync(pkgPath, 'utf8'));
        if (pkg.lab) projects.push({ dir: path, path: relative(root, path), ...pkg.lab });
      } else if (depth < 2) {
        visit(path, depth + 1);
      }
    }
  };
  visit(root, 1);
  return projects.sort((a, b) => a.path.localeCompare(b.path));
}

/** A folder name as a heading: "sound-toys" → "Sound Toys". */
export const label = (folder) => folder.replace(/-/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase());

/**
 * What the projects' navigation reads (served at /projects/index.json): the landing project, and the
 * projects in groups by their top folder, each with its URL path, title, summary and variations.
 * Only published ones, unless `all` (in development, locally: every project, in progress too).
 * @param {string} root
 * @param {{ all?: boolean }} [options]
 */
export function labManifest(root, { all = false } = {}) {
  const { current } = JSON.parse(readFileSync(join(root, 'lab.json'), 'utf8'));
  const projects = findProjects(root).filter((p) => all || !p.hidden);
  const groups = Map.groupBy(projects, (p) => p.path.split('/')[0]);
  return {
    current,
    groups: [...groups].map(([folder, items]) => ({
      name: label(folder),
      projects: items.map(({ path, title, summary, variations }) => ({
        path,
        title,
        summary: summary ?? '',
        variations: variations ?? [],
      })),
    })),
  };
}

/**
 * The lab's logo (shared/len-lab.svg), inline, in the colour of the text around it, labelled for screen readers.
 * @param {string} root the repo root
 * @param {string} [name] what it's read out as
 */
export function labLogo(root, name = 'Len Lab') {
  return readFileSync(join(root, 'shared', 'len-lab.svg'), 'utf8')
    .trim()
    .replace(/ width="\d+" height="\d+"/, '')
    .replace('<svg ', `<svg class="logo" role="img" aria-label="${name}" `)
    .replace(/fill="white"/g, 'fill="currentColor"');
}
