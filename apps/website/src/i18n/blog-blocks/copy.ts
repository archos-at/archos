import type { BlockSlug } from '../../lib/post-blocks';

interface CompareExample {
  before: string;
  beforeAlt: string;
  beforeLabel: string;
  after: string;
  afterAlt: string;
  afterLabel: string;
  caption: string;
}

interface Section<Fields = Record<string, unknown>> {
  name: string;
  note: string;
  /** The fields as the CMS holds them; an image is named by its file in BlogBlocksView.astro. */
  examples: Fields[];
}

export interface BlogBlocksCopy {
  title: string;
  description: string;
  kicker: string;
  heading: string;
  lead: string;
  blocks: Record<Exclude<BlockSlug, 'compare'>, Section> & { compare: Section<CompareExample> };
}
