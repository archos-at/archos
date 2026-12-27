import { expect, test } from 'vitest';
import { followsTitle, slugOf } from '../src/hooks/post-address';

test('a title becomes an address: umlauts spelled out, soft hyphens and signs dropped', () => {
  expect(slugOf('Zehn Sätze, drei Häuser: drei KIs')).toBe('zehn-saetze-drei-haeuser-drei-kis');
  expect(slugOf('Größe & Maß im Büro\u00ADalltag?')).toBe('groesse-mass-im-bueroalltag');
  expect(slugOf('Café №5')).toBe('cafe-no5');
  expect(slugOf('…')).toBe('');
});

test('an address follows the title it came from, and a typed one does not', () => {
  expect(followsTitle(undefined, undefined)).toBe(true);
  expect(followsTitle('mein-beitrag', 'Mein Beitrag')).toBe(true);
  expect(followsTitle('mein-beitrag-2', 'Mein Beitrag')).toBe(true);
  expect(followsTitle('mein-beitrag-zwei', 'Mein Beitrag')).toBe(false);
  expect(followsTitle('kurz', 'Mein Beitrag')).toBe(false);
  expect(followsTitle('kurz', undefined)).toBe(false);
});
