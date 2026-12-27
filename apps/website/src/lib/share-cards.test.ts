import { expect, test } from 'bun:test';
import { TOPICS } from '../i18n/knowledge-paths';
import { LOCALES } from '../i18n/paths';
import { headlineOf } from './share-cards';
import { topicCopy } from './topics';

test('the headline of every topic card stays above its drawing', () => {
  const long = TOPICS.flatMap((topic) => LOCALES.map((locale) => topicCopy(topic, locale).heading)).filter((heading) => headlineOf(heading).lines.length > 2);
  expect(long).toEqual([]);
});
