import type { Access, CollectionConfig, Field, FieldAccess } from 'payload';
import { describe, expect, it } from 'vitest';
import { type Principal, ROLES, canDraft, canPublish, canUseAdminPanel, isAdmin, roleOf } from '../src/access/roles';
import { CONTENT_BLOCKS, SOURCE_KINDS } from '../src/blocks/content-blocks';
import {
  AbbreviationInlineBlock,
  CODE_LANGUAGES,
  CodeBlock,
  CtaBlock,
  FIGURE_BLOCKS,
  LessonLoopFigureBlock,
  POST_BLOCKS,
  POST_INLINE_BLOCKS,
} from '../src/blocks/post-blocks';
import { LOCALES, NETWORKS, options } from '../src/fields/choices';
import { MCP_OPTIONS } from '../src/mcp';
import { gatewayKeyGrants } from '../src/provision';

const fieldNamed = (fields: Field[], name: string): Field => {
  const field = fields.find((candidate) => 'name' in candidate && candidate.name === name);
  if (!field) throw new Error(`no field ${name}`);
  return field;
};

const groupNamed = (fields: Field[], name: string): Field[] => {
  const field = fieldNamed(fields, name);
  if (field.type !== 'group') throw new Error(`${name} is not a group`);
  return field.fields;
};

describe('options', () => {
  it('a list of two values', () => {
    expect(options(['demo', 'contact'])).toEqual([
      { label: 'demo', value: 'demo' },
      { label: 'contact', value: 'contact' },
    ]);
  });

  it('a list of one value', () => {
    expect(options(['de'])).toEqual([{ label: 'de', value: 'de' }]);
  });

  it('an empty list', () => {
    expect(options([])).toEqual([]);
  });
});

describe('LOCALES', () => {
  it('German and English', () => {
    expect(LOCALES).toEqual(['de', 'en']);
  });
});

describe('NETWORKS', () => {
  it('LinkedIn', () => {
    expect(NETWORKS).toEqual(['linkedin']);
  });
});

describe('SOURCE_KINDS', () => {
  it('the five kinds of source a question and answer cites', () => {
    expect(SOURCE_KINDS).toEqual(['building_law', 'office', 'project', 'web', 'measurement']);
  });
});

describe('CODE_LANGUAGES', () => {
  it('the languages a code block may use', () => {
    expect(CODE_LANGUAGES).toEqual(['text', 'bash', 'json', 'yaml', 'typescript', 'python', 'sql']);
  });
});

describe('CtaBlock', () => {
  it('the primary select', () => {
    expect(fieldNamed(CtaBlock.fields, 'primary')).toEqual({
      name: 'primary',
      type: 'select',
      options: [
        { label: 'demo', value: 'demo' },
        { label: 'contact', value: 'contact' },
        { label: 'security', value: 'security' },
      ],
      admin: { description: 'A page of the site, by its route key.' },
    });
  });

  it('the secondary select', () => {
    expect(fieldNamed(CtaBlock.fields, 'secondary')).toEqual({
      name: 'secondary',
      type: 'select',
      options: [
        { label: 'demo', value: 'demo' },
        { label: 'contact', value: 'contact' },
        { label: 'security', value: 'security' },
      ],
    });
  });
});

describe('CodeBlock', () => {
  it('the language select', () => {
    expect(fieldNamed(CodeBlock.fields, 'language')).toEqual({
      name: 'language',
      type: 'select',
      required: true,
      defaultValue: 'text',
      options: [
        { label: 'text', value: 'text' },
        { label: 'bash', value: 'bash' },
        { label: 'json', value: 'json' },
        { label: 'yaml', value: 'yaml' },
        { label: 'typescript', value: 'typescript' },
        { label: 'python', value: 'python' },
        { label: 'sql', value: 'sql' },
      ],
    });
  });
});

describe('LessonLoopFigureBlock', () => {
  it('exactly six steps', () => {
    expect(fieldNamed(groupNamed(LessonLoopFigureBlock.fields, 'labels'), 'steps')).toEqual({
      name: 'steps',
      type: 'array',
      required: true,
      minRows: 6,
      maxRows: 6,
      admin: { description: 'Exactly six, clockwise from top left.' },
      fields: [
        { name: 'label', type: 'text', required: true },
        { name: 'sub', type: 'text', required: true },
      ],
    });
  });
});

