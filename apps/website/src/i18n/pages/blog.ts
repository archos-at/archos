import type { PageWithPost } from '../../lib/page-posts';

const de = {
  title: 'Blog',
  documentTitle: 'Blog zu Planung, KI und Baurecht',
  hero: {
    title: 'Aktuelles aus Planung und Technologie.',
    text: 'Neue Funktionen, Entwicklungen in KI und Planung und Erfahrungen aus führenden Planungsbüros.',
  },
  filterLabel: 'Beiträge filtern',
  filterAll: 'Alle',
  backToBlog: 'Zurück zum Blog',
  further: 'Weitere Beiträge',
  pageLinks: {
    firms: 'KI für Architekturbüros',
    buildingLaw: 'Baurecht durchsuchen',
    buildingModel: 'KI im BIM-Modell',
  } satisfies Record<PageWithPost, string>,
  untitled: 'Ohne Titel',
  preview: {
    draft: 'Vorschau. Diese Fassung ist noch nicht veröffentlicht.',
    published: 'Vorschau. So ist der Beitrag veröffentlicht.',
    missing: 'Zum Veröffentlichen fehlt noch:',
    parts: { headline: 'Titel', description: 'Beschreibung', body: 'Text', slug: 'Adresse (Slug)', category: 'Kategorie', cover: 'Titelbild' },
    block: 'Dieser Baustein erscheint erst, wenn er vollständig ist.',
  },
};

const en: typeof de = {
  title: 'Blog',
  documentTitle: 'Blog on planning, AI and building law',
  hero: {
    title: 'News from planning and technology.',
    text: 'New features, developments in AI and planning, and experience from leading planning firms.',
  },
  filterLabel: 'Filter posts',
  filterAll: 'All',
  backToBlog: 'Back to the blog',
  further: 'More articles',
  pageLinks: {
    firms: 'AI for architecture firms',
    buildingLaw: 'Searching building law',
    buildingModel: 'AI in the BIM model',
  },
  untitled: 'Untitled',
  preview: {
    draft: 'Preview. This version is not published yet.',
    published: 'Preview. This is the post as published.',
    missing: 'Still missing before you can publish:',
    parts: { headline: 'title', description: 'description', body: 'text', slug: 'address (slug)', category: 'category', cover: 'cover' },
    block: 'This block appears once it is complete.',
  },
};

export default { de, en };
