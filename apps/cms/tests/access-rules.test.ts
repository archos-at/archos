import { Forbidden } from 'payload';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  deletePosts,
  draftsUnlessPublisher,
  livePosts,
  mayWrite,
  readPostVersions,
  readPosts,
  writePosts,
} from '../src/access/editorial';
import type { Principal } from '../src/access/roles';
import {
  HANDED_OVER,
  SOCIAL_INITIAL,
  SOCIAL_MOVES,
  SOCIAL_STATUSES,
  contentWritable,
  createSocialPosts,
  deleteSocialPosts,
  guardSocialStatus,
  notByHandoff,
  readSocialPosts,
  socialMoveExists,
  socialStatusAllowed,
  updateSocialPosts,
} from '../src/access/social';

type HookArg = Parameters<typeof draftsUnlessPublisher>[0];
type AccessArg = Parameters<typeof readPosts>[0];
type WriteArg = Parameters<typeof writePosts>[0];

type HookInput = { args: unknown; operation: string; overrideAccess?: boolean; req: { user: Principal } };

const hookArg = (input: HookInput): HookArg => ({ ...input }) as HookArg;
const accessArg = (user: Principal): AccessArg => ({ req: { user } }) as AccessArg;
const writeArg = (user: Principal, data?: { _status?: unknown }): WriteArg =>
  ({ req: { user }, data }) as WriteArg;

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

describe('readPosts', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-11-05T10:00:00Z'));
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('an editor reads every post', () => {
    expect(readPosts(accessArg({ role: 'editor' }))).toBe(true);
  });

  it('the website reads the posts that are live and due', () => {
    expect(readPosts(accessArg({ role: 'website' }))).toEqual({
      and: [
        { _status: { equals: 'published' } },
        { publishedAt: { less_than_equal: '2026-11-05T10:00:00.000Z' } },
      ],
    });
  });

  it('the hand-off reads the posts that are live and due', () => {
    expect(readPosts(accessArg({ role: 'social-handoff' }))).toEqual({
      and: [
        { _status: { equals: 'published' } },
        { publishedAt: { less_than_equal: '2026-11-05T10:00:00.000Z' } },
      ],
    });
  });

  it('nobody signed in reads no post', () => {
    expect(readPosts(accessArg(null))).toBe(false);
  });
});

describe('writePosts', () => {
  it('an editor cannot write published data', () => {
    expect(writePosts(writeArg({ role: 'editor' }, { _status: 'published' }))).toBe(false);
  });

  it('an agent writes a draft', () => {
    expect(writePosts(writeArg({ role: 'agent' }, { _status: 'draft' }))).toBe(true);
  });
});

describe('deletePosts', () => {
  it('a publisher deletes a post', () => {
    expect(deletePosts(accessArg({ role: 'publisher' }))).toBe(true);
  });

  it('an editor deletes no post', () => {
    expect(deletePosts(accessArg({ role: 'editor' }))).toBe(false);
  });
});

