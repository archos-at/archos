import rss from '@astrojs/rss';
import changelog from '../data/changelog.json';
import copy from '../i18n/pages/changelog';
import { localePath, type Locale } from '../i18n/paths';
import identity, { withName } from './identity';

export interface Bilingual {
  en: string;
  de: string;
}

export interface ChangelogRelease {
  id: string;
  date: string;
  dateEnd: string;
  summary: Bilingual;
}

export interface ChangelogData {
  releases: ChangelogRelease[];
}

const data = changelog as ChangelogData;

export function getReleases(source: ChangelogData = data): ChangelogRelease[] {
  return source.releases;
}

export function releaseTitle(release: ChangelogRelease, locale: Locale): string {
  const format = new Intl.DateTimeFormat(locale === 'en' ? 'en-GB' : 'de-AT', {
    year: 'numeric',
    month: 'long',
    day: 'numeric',
    timeZone: 'UTC',
  });
  return format.formatRange(new Date(`${release.date}T00:00:00Z`), new Date(`${release.dateEnd}T00:00:00Z`));
}

export const releaseAnchor = (release: ChangelogRelease): string => `r-${release.id}`;

export const feedPath = (locale: Locale): string => `${localePath('changelog', locale)}rss.xml`;

export function changelogFeed(locale: Locale, site: URL | undefined, source: ChangelogData = data) {
  const c = withName(copy[locale]);
  const page = localePath('changelog', locale);
  return rss({
    title: c.feed.rssTitle,
    description: c.meta.description,
    site: new URL(page, site ?? `https://${identity.domain}`).href,
    trailingSlash: false,
    customData: locale === 'de' ? '<language>de-at</language>' : '<language>en</language>',
    items: getReleases(source).map((release) => ({
      title: releaseTitle(release, locale),
      description: release.summary[locale],
      pubDate: new Date(`${release.dateEnd}T00:00:00Z`),
      link: `${page}#${releaseAnchor(release)}`,
    })),
  });
}
