export const COVER_DRAWINGS = [
  'answer-pipeline',
  'general-models',
  'lesson-loop',
  'office-archive',
  'review-round',
  'six-questions',
  'three-houses',
  'welcome',
] as const;

export const CATEGORIES = ['product', 'practice', 'technology'] as const;

export const FIGURE_COMPONENTS = ['iso_stack', 'scope', 'hybrid', 'lesson_loop'] as const;

export const CUSTOM_FIGURES = ['three-houses-plan', 'three-houses-decisions', 'three-houses-findings'] as const;

export const CTA_TARGETS = ['demo', 'contact', 'security'] as const;

export const LOCALES = ['de', 'en'] as const;
export type Locale = (typeof LOCALES)[number];

export const NETWORKS = ['linkedin'] as const;

export const LABELS: Record<string, string> = {
  product: 'Product features',
  practice: 'From practice',
  de: 'German',
  en: 'English',
  linkedin: 'LinkedIn',
  typescript: 'TypeScript',
  json: 'JSON',
  yaml: 'YAML',
  sql: 'SQL',
  doc: 'Document',
  iso_stack: 'Isometric stack',
};

const words = (value: string) => value.charAt(0).toUpperCase() + value.slice(1).replace(/[-_]/g, ' ');

export const options = (values: readonly string[]) => values.map((value) => ({ label: LABELS[value] ?? words(value), value }));