describe('every figure block', () => {
  it.each(FIGURE_BLOCKS)('$slug asks for alt text', (block) => {
    expect(fieldNamed(block.fields, 'alt')).toEqual({
      name: 'alt',
      type: 'textarea',
      required: true,
      admin: {
        description: 'What the drawing shows, for screen readers. Required: the text in a drawing is not enough.',
      },
    });
  });
});

describe('POST_BLOCKS', () => {
  it('the figures first, then the post blocks, then the contracted content blocks', () => {
    expect(POST_BLOCKS.map((block) => block.slug)).toEqual([
      'isoStackFigure',
      'scopeFigure',
      'hybridFigure',
      'lessonLoopFigure',
      'image',
      'screenshot',
      'gallery',
      'callout',
      'quote',
      'cta',
      'code',
      'chart',
      'keyFigures',
      'compare',
      'annotatedImage',
      'legalSource',
      'qaExcerpt',
      'keyTakeaways',
    ]);
  });

  it('no two blocks share a slug', () => {
    const slugs = POST_BLOCKS.map((block) => block.slug);
    expect(new Set(slugs).size).toEqual(slugs.length);
  });
});

describe('POST_INLINE_BLOCKS', () => {
  it('the abbreviation', () => {
    expect(POST_INLINE_BLOCKS).toEqual([AbbreviationInlineBlock]);
  });
});

describe('CONTENT_BLOCKS', () => {
  it('the seven contracted blocks', () => {
    expect(CONTENT_BLOCKS.map((block) => block.slug)).toEqual([
      'chart',
      'keyFigures',
      'compare',
      'annotatedImage',
      'legalSource',
      'qaExcerpt',
      'keyTakeaways',
    ]);
  });
});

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

const API_KEY_COLLECTION: CollectionConfig = {
  slug: 'payload-mcp-api-keys',
  admin: { group: 'MCP', useAsTitle: 'label' },
  access: {
    read: () => true,
    create: () => true,
    update: () => true,
    delete: () => true,
  },
  fields: [
    { name: 'label', type: 'text' },
    { name: 'user', type: 'relationship', relationTo: 'users' },
  ],
};

const WITHOUT_USER: CollectionConfig = { slug: 'other', fields: [{ name: 'label', type: 'text' }] };

const overridden = (collection: CollectionConfig = API_KEY_COLLECTION): CollectionConfig => {
  const override = MCP_OPTIONS.overrideApiKeyCollection;
  if (!override) throw new Error('MCP_OPTIONS.overrideApiKeyCollection is missing');
  return override(collection);
};

const accessOf = (name: 'read' | 'update' | 'delete'): Access => {
  const access = overridden().access?.[name];
  if (!access) throw new Error(`no ${name} access`);
  return access;
};

const fieldAccessOf = (name: 'create' | 'update'): FieldAccess => {
  const field = fieldNamed(overridden().fields, 'user');
  if (!('access' in field)) throw new Error('the user field has no access');
  const access = field.access?.[name];
  if (!access) throw new Error(`no ${name} access on the user field`);
  return access;
};

const accessArg = (user: Principal): Parameters<Access>[0] => ({ req: { user } }) as Parameters<Access>[0];
const fieldArg = (user: Principal): Parameters<FieldAccess>[0] =>
  ({ req: { user } }) as Parameters<FieldAccess>[0];

describe('MCP_OPTIONS', () => {
  it('the collections it offers', () => {
    expect(Object.keys(MCP_OPTIONS.collections ?? {})).toEqual([
      'posts',
      'authors',
      'media',
      'social-posts',
      'social-accounts',
    ]);
  });

  it('blog posts are drafts only', () => {
    expect(MCP_OPTIONS.collections?.posts?.enabled).toEqual({
      find: true,
      create: true,
      update: true,
      delete: false,
    });
  });

  it('authors are drafts only', () => {
    expect(MCP_OPTIONS.collections?.authors?.enabled).toEqual({
      find: true,
      create: true,
      update: true,
      delete: false,
    });
  });

  it('media may be found and edited, never uploaded or deleted', () => {
    expect(MCP_OPTIONS.collections?.media?.enabled).toEqual({
      find: true,
      create: false,
      update: true,
      delete: false,
    });
  });

  it('social posts are drafts only', () => {
    expect(MCP_OPTIONS.collections?.['social-posts']?.enabled).toEqual({
      find: true,
      create: true,
      update: true,
      delete: false,
    });
  });

  it('social accounts may only be read', () => {
    expect(MCP_OPTIONS.collections?.['social-accounts']?.enabled).toEqual({
      find: true,
      create: false,
      update: false,
      delete: false,
    });
  });

  it('the server calls itself cms 1.0.0', () => {
    expect(MCP_OPTIONS.mcp?.serverOptions?.serverInfo).toEqual({ name: 'cms', version: '1.0.0' });
  });

  it('no experimental tools', () => {
    expect(MCP_OPTIONS.experimental).toBeUndefined();
  });
});

