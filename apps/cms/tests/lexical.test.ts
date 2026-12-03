import { describe, expect, it } from 'vitest';
import { blockNode, withoutIds } from '../scripts/lib/lexical.mjs';

describe('withoutIds', () => {
  it('an id at every depth', () => {
    const record = {
      id: 'root',
      title: 'Willkommen',
      shared: { id: 'shared', category: 'product' },
      locales: {
        de: { id: 'de', body: { root: { children: [{ type: 'block', fields: { id: 'block', blockType: 'scopeFigure' } }] } } },
      },
    };
    expect(withoutIds(record)).toEqual({
      title: 'Willkommen',
      shared: { category: 'product' },
      locales: {
        de: { body: { root: { children: [{ type: 'block', fields: { blockType: 'scopeFigure' } }] } } },
      },
    });
  });

  it('a $ key at every depth', () => {
    const record = {
      $: { updatedAt: '2026-08-03' },
      title: 'Willkommen',
      locales: { de: { $: { id: 1 }, title: 'Willkommen' } },
    };
    expect(withoutIds(record)).toEqual({
      title: 'Willkommen',
      locales: { de: { title: 'Willkommen' } },
    });
  });

  it('an array of records with ids', () => {
    expect(withoutIds([{ id: 'a', value: 1 }, { value: 2, id: 'b' }])).toEqual([{ value: 1 }, { value: 2 }]);
  });

  it('a key that only starts with id', () => {
    expect(withoutIds({ identity: 'a', idle: 'b', ids: 'c' })).toEqual({ identity: 'a', idle: 'b', ids: 'c' });
  });

  it('a primitive', () => {
    expect(withoutIds('a')).toEqual('a');
  });
});

describe('blockNode', () => {
  it('a field named id (today: it overrides the generated one)', () => {
    expect(blockNode('code', { id: 'mine', code: 'x' }, 'seed')).toEqual({
      type: 'block',
      version: 2,
      format: '',
      fields: { id: 'mine', blockName: '', blockType: 'code', code: 'x' },
    });
  });

  it('a field named blockType (today: it overrides the argument)', () => {
    expect(blockNode('code', { blockType: 'custom', code: 'x' }, 'seed')).toEqual({
      type: 'block',
      version: 2,
      format: '',
      fields: { id: '19b25856e1c150ca834cffc8', blockName: '', blockType: 'custom', code: 'x' },
    });
  });

  it('an id from the seed', () => {
    expect(blockNode('code', { code: 'x' }, 'seed')).toEqual({
      type: 'block',
      version: 2,
      format: '',
      fields: { id: '19b25856e1c150ca834cffc8', blockName: '', blockType: 'code', code: 'x' },
    });
  });

  it('an id from the type and fields', () => {
    expect(blockNode('code', { code: 'x' })).toEqual({
      type: 'block',
      version: 2,
      format: '',
      fields: { id: 'd187b1b10870666735f652b1', blockName: '', blockType: 'code', code: 'x' },
    });
  });
});
