import { expect, test } from 'vitest';
import { CONTENT_BLOCKS } from '../src/blocks/content-blocks';

test('every contracted block has a slug of its own', () => {
  const slugs = CONTENT_BLOCKS.map((block) => block.slug);
  expect(new Set(slugs).size).toBe(slugs.length);
});
