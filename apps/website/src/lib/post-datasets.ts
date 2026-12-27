import type { Locale } from '../i18n/paths';
import type { Post } from './post-model';
import { PAGE_POSTS } from './page-posts';

interface PostDataset {
  slugs: Record<Locale, string>;
  publicPath: string;
  textLanguage: Locale;
  copy: Record<Locale, { name: string; description: string }>;
}

/** Data a post offers for download, told to search engines as a schema.org Dataset. */
export const POST_DATASETS: PostDataset[] = [
  {
    slugs: PAGE_POSTS.buildingModel,
    publicPath: '/media/ten-sentences-three-houses.zip',
    textLanguage: 'de',
    copy: {
      de: {
        name: 'Zehn Sätze, drei Häuser: Gebäudemodelle, die drei KIs geändert haben',
        description:
          'Ein Haus mit zwei Geschossen und elf Räumen als IFC4-Modell, zwei Änderungsaufträge, eine Seite Büroregeln und die 16 IFC-Modelle, die drei KIs daraus gebaut haben, mit und ohne diese Regeln. Dazu die Notizen der KIs und die Befunde des Prüfprogramms zu jedem Modell. Alle Texte sind auf Deutsch.',
      },
      en: {
        name: 'Ten sentences, three houses: building models changed by three AIs',
        description:
          'A house with two storeys and eleven rooms as an IFC4 model, two change orders, one page of office rules and the 16 IFC models three AIs built from them, with and without those rules. With the notes of the AIs and the findings of the checking program for every model. All texts are in German.',
      },
    },
  },
];

export function datasetOfPost({ locale, slug, previousSlugs }: Pick<Post, 'locale' | 'slug' | 'previousSlugs'>): PostDataset | undefined {
  const slugs = [slug, ...previousSlugs];
  return POST_DATASETS.find((dataset) => slugs.includes(dataset.slugs[locale]));
}
