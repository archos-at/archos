import { describe, expect, test } from 'bun:test';
import { STATE_SLUGS } from '../i18n/knowledge-paths';
import { GUIDELINES_AS_OF, PARTS, STATE_GUIDELINES, editionGroups, editionsIn, latestChange } from './guideline-editions';

describe.each([...STATE_GUIDELINES])('$slug', (state) => {
  test.each([...PARTS])('%s names the gazette it can be checked in, published before it took effect', (part) => {
    const { since, gazette, gazetteUrl, provision } = state[part];
    const [, number, year] = gazette.match(/^LGBl\. Nr\. (\d+)\/(\d{4})$/)!;
    const [, linkedYear, linkedNumber, published] = gazetteUrl.match(/^https:\/\/www\.ris\.bka\.gv\.at\/eli\/lgbl\/[A-Z]{2}\/(\d{4})\/(\d+)\/(\d{8})$/)!;
    expect([linkedNumber, linkedYear]).toEqual([number, year]);
    expect(published <= since.replaceAll('-', '')).toBe(true);
    expect(since <= GUIDELINES_AS_OF).toBe(true);
    expect(provision.length).toBeGreaterThan(0);
  });
});

test('every state has a row', () => {
  expect(STATE_GUIDELINES.map(({ slug }) => slug)).toEqual([...STATE_SLUGS]);
});

test('the editions in force are listed oldest first', () => {
  for (const part of PARTS) {
    const editions = editionsIn(part);
    expect(editions).toEqual([...editions].sort((a, b) => a - b));
    expect(editions.length).toBeGreaterThan(1);
  }
});

test('the most recent change is the latest day any state moved', () => {
  for (const part of PARTS) {
    const { since, states } = latestChange(part);
    expect(states.length).toBeGreaterThan(0);
    for (const state of STATE_GUIDELINES) expect(state[part].since <= since).toBe(true);
  }
});

test('the edition groups name every state once, newest edition first', () => {
  for (const part of PARTS) {
    const groups = editionGroups(part);
    expect(groups.map(({ edition }) => edition)).toEqual(editionsIn(part).reverse());
    expect(groups.flatMap(({ states }) => states).sort()).toEqual([...STATE_SLUGS].sort());
    for (const { edition, states } of groups) {
      for (const state of STATE_GUIDELINES.filter(({ slug }) => states.includes(slug))) expect(state[part].edition).toBe(edition);
    }
  }
});
