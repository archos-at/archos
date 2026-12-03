import type { CollectionConfig, Field } from 'payload';
import { describe, expect, it } from 'vitest';
import { MCP_OPTIONS } from '../src/mcp';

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

const overridden = (): CollectionConfig => {
  const override = MCP_OPTIONS.overrideApiKeyCollection;
  if (!override) throw new Error('MCP_OPTIONS.overrideApiKeyCollection is missing');
  return override(API_KEY_COLLECTION);
};

const fieldNamed = (fields: Field[], name: string): Field => {
  const field = fields.find((candidate) => 'name' in candidate && candidate.name === name);
  if (!field) throw new Error(`no field ${name}`);
  return field;
};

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
});
