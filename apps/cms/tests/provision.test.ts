import { describe, expect, it } from 'vitest';
import { gatewayKeyGrants } from '../src/provision';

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
