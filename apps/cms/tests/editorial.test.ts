import { Forbidden } from 'payload';
import { describe, expect, it } from 'vitest';
import { draftsUnlessPublisher, livePosts, mayWrite } from '../src/access/editorial';
import type { Principal } from '../src/access/roles';

type HookArg = Parameters<typeof draftsUnlessPublisher>[0];

type HookInput = { args: unknown; operation: string; overrideAccess?: boolean; req: { user: Principal } };

const hookArg = (input: HookInput): HookArg => ({ ...input }) as HookArg;

describe('livePosts', () => {
  it('a date with milliseconds', () => {
    expect(livePosts(new Date('2026-11-05T10:00:00.123Z'))).toEqual({
      and: [
        { _status: { equals: 'published' } },
        { publishedAt: { less_than_equal: '2026-11-05T10:00:00.123Z' } },
      ],
    });
  });

  it('a date on a whole second', () => {
    expect(livePosts(new Date('2026-11-05T10:00:00Z'))).toEqual({
      and: [
        { _status: { equals: 'published' } },
        { publishedAt: { less_than_equal: '2026-11-05T10:00:00.000Z' } },
      ],
    });
  });
});

describe('mayWrite', () => {
  it('a publisher publishes', () => {
    expect(mayWrite({ role: 'publisher' }, { _status: 'published' })).toBe(true);
  });

  it('an editor cannot publish', () => {
    expect(mayWrite({ role: 'editor' }, { _status: 'published' })).toBe(false);
  });

  it('an agent drafts', () => {
    expect(mayWrite({ role: 'agent' }, { _status: 'draft' })).toBe(true);
  });

  it('the website writes nothing without a status', () => {
    expect(mayWrite({ role: 'website' }, {})).toBe(false);
  });

  it('an editor writes when the data is null', () => {
    expect(mayWrite({ role: 'editor' }, null)).toBe(true);
  });

  it('an editor writes when the data is undefined', () => {
    expect(mayWrite({ role: 'editor' }, undefined)).toBe(true);
  });

  it('an editor writes when the status is null', () => {
    expect(mayWrite({ role: 'editor' }, { _status: null })).toBe(true);
  });
});

describe('draftsUnlessPublisher', () => {
  it('a read is left alone', () => {
    const args = { where: { id: { equals: 1 } } };
    expect(draftsUnlessPublisher(hookArg({ args, operation: 'read', req: { user: { role: 'editor' } } }))).toEqual(
      args,
    );
  });

  it('an override is left alone', () => {
    const args = { data: { _status: 'published' } };
    expect(
      draftsUnlessPublisher(
        hookArg({ args, operation: 'update', overrideAccess: true, req: { user: { role: 'editor' } } }),
      ),
    ).toEqual(args);
  });

  it('a publisher is left alone', () => {
    const args = { data: { _status: 'published' } };
    expect(
      draftsUnlessPublisher(hookArg({ args, operation: 'create', req: { user: { role: 'publisher' } } })),
    ).toEqual(args);
  });

  it('a user who cannot draft is refused', () => {
    expect(() =>
      draftsUnlessPublisher(hookArg({ args: { data: {} }, operation: 'create', req: { user: { role: 'website' } } })),
    ).toThrow(Forbidden);
  });

  it('an editor who writes published data is refused', () => {
    expect(() =>
      draftsUnlessPublisher(
        hookArg({ args: { data: { _status: 'published' } }, operation: 'update', req: { user: { role: 'editor' } } }),
      ),
    ).toThrow(Forbidden);
  });

  it('a version restored without the draft flag is refused', () => {
    expect(() =>
      draftsUnlessPublisher(
        hookArg({ args: { draft: false }, operation: 'restoreVersion', req: { user: { role: 'editor' } } }),
      ),
    ).toThrow(Forbidden);
  });

  it('a write by a drafter becomes a draft', () => {
    const args = { data: { _status: 'draft' } };
    expect(draftsUnlessPublisher(hookArg({ args, operation: 'update', req: { user: { role: 'agent' } } }))).toEqual({
      data: { _status: 'draft' },
      draft: true,
      publishAllLocales: false,
      publishSpecificLocale: undefined,
      unpublishAllLocales: false,
    });
  });
});
