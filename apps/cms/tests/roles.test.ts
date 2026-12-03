import { describe, expect, it } from 'vitest';
import { canDraft, canPublish, canUseAdminPanel, isAdmin, roleOf, ROLES } from '../src/access/roles';

const principal = (role: string) => ({ id: 1, role });

const GRANTS = [
  { who: 'an administrator', user: principal('admin'), publish: true, draft: true, panel: true, admin: true },
  { who: 'a publisher', user: principal('publisher'), publish: true, draft: true, panel: true, admin: false },
  { who: 'an editor', user: principal('editor'), publish: false, draft: true, panel: true, admin: false },
  { who: 'an agent', user: principal('agent'), publish: false, draft: true, panel: false, admin: false },
  {
    who: 'the website robot',
    user: principal('website'),
    publish: false,
    draft: false,
    panel: false,
    admin: false,
  },
  {
    who: 'the social hand-off robot',
    user: principal('social-handoff'),
    publish: false,
    draft: false,
    panel: false,
    admin: false,
  },
  { who: 'nobody signed in', user: null, publish: false, draft: false, panel: false, admin: false },
  { who: 'a user without a role', user: { id: 1 }, publish: false, draft: false, panel: false, admin: false },
  {
    who: 'a user with a role the CMS does not know',
    user: principal('superuser'),
    publish: false,
    draft: false,
    panel: false,
    admin: false,
  },
];

describe('ROLES', () => {
  it('the six roles, in order', () => {
    expect(ROLES).toEqual(['admin', 'publisher', 'editor', 'agent', 'website', 'social-handoff']);
  });
});

describe('roleOf', () => {
  it('a role the CMS knows', () => {
    expect(roleOf(principal('editor'))).toEqual('editor');
  });

  it('a role the CMS does not know', () => {
    expect(roleOf(principal('superuser'))).toBeUndefined();
  });

  it('no user', () => {
    expect(roleOf(null)).toBeUndefined();
  });

  it('a user with no role', () => {
    expect(roleOf({ id: 1 })).toBeUndefined();
  });
});

describe.each(GRANTS)('$who', ({ user, publish, draft, panel, admin }) => {
  it('may publish', () => {
    expect(canPublish(user)).toBe(publish);
  });

  it('may draft', () => {
    expect(canDraft(user)).toBe(draft);
  });

  it('may use the admin panel', () => {
    expect(canUseAdminPanel(user)).toBe(panel);
  });

  it('is an administrator', () => {
    expect(isAdmin(user)).toBe(admin);
  });
});
