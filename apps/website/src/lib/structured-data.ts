import entity from '../i18n/pages/entity';
import home from '../i18n/pages/home';
import type { Locale } from '../i18n/paths';
import identity, { withName } from './identity';
import { sourceLine, type Source } from './knowledge';
import { socialProfiles } from './social';

export type GraphNode = Record<string, unknown>;

const homeUrl = (site: URL) => new URL('/', site).href;
const organizationId = (site: URL) => `${homeUrl(site)}#organization`;

export function siteGraph(site: URL, locale: Locale, nodes: GraphNode[] = []) {
  const start = homeUrl(site);
  const about = withName(entity[locale]);
  return {
    '@context': 'https://schema.org',
    '@graph': [
      {
        '@type': 'Organization',
        '@id': organizationId(site),
        name: identity.name,
        legalName: identity.legalEntity,
        slogan: identity.tagline,
        description: about.description,
        disambiguatingDescription: about.disambiguation,
        knowsAbout: about.topics,
        founder: home[locale].founders.people.map(({ name, role }) => ({ '@type': 'Person', name, jobTitle: role })),
        url: start,
        logo: new URL('/icons/icon-512.png', site).href,
        email: identity.email,
        address: {
          '@type': 'PostalAddress',
          streetAddress: identity.street,
          postalCode: identity.postalCode,
          addressLocality: identity.city,
          addressCountry: identity.country,
        },
        ...(socialProfiles.length ? { sameAs: socialProfiles } : {}),
      },
      {
        '@type': 'WebSite',
        '@id': `${start}#website`,
        name: identity.name,
        alternateName: identity.domain,
        url: start,
        inLanguage: locale,
        publisher: { '@id': organizationId(site) },
      },
      ...nodes,
    ],
  };
}

export function softwareApplication(site: URL, locale: Locale, description: string, path: string): GraphNode {
  return {
    '@type': 'SoftwareApplication',
    '@id': `${homeUrl(site)}#software`,
    name: identity.name,
    description,
    url: new URL(path, site).href,
    applicationCategory: 'BusinessApplication',
    operatingSystem: 'Web',
    inLanguage: locale,
    publisher: { '@id': organizationId(site) },
  };
}

export interface Crumb {
  name: string;
  path: string;
}

export function breadcrumbList(site: URL, crumbs: Crumb[]): GraphNode {
  return {
    '@type': 'BreadcrumbList',
    itemListElement: crumbs.map((crumb, i) => ({
      '@type': 'ListItem',
      position: i + 1,
      name: crumb.name,
      item: new URL(crumb.path, site).href,
    })),
  };
}

export function faqPage(site: URL, path: string, items: { q: string; a: string }[]): GraphNode {
  return {
    '@type': 'FAQPage',
    url: new URL(path, site).href,
    mainEntity: items.map((item) => ({
      '@type': 'Question',
      name: item.q,
      acceptedAnswer: { '@type': 'Answer', text: item.a },
    })),
  };
}

export function blogPosting(
  site: URL,
  post: {
    headline: string;
    description: string;
    path: string;
    published: Date;
    modified?: Date;
    locale: Locale;
    section?: string;
    image: string;
    author?: { name: string; jobTitle?: string; url?: string };
  },
): GraphNode {
  const url = new URL(post.path, site).href;
  return {
    '@type': 'BlogPosting',
    headline: post.headline,
    description: post.description,
    url,
    mainEntityOfPage: url,
    datePublished: post.published.toISOString(),
    dateModified: (post.modified ?? post.published).toISOString(),
    inLanguage: post.locale,
    articleSection: post.section,
    image: new URL(post.image, site).href,
    author: post.author
      ? {
          '@type': 'Person',
          name: post.author.name,
          ...(post.author.jobTitle ? { jobTitle: post.author.jobTitle } : {}),
          ...(post.author.url ? { sameAs: [post.author.url] } : {}),
        }
      : { '@id': organizationId(site) },
    publisher: { '@id': organizationId(site) },
  };
}

export function dataset(
  site: URL,
  data: {
    name: string;
    description: string;
    path: string;
    files: { path: string; type: string }[];
    language: Locale;
    published: Date;
    measured?: string[];
    keywords?: string[];
  },
): GraphNode {
  const files = data.files.map(({ path, type }) => ({ url: new URL(path, site).href, type }));
  return {
    '@type': 'Dataset',
    '@id': `${files[0].url}#dataset`,
    name: data.name,
    description: data.description,
    url: new URL(data.path, site).href,
    datePublished: data.published.toISOString(),
    inLanguage: data.language,
    isAccessibleForFree: true,
    creator: { '@id': organizationId(site) },
    ...(data.measured ? { variableMeasured: data.measured } : {}),
    ...(data.keywords ? { keywords: data.keywords } : {}),
    distribution: files.map(({ url, type }) => ({ '@type': 'DataDownload', encodingFormat: type, contentUrl: url })),
  };
}

export function definedTerm(site: URL, term: { locale: Locale; path: string; name: string; description: string; set: Crumb }): GraphNode {
  const url = new URL(term.path, site).href;
  const set = new URL(term.set.path, site).href;
  return {
    '@type': 'DefinedTerm',
    '@id': `${url}#term`,
    name: term.name,
    description: term.description,
    url,
    inLanguage: term.locale,
    inDefinedTermSet: { '@type': 'DefinedTermSet', '@id': `${set}#terms`, name: term.set.name, url: set },
  };
}

export function definedTermSet(
  site: URL,
  set: { locale: Locale; path: string; name: string; description: string; terms: { name: string; path: string; answer: string }[] },
): GraphNode {
  const url = new URL(set.path, site).href;
  const id = `${url}#terms`;
  return {
    '@type': 'DefinedTermSet',
    '@id': id,
    name: set.name,
    description: set.description,
    url,
    inLanguage: set.locale,
    hasDefinedTerm: set.terms.map((term) => {
      const at = new URL(term.path, site).href;
      return { '@type': 'DefinedTerm', '@id': `${at}#term`, name: term.name, description: term.answer, url: at, inDefinedTermSet: { '@id': id } };
    }),
  };
}

export function topicPage(
  site: URL,
  page: { locale: Locale; path: string; name: string; description: string; checked: string; sources: Source[]; image: string; about: boolean },
): GraphNode {
  const url = new URL(page.path, site).href;
  return {
    '@type': 'WebPage',
    '@id': url,
    url,
    name: page.name,
    description: page.description,
    inLanguage: page.locale,
    dateModified: page.checked,
    lastReviewed: page.checked,
    isPartOf: { '@id': `${homeUrl(site)}#website` },
    publisher: { '@id': organizationId(site) },
    primaryImageOfPage: { '@type': 'ImageObject', url: new URL(page.image, site).href },
    ...(page.about ? { mainEntity: { '@id': `${url}#term` } } : {}),
    citation: page.sources.map((source) => ({ '@type': 'CreativeWork', name: sourceLine(source), url: source.url })),
  };
}

export function jsonLd(value: unknown): string {
  return JSON.stringify(value).replace(/</g, '\\u003c');
}
