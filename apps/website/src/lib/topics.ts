import glossary from '../i18n/glossary';
import type { GlossarySlug, StateSlug, Topic } from '../i18n/knowledge-paths';
import type { Locale } from '../i18n/paths';
import states from '../i18n/states';
import { withName } from './identity';
import type { KnowledgeCopy, KnowledgeEntry } from './knowledge';

export function topicEntry(topic: Topic): KnowledgeEntry {
  const [section, slug] = topic.split('/');
  return section === 'state' ? states[slug as StateSlug] : glossary[slug as GlossarySlug];
}

export const topicCopy = (topic: Topic, locale: Locale): KnowledgeCopy => withName(topicEntry(topic)[locale]);
