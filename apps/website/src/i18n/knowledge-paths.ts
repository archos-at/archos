import { ROUTES, type Locale } from './paths.ts'

export const GLOSSARY_SLUGS = [
  'gebaeudeklasse',
  'fluchtniveau',
  'oberirdisches-geschoss',
  'reihenhaus',
  'brandabschnitt',
  'fluchtweg',
  'aufenthaltsraum',
  'belichtungsflaeche',
  'raumhoehe',
  'rohbaulichte',
  'stiege',
  'absturzsicherung',
  'barrierefreiheit',
  'waermeschutz',
  'oib-richtlinien',
  'ris',
  'einreichplan',
  'bebauungsplan',
  'bauklasse',
  'geschossflaechenzahl',
  'abstandsflaechen',
  'flugdach',
  'brutto-grundflaeche',
] as const

export const STATE_SLUGS = [
  'wien',
  'niederoesterreich',
  'oberoesterreich',
  'steiermark',
  'kaernten',
  'salzburg',
  'tirol',
  'vorarlberg',
  'burgenland',
] as const

export type GlossarySlug = (typeof GLOSSARY_SLUGS)[number]
export type StateSlug = (typeof STATE_SLUGS)[number]
export type Topic = `glossary/${GlossarySlug}` | `state/${StateSlug}`

export const TOPICS: readonly Topic[] = [
  ...GLOSSARY_SLUGS.map((slug) => `glossary/${slug}` as const),
  ...STATE_SLUGS.map((slug) => `state/${slug}` as const),
]

export const glossaryPath = (locale: Locale, slug: GlossarySlug): string => `${ROUTES.glossary[locale]}${slug}/`
export const statePath = (locale: Locale, slug: StateSlug): string => `${ROUTES.buildingLaw[locale]}${slug}/`

export function topicPath(topic: Topic, locale: Locale): string {
  const [section, slug] = topic.split('/')
  return `${section === 'state' ? ROUTES.buildingLaw[locale] : ROUTES.glossary[locale]}${slug}/`
}

export const topicSource = (topic: Topic): string => `src/i18n/${topic.replace(/^state\//, 'states/')}.ts`