describe('readPostVersions', () => {
  it('an editor reads the versions', () => {
    expect(readPostVersions(accessArg({ role: 'editor' }))).toBe(true);
  });

  it('the website reads no version', () => {
    expect(readPostVersions(accessArg({ role: 'website' }))).toBe(false);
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

type SocialAccessArg = Parameters<typeof readSocialPosts>[0];
type FieldArg = Parameters<typeof contentWritable>[0];
type ChangeArg = Parameters<typeof guardSocialStatus>[0];

const socialAccessArg = (user: Principal): SocialAccessArg => ({ req: { user } }) as SocialAccessArg;
const fieldArg = (user: Principal, doc?: { status?: string }): FieldArg => ({ req: { user }, doc }) as FieldArg;
const changeArg = (user: Principal, data: { status?: string }): ChangeArg =>
  ({ data, originalDoc: {}, operation: 'create', req: { user } }) as ChangeArg;

describe('socialMoveExists', () => {
  it('a new post starts as a draft', () => {
    expect(socialMoveExists(undefined, 'draft')).toBe(true);
  });

  it('a new post starts in review', () => {
    expect(socialMoveExists(undefined, 'in_review')).toBe(true);
  });

  it('a new post starts approved', () => {
    expect(socialMoveExists(undefined, 'approved')).toBe(true);
  });

  it('a new post starts published', () => {
    expect(socialMoveExists(undefined, 'published')).toBe(true);
  });

  it('a new post does not start sending', () => {
    expect(socialMoveExists(undefined, 'sending')).toBe(false);
  });

  it('a new post does not start archived', () => {
    expect(socialMoveExists(undefined, 'archived')).toBe(false);
  });

  it('a draft goes to review', () => {
    expect(socialMoveExists('draft', 'in_review')).toBe(true);
  });

  it('a draft does not go sending', () => {
    expect(socialMoveExists('draft', 'sending')).toBe(false);
  });
});

describe('socialStatusAllowed', () => {
  it('a publisher cannot take a sending post back to a draft', () => {
    expect(socialStatusAllowed({ role: 'publisher' }, 'sending', 'draft')).toBe(false);
  });

  it('the hand-off sends an approved post', () => {
    expect(socialStatusAllowed({ role: 'social-handoff' }, 'approved', 'sending')).toBe(true);
  });

  it('the hand-off schedules a sending post', () => {
    expect(socialStatusAllowed({ role: 'social-handoff' }, 'sending', 'scheduled')).toBe(true);
  });

  it('the hand-off marks a sending post failed', () => {
    expect(socialStatusAllowed({ role: 'social-handoff' }, 'sending', 'failed')).toBe(true);
  });

  it('the hand-off cannot schedule an approved post', () => {
    expect(socialStatusAllowed({ role: 'social-handoff' }, 'approved', 'scheduled')).toBe(false);
  });

  it('the hand-off cannot publish an approved post', () => {
    expect(socialStatusAllowed({ role: 'social-handoff' }, 'approved', 'published')).toBe(false);
  });

  it('the hand-off cannot start a post that has no status', () => {
    expect(socialStatusAllowed({ role: 'social-handoff' }, undefined, 'draft')).toBe(false);
  });

  it('the hand-off cannot archive a published post', () => {
    expect(socialStatusAllowed({ role: 'social-handoff' }, 'published', 'archived')).toBe(false);
  });

  it('an administrator cannot send a post', () => {
    expect(socialStatusAllowed({ role: 'admin' }, 'approved', 'sending')).toBe(false);
  });

  it('a publisher cannot schedule a post that has no status', () => {
    expect(socialStatusAllowed({ role: 'publisher' }, undefined, 'scheduled')).toBe(false);
  });

  it('an administrator cannot schedule a sending post', () => {
    expect(socialStatusAllowed({ role: 'admin' }, 'sending', 'scheduled')).toBe(false);
  });

  it('a post does not move to its own status', () => {
    expect(socialStatusAllowed({ role: 'publisher' }, 'draft', 'draft')).toBe(false);
  });

  it('a publisher approves a post in review', () => {
    expect(socialStatusAllowed({ role: 'publisher' }, 'in_review', 'approved')).toBe(true);
  });

  it('a publisher takes an archived post back to a draft', () => {
    expect(socialStatusAllowed({ role: 'publisher' }, 'archived', 'draft')).toBe(true);
  });

  it('a publisher publishes a draft directly', () => {
    expect(socialStatusAllowed({ role: 'publisher' }, 'draft', 'published')).toBe(true);
  });

  it.skip('a publisher must send a post through the hand-off to publish it', () => {
    expect(socialStatusAllowed({ role: 'publisher' }, 'approved', 'published')).toBe(false);
  });

  it('an agent submits a new post for review', () => {
    expect(socialStatusAllowed({ role: 'agent' }, undefined, 'in_review')).toBe(true);
  });

  it('an agent returns a failed post to a draft', () => {
    expect(socialStatusAllowed({ role: 'agent' }, 'failed', 'draft')).toBe(true);
  });

  it('an agent moves a draft to review', () => {
    expect(socialStatusAllowed({ role: 'agent' }, 'draft', 'in_review')).toBe(true);
  });

  it('an agent cannot take an approved post back to a draft', () => {
    expect(socialStatusAllowed({ role: 'agent' }, 'approved', 'draft')).toBe(false);
  });

  it('an editor cannot approve a post', () => {
    expect(socialStatusAllowed({ role: 'editor' }, 'in_review', 'approved')).toBe(false);
  });

  it('the website drafts nothing', () => {
    expect(socialStatusAllowed({ role: 'website' }, undefined, 'draft')).toBe(false);
  });

  it('nobody signed in approves nothing', () => {
    expect(socialStatusAllowed(null, 'in_review', 'approved')).toBe(false);
  });

  it('a role the CMS does not know approves nothing', () => {
    expect(socialStatusAllowed({ role: 'superuser' }, 'in_review', 'approved')).toBe(false);
  });
});

describe('the social lifecycle', () => {
  it('every status is a key', () => {
    expect(Object.keys(SOCIAL_MOVES)).toEqual([...SOCIAL_STATUSES]);
  });

  it('every status is reached', () => {
    const reached = new Set<string>([
      ...SOCIAL_INITIAL,
      ...SOCIAL_STATUSES.flatMap((from) => SOCIAL_MOVES[from]),
    ]);
    expect(SOCIAL_STATUSES.filter((status) => !reached.has(status))).toEqual([]);
  });

  it('the initial statuses are statuses', () => {
    expect(SOCIAL_INITIAL.filter((status) => !SOCIAL_STATUSES.includes(status))).toEqual([]);
  });

  it('the handed-over statuses are statuses', () => {
    expect(HANDED_OVER.filter((status) => !SOCIAL_STATUSES.includes(status))).toEqual([]);
  });

  describe.each(SOCIAL_STATUSES)('%s', (from) => {
    it('moves only to a status', () => {
      expect(SOCIAL_MOVES[from].filter((to) => !SOCIAL_STATUSES.includes(to))).toEqual([]);
    });

    it('does not move to itself', () => {
      expect(SOCIAL_MOVES[from]).not.toContain(from);
    });
  });
});

describe('readSocialPosts', () => {
  it('an editor reads every post', () => {
    expect(readSocialPosts(socialAccessArg({ role: 'editor' }))).toBe(true);
  });

  it('the hand-off reads the posts it has to send', () => {
    expect(readSocialPosts(socialAccessArg({ role: 'social-handoff' }))).toEqual({
      status: { in: ['approved', 'sending', 'scheduled', 'failed'] },
    });
  });

  it('the website reads no social post', () => {
    expect(readSocialPosts(socialAccessArg({ role: 'website' }))).toBe(false);
  });
});

describe('createSocialPosts', () => {
  it('an agent creates a post', () => {
    expect(createSocialPosts(socialAccessArg({ role: 'agent' }))).toBe(true);
  });

  it('the website creates no post', () => {
    expect(createSocialPosts(socialAccessArg({ role: 'website' }))).toBe(false);
  });
});

describe('updateSocialPosts', () => {
  it('a publisher updates every post', () => {
    expect(updateSocialPosts(socialAccessArg({ role: 'publisher' }))).toBe(true);
  });

  it('an agent updates the posts it may still draft', () => {
    expect(updateSocialPosts(socialAccessArg({ role: 'agent' }))).toEqual({
      status: { in: ['draft', 'in_review', 'failed'] },
    });
  });

  it('the hand-off updates the posts it sends', () => {
    expect(updateSocialPosts(socialAccessArg({ role: 'social-handoff' }))).toEqual({
      status: { in: ['approved', 'sending'] },
    });
  });

  it('the website updates no post', () => {
    expect(updateSocialPosts(socialAccessArg({ role: 'website' }))).toBe(false);
  });
});

describe('deleteSocialPosts', () => {
  it('a publisher deletes a post', () => {
    expect(deleteSocialPosts(socialAccessArg({ role: 'publisher' }))).toBe(true);
  });

  it('an editor deletes no post', () => {
    expect(deleteSocialPosts(socialAccessArg({ role: 'editor' }))).toBe(false);
  });
});

describe('contentWritable', () => {
  it('the hand-off writes no content', () => {
    expect(contentWritable(fieldArg({ role: 'social-handoff' }, { status: 'draft' }))).toBe(false);
  });

  it('a scheduled post is read-only', () => {
    expect(contentWritable(fieldArg({ role: 'publisher' }, { status: 'scheduled' }))).toBe(false);
  });

  it('a sending post is read-only', () => {
    expect(contentWritable(fieldArg({ role: 'publisher' }, { status: 'sending' }))).toBe(false);
  });

  it('a published post is read-only', () => {
    expect(contentWritable(fieldArg({ role: 'publisher' }, { status: 'published' }))).toBe(false);
  });

  it('a draft is writable', () => {
    expect(contentWritable(fieldArg({ role: 'publisher' }, { status: 'draft' }))).toBe(true);
  });

  it('a new post is writable', () => {
    expect(contentWritable(fieldArg({ role: 'agent' }))).toBe(true);
  });
});

describe('notByHandoff', () => {
  it('the hand-off writes no field', () => {
    expect(notByHandoff(fieldArg({ role: 'social-handoff' }))).toBe(false);
  });

  it('an editor writes the field', () => {
    expect(notByHandoff(fieldArg({ role: 'editor' }))).toBe(true);
  });
});

describe('guardSocialStatus', () => {
  it('an agent creates a draft', async () => {
    await expect(guardSocialStatus(changeArg({ role: 'agent' }, { status: 'draft' }))).resolves.toEqual({
      status: 'draft',
    });
  });

  it('an agent cannot create a published post', async () => {
    await expect(guardSocialStatus(changeArg({ role: 'agent' }, { status: 'published' }))).rejects.toThrow(Forbidden);
  });

  it('the website creates no post', async () => {
    await expect(guardSocialStatus(changeArg({ role: 'website' }, { status: 'draft' }))).rejects.toThrow(Forbidden);
  });

  it('no user leaves the data alone', async () => {
    await expect(guardSocialStatus(changeArg(null, { status: 'published' }))).resolves.toEqual({
      status: 'published',
    });
  });
});
