/**
 * The sitemap's pairs and dates, for @astrojs/sitemap's `serialize` (astro.config.mjs).
 *
 * The plugin pairs a page with its other-locale twin only by the `/en` prefix, which is
 * wrong here: `/datensicherheit/` is `/en/security/`. So each item gets its `xhtml:link`
 * pair from the route table (src/i18n/paths.ts), and a `lastmod`: the last commit that
 * touched its view or its copy, when git is there (a local or CI build); the image build
 * has no git, and then the page carries no date rather than a wrong one.
 *
 * The blog is not here: its pages are rendered on request (ADR-0155), which the plugin does
 * not list, and src/pages/sitemap-blog.xml.ts is their sitemap.
 * No `priority`, no `changefreq`: search engines ignore both.
 */
import { execFileSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import { ROUTES, isUnlisted } from './src/i18n/paths.ts'

const ROOT = fileURLToPath(new URL('./', import.meta.url))

/**
 * The files a page in the route table is made of, for its date. Keys are route keys;
 * a page not listed here gets no date.
 */
const PAGE_SOURCES = {
  home: ['src/views/HomeView.astro', 'src/i18n/pages/home.ts'],
  firms: ['src/views/FirmsView.astro', 'src/i18n/pages/firms.ts'],
  buildingLaw: ['src/views/BuildingLawView.astro', 'src/i18n/pages/building-law.ts'],
  revisions: ['src/views/RevisionsView.astro', 'src/i18n/pages/revisions.ts'],
  buildingModel: ['src/views/BuildingModelView.astro', 'src/i18n/pages/building-model.ts'],
  buildingClass: ['src/views/BuildingClassView.astro', 'src/i18n/pages/building-class.ts', 'src/data/building-class.json'],
  guidelineEditions: ['src/views/GuidelineEditionsView.astro', 'src/i18n/pages/guideline-editions.ts', 'src/data/guideline-editions.json'],
  projectMail: ['src/views/ProjectMailView.astro', 'src/i18n/pages/project-mail.ts'],
  changelog: ['src/views/ChangelogView.astro', 'src/i18n/pages/changelog.ts'],
  security: ['src/views/SecurityView.astro', 'src/i18n/pages/security.ts'],
  contact: ['src/views/ContactView.astro', 'src/i18n/pages/contact.ts'],
  imprint: ['src/views/ImprintView.astro', 'src/i18n/pages/imprint.ts'],
  privacy: ['src/views/PrivacyView.astro', 'src/i18n/pages/privacy.ts'],
  demo: ['src/views/DemoView.astro', 'src/i18n/pages/demo.ts'],
}

/** The date of the last commit touching `files`, or undefined without git. */
function lastCommitDate(files) {
  try {
    const out = execFileSync('git', ['log', '-1', '--format=%cI', '--', ...files], { cwd: ROOT, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] })
    return out.trim() || undefined
  } catch {
    return undefined
  }
}

/** path -> { pair: { de, en } | undefined, lastmod: ISO string | undefined } */
function pageTable() {
  const table = new Map()
  for (const [key, route] of Object.entries(ROUTES)) {
    const lastmod = PAGE_SOURCES[key] && lastCommitDate(PAGE_SOURCES[key])
    for (const locale of ['de', 'en']) table.set(route[locale], { pair: route, lastmod })
  }
  return table
}

let table

/** @astrojs/sitemap `serialize`: sets the locale pair and the date where they are known. */
export function serializeSitemapItem(item) {
  table ??= pageTable()
  const url = new URL(item.url)
  const row = table.get(url.pathname)
  if (!row) return item
  if (row.pair) {
    item.links = [
      { url: new URL(row.pair.de, url).href, lang: 'de' },
      { url: new URL(row.pair.en, url).href, lang: 'en' },
    ]
  } else {
    delete item.links
  }
  if (row.lastmod) item.lastmod = row.lastmod
  return item
}

/** @astrojs/sitemap `filter`: no error page, nothing that only redirects, and no unlisted page (paths.ts). */
export function sitemapFilter(page) {
  const { pathname } = new URL(page)
  return !/\/(404|500|sign-in)(\/|$)/.test(pathname) && !isUnlisted(pathname)
}