describe('overrideApiKeyCollection', () => {
  it('keeps the slug', () => {
    expect(overridden().slug).toEqual('payload-mcp-api-keys');
  });

  it('files the collection under Settings', () => {
    expect(overridden().admin?.group).toEqual('Settings');
  });

  it('keeps the other admin options', () => {
    expect(overridden().admin?.useAsTitle).toEqual('label');
  });

  it('replaces read, update and delete access and keeps create', () => {
    const original = API_KEY_COLLECTION.access;
    const access = overridden().access;
    expect([
      access?.read === original?.read,
      access?.update === original?.update,
      access?.delete === original?.delete,
      access?.create === original?.create,
    ]).toEqual([false, false, false, true]);
  });

  it('the user field, with its own create and update access', () => {
    expect(fieldNamed(overridden().fields, 'user')).toEqual({
      name: 'user',
      type: 'relationship',
      relationTo: 'users',
      access: { create: expect.any(Function), update: expect.any(Function) },
    });
  });

  it('leaves the other fields alone', () => {
    expect(overridden().fields[0]).toEqual({ name: 'label', type: 'text' });
  });

  it('a collection without a user field keeps its fields', () => {
    expect(overridden(WITHOUT_USER).fields).toEqual(WITHOUT_USER.fields);
  });

  it('an administrator reads every key', async () => {
    expect(await accessOf('read')(accessArg({ id: 1, role: 'admin' }))).toBe(true);
  });

  it('an administrator updates every key', async () => {
    expect(await accessOf('update')(accessArg({ id: 1, role: 'admin' }))).toBe(true);
  });

  it('an administrator deletes every key', async () => {
    expect(await accessOf('delete')(accessArg({ id: 1, role: 'admin' }))).toBe(true);
  });

  it('an editor reads only their own keys', async () => {
    expect(await accessOf('read')(accessArg({ id: 2, role: 'editor' }))).toEqual({ user: { equals: 2 } });
  });

  it('an editor updates only their own keys', async () => {
    expect(await accessOf('update')(accessArg({ id: 2, role: 'editor' }))).toEqual({ user: { equals: 2 } });
  });

  it('an editor deletes only their own keys', async () => {
    expect(await accessOf('delete')(accessArg({ id: 2, role: 'editor' }))).toEqual({ user: { equals: 2 } });
  });

  it('nobody signed in reads no key', async () => {
    expect(await accessOf('read')(accessArg(null))).toBe(false);
  });

  it('nobody signed in updates no key', async () => {
    expect(await accessOf('update')(accessArg(null))).toBe(false);
  });

  it('nobody signed in deletes no key', async () => {
    expect(await accessOf('delete')(accessArg(null))).toBe(false);
  });

  it('an administrator may create a key', async () => {
    expect(await fieldAccessOf('create')(fieldArg({ id: 1, role: 'admin' }))).toBe(true);
  });

  it('an editor may create no key', async () => {
    expect(await fieldAccessOf('create')(fieldArg({ id: 2, role: 'editor' }))).toBe(false);
  });

  it('nobody may move a key to another user', async () => {
    expect(await fieldAccessOf('update')(fieldArg({ id: 1, role: 'admin' }))).toBe(false);
  });
});

describe('gatewayKeyGrants', () => {
  it('every collection the MCP server offers, with the operations it allows', () => {
    expect(gatewayKeyGrants()).toEqual({
      posts: { find: true, create: true, update: true },
      authors: { find: true, create: true, update: true },
      media: { find: true, update: true },
      socialPosts: { find: true, create: true, update: true },
      socialAccounts: { find: true },
    });
  });
});
