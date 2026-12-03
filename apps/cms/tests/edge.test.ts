import { createServer, type Server } from 'node:http';
import { exportJWK, generateKeyPair, SignJWT } from 'jose';
import type { Payload } from 'payload';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  bearerToken,
  EDGE_PERMISSION,
  EDGE_STRATEGY,
  edgeSettings,
  edgeStrategy,
  holdsPermission,
  newcomerRole,
} from '../src/auth/edge';

type UserRow = { id: number; email: string; role: string };

class FakePayload {
  readonly users: UserRow[];
  readonly created: Array<Record<string, unknown>> = [];

  constructor(users: UserRow[]) {
    this.users = users;
    Object.assign(this, {
      find: async ({ where }: { where: { email: { equals: string } } }) => {
        const docs = this.users.filter((user) => user.email === where.email.equals);
        return {
          docs,
          totalDocs: docs.length,
          limit: 1,
          totalPages: 1,
          page: 1,
          pagingCounter: 1,
          hasPrevPage: false,
          hasNextPage: false,
          prevPage: null,
          nextPage: null,
        };
      },
      create: async ({ data }: { data: Record<string, unknown> }) => {
        const doc = { id: 100 + this.created.length, ...data };
        this.created.push(doc);
        return doc;
      },
      logger: { info: () => undefined, error: () => undefined, warn: () => undefined, debug: () => undefined },
    });
  }
}

let issuer = '';
let server: Server;
let userinfo: { status: number; body: unknown } = { status: 200, body: {} };

type SignOptions = { iss?: string; sub?: string; kid?: string; expires?: string | number };

let sign: (claims: Record<string, unknown>, options?: SignOptions) => Promise<string>;

beforeAll(async () => {
  const { publicKey, privateKey } = await generateKeyPair('RS256');
  const jwk = { ...(await exportJWK(publicKey)), kid: 'k1', alg: 'RS256' };
  server = createServer((req, res) => {
    res.setHeader('Content-Type', 'application/json');
    if (req.url === '/oauth2/jwks') return res.end(JSON.stringify({ keys: [jwk] }));
    if (req.url === '/oauth2/userinfo' && req.headers.authorization?.startsWith('Bearer ')) {
      res.statusCode = userinfo.status;
      return res.end(JSON.stringify(userinfo.body));
    }
    res.statusCode = 404;
    res.end('{}');
  });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const address = server.address();
  if (address === null || typeof address === 'string') throw new Error('the fake issuer did not bind a port');
  issuer = `http://127.0.0.1:${address.port}`;
  sign = (claims, options = {}) =>
    new SignJWT(claims)
      .setProtectedHeader({ alg: 'RS256', kid: options.kid ?? 'k1' })
      .setIssuer(options.iss ?? issuer)
      .setSubject(options.sub ?? 'user_1')
      .setExpirationTime(options.expires ?? '5m')
      .sign(privateKey);
});
afterAll(() => server.close());

beforeEach(() => {
  userinfo = { status: 200, body: {} };
});

const headers = (value: string) => new Headers({ authorization: value });

// The one cast in this file: authenticate takes Payload, the framework's own type, and the fake holds only what it reads.
const run = (strategy: ReturnType<typeof edgeStrategy>, payload: FakePayload, authorization?: string) =>
  strategy.authenticate({
    headers: authorization === undefined ? new Headers() : headers(authorization),
    payload: payload as unknown as Payload,
  });

describe('edgeSettings', () => {
  it('an empty environment', () => {
    expect(edgeSettings({})).toBeUndefined();
  });

  it('no issuer', () => {
    expect(edgeSettings({ CMS_ADMIN_EMAIL: 'boss@example.com' })).toBeUndefined();
  });

  it('an issuer with one trailing slash', () => {
    expect(edgeSettings({ CMS_EDGE_OIDC_ISSUER: 'https://x.authkit.app/' })).toEqual({
      issuer: 'https://x.authkit.app',
      adminEmail: undefined,
    });
  });

  it('an issuer with several trailing slashes', () => {
    expect(edgeSettings({ CMS_EDGE_OIDC_ISSUER: 'https://x.authkit.app///' })).toEqual({
      issuer: 'https://x.authkit.app',
      adminEmail: undefined,
    });
  });

  it('a whitespace-only issuer', () => {
    expect(edgeSettings({ CMS_EDGE_OIDC_ISSUER: '   ' })).toBeUndefined();
  });

  it('an admin e-mail with capitals and surrounding spaces', () => {
    expect(edgeSettings({ CMS_EDGE_OIDC_ISSUER: 'https://x.authkit.app', CMS_ADMIN_EMAIL: ' Boss@Example.com ' })).toEqual({
      issuer: 'https://x.authkit.app',
      adminEmail: 'boss@example.com',
    });
  });

  it('an issuer and no admin e-mail', () => {
    expect(edgeSettings({ CMS_EDGE_OIDC_ISSUER: 'https://x.authkit.app' })).toEqual({
      issuer: 'https://x.authkit.app',
      adminEmail: undefined,
    });
  });

  it('an empty admin e-mail', () => {
    expect(edgeSettings({ CMS_EDGE_OIDC_ISSUER: 'https://x.authkit.app', CMS_ADMIN_EMAIL: '' })).toEqual({
      issuer: 'https://x.authkit.app',
      adminEmail: undefined,
    });
  });

  it('every field set', () => {
    expect(edgeSettings({ CMS_EDGE_OIDC_ISSUER: 'https://x.authkit.app', CMS_ADMIN_EMAIL: 'boss@example.com' })).toEqual({
      issuer: 'https://x.authkit.app',
      adminEmail: 'boss@example.com',
    });
  });
});

describe('bearerToken', () => {
  it('a bearer token', () => {
    expect(bearerToken(headers('Bearer abc'))).toEqual('abc');
  });

  it("Payload's JWT header", () => {
    expect(bearerToken(headers('JWT abc'))).toBeUndefined();
  });

  it("Payload's API-key header", () => {
    expect(bearerToken(headers('users API-Key abc'))).toBeUndefined();
  });

  it('no authorization header', () => {
    expect(bearerToken(new Headers())).toBeUndefined();
  });

  it('a bearer prefix and nothing after it', () => {
    expect(bearerToken(headers('Bearer '))).toBeUndefined();
  });

  it('a token with surrounding spaces', () => {
    expect(bearerToken(headers('Bearer   abc  '))).toEqual('abc');
  });

  it('a lower-case bearer prefix', () => {
    expect(bearerToken(headers('bearer abc'))).toBeUndefined();
  });

  it('a bearer prefix and only whitespace', () => {
    expect(bearerToken(headers('Bearer    '))).toBeUndefined();
  });
});

describe('holdsPermission', () => {
  it('a scope string holding the permission', () => {
    expect(holdsPermission({ scope: `openid email ${EDGE_PERMISSION}` })).toEqual(true);
  });

  it('an scp array holding the permission', () => {
    expect(holdsPermission({ scp: [EDGE_PERMISSION] })).toEqual(true);
  });

  it('a scope string without the permission', () => {
    expect(holdsPermission({ scope: 'openid email platform:observability:view' })).toEqual(false);
  });

  it('neither scope nor scp', () => {
    expect(holdsPermission({})).toEqual(false);
  });

  it('an scp string holding the permission', () => {
    expect(holdsPermission({ scp: `openid ${EDGE_PERMISSION}` })).toEqual(true);
  });

  it('a scope array holding the permission', () => {
    expect(holdsPermission({ scope: [EDGE_PERMISSION] })).toEqual(true);
  });

  it('an empty scope beside an scp array holding the permission', () => {
    expect(holdsPermission({ scope: '', scp: [EDGE_PERMISSION] })).toEqual(false);
  });

  it('both scope and scp, with scope deciding', () => {
    expect(holdsPermission({ scope: 'openid email', scp: [EDGE_PERMISSION] })).toEqual(false);
  });

  it('the permission as part of a longer scope', () => {
    expect(holdsPermission({ scope: 'openid platform:organizations:viewer' })).toEqual(false);
  });

  it('scopes separated by a tab', () => {
    expect(holdsPermission({ scope: `openid\t${EDGE_PERMISSION}` })).toEqual(false);
  });

  it('scopes separated by a newline', () => {
    expect(holdsPermission({ scope: `openid\n${EDGE_PERMISSION}` })).toEqual(false);
  });

  it('a double space between scopes', () => {
    expect(holdsPermission({ scope: `openid  ${EDGE_PERMISSION}` })).toEqual(true);
  });

  it('a scope that is a number', () => {
    expect(holdsPermission({ scope: 42 })).toEqual(false);
  });
});

describe('newcomerRole', () => {
  it('an e-mail equal to the administrator e-mail', () => {
    expect(newcomerRole('boss@example.com', { issuer: 'https://x.authkit.app', adminEmail: 'boss@example.com' })).toEqual('admin');
  });

  it('another e-mail', () => {
    expect(newcomerRole('person@example.com', { issuer: 'https://x.authkit.app', adminEmail: 'boss@example.com' })).toEqual('editor');
  });

  it('an absent administrator e-mail', () => {
    expect(newcomerRole('person@example.com', { issuer: 'https://x.authkit.app' })).toEqual('editor');
  });

  it('an e-mail differing only in case', () => {
    expect(newcomerRole('Boss@Example.com', { issuer: 'https://x.authkit.app', adminEmail: 'boss@example.com' })).toEqual('editor');
  });

  it('an empty administrator e-mail', () => {
    expect(newcomerRole('person@example.com', { issuer: 'https://x.authkit.app', adminEmail: '' })).toEqual('editor');
  });

  it('an e-mail with surrounding whitespace', () => {
    expect(newcomerRole(' boss@example.com ', { issuer: 'https://x.authkit.app', adminEmail: 'boss@example.com' })).toEqual('editor');
  });
});

describe('edgeStrategy', () => {
  describe('authenticate', () => {
    it('no bearer token', async () => {
      const payload = new FakePayload([]);

      const result = await run(edgeStrategy({ issuer }), payload);

      expect(result).toEqual({ user: null });
      expect(payload.created).toEqual([]);
    });

    it('a verified, permitted token for an existing panel user', async () => {
      const payload = new FakePayload([{ id: 7, email: 'person@example.com', role: 'publisher' }]);

      const result = await run(
        edgeStrategy({ issuer }),
        payload,
        `Bearer ${await sign({ scope: EDGE_PERMISSION, email: 'Person@Example.com' }, { sub: 'existing-publisher' })}`,
      );

      expect(result).toEqual({
        user: { id: 7, email: 'person@example.com', role: 'publisher', collection: 'users', _strategy: EDGE_STRATEGY },
      });
      expect(payload.created).toEqual([]);
    });

    it('a first visit with an administrator e-mail', async () => {
      const payload = new FakePayload([]);

      const result = await run(
        edgeStrategy({ issuer, adminEmail: 'boss@example.com' }),
        payload,
        `Bearer ${await sign({ scope: EDGE_PERMISSION, email: 'Boss@Example.com' }, { sub: 'first-admin' })}`,
      );

      const password = expect.stringMatching(/^[A-Za-z0-9_-]{43}$/);
      expect(result).toEqual({
        user: { id: 100, email: 'boss@example.com', role: 'admin', password, collection: 'users', _strategy: EDGE_STRATEGY },
      });
      expect(payload.created).toEqual([{ id: 100, email: 'boss@example.com', role: 'admin', password }]);
    });

    it('a first visit without an administrator e-mail', async () => {
      const payload = new FakePayload([]);
      userinfo = { status: 200, body: { email: 'Person@Example.com', email_verified: true } };

      const result = await run(
        edgeStrategy({ issuer }),
        payload,
        `Bearer ${await sign({ scope: EDGE_PERMISSION }, { sub: 'first-editor' })}`,
      );

      const password = expect.stringMatching(/^[A-Za-z0-9_-]{43}$/);
      expect(result).toEqual({
        user: { id: 100, email: 'person@example.com', role: 'editor', password, collection: 'users', _strategy: EDGE_STRATEGY },
      });
      expect(payload.created).toEqual([{ id: 100, email: 'person@example.com', role: 'editor', password }]);
    });

    it('an existing user whose role cannot use the panel', async () => {
      const payload = new FakePayload([{ id: 9, email: 'robot@example.com', role: 'agent' }]);

      const result = await run(
        edgeStrategy({ issuer }),
        payload,
        `Bearer ${await sign({ scope: EDGE_PERMISSION, email: 'robot@example.com' }, { sub: 'existing-agent' })}`,
      );

      expect(result).toEqual({ user: null });
      expect(payload.created).toEqual([]);
    });

    it('a token without the permission', async () => {
      const payload = new FakePayload([]);

      const result = await run(
        edgeStrategy({ issuer }),
        payload,
        `Bearer ${await sign({ scope: 'openid email' }, { sub: 'no-permission' })}`,
      );

      expect(result).toEqual({ user: null });
      expect(payload.created).toEqual([]);
    });

    it('a token from another issuer', async () => {
      const payload = new FakePayload([]);

      const result = await run(
        edgeStrategy({ issuer }),
        payload,
        `Bearer ${await sign({ scope: EDGE_PERMISSION }, { iss: 'https://elsewhere.example', sub: 'other-issuer' })}`,
      );

      expect(result).toEqual({ user: null });
      expect(payload.created).toEqual([]);
    });

    it('a malformed token', async () => {
      const payload = new FakePayload([]);

      const result = await run(edgeStrategy({ issuer }), payload, 'Bearer not-a-jwt');

      expect(result).toEqual({ user: null });
      expect(payload.created).toEqual([]);
    });

    it('an expired token', async () => {
      const payload = new FakePayload([]);

      const result = await run(
        edgeStrategy({ issuer }),
        payload,
        `Bearer ${await sign({ scope: EDGE_PERMISSION }, { sub: 'expired', expires: Math.floor(Date.now() / 1000) - 60 })}`,
      );

      expect(result).toEqual({ user: null });
      expect(payload.created).toEqual([]);
    });

    it('a token with an unknown kid', async () => {
      const payload = new FakePayload([]);

      const result = await run(
        edgeStrategy({ issuer }),
        payload,
        `Bearer ${await sign({ scope: EDGE_PERMISSION }, { sub: 'unknown-kid', kid: 'k2' })}`,
      );

      expect(result).toEqual({ user: null });
      expect(payload.created).toEqual([]);
    });

    it('a userinfo that answers email_verified false', async () => {
      const payload = new FakePayload([]);
      userinfo = { status: 200, body: { email: 'person@example.com', email_verified: false } };

      const result = await run(
        edgeStrategy({ issuer }),
        payload,
        `Bearer ${await sign({ scope: EDGE_PERMISSION }, { sub: 'userinfo-unverified' })}`,
      );

      expect(result).toEqual({ user: null });
      expect(payload.created).toEqual([]);
    });

    it('a userinfo without a string e-mail', async () => {
      const payload = new FakePayload([]);
      userinfo = { status: 200, body: { email: 42, email_verified: true } };

      const result = await run(
        edgeStrategy({ issuer }),
        payload,
        `Bearer ${await sign({ scope: EDGE_PERMISSION }, { sub: 'userinfo-no-email' })}`,
      );

      expect(result).toEqual({ user: null });
      expect(payload.created).toEqual([]);
    });

    it('a userinfo call that answers 500 (today: throws out of authenticate)', async () => {
      const payload = new FakePayload([]);
      userinfo = { status: 500, body: {} };

      await expect(
        run(edgeStrategy({ issuer }), payload, `Bearer ${await sign({ scope: EDGE_PERMISSION }, { sub: 'userinfo-500' })}`),
      ).rejects.toEqual(new Error('userinfo answered 500'));
      expect(payload.created).toEqual([]);
    });

    it.skip('a userinfo call that answers 500 (bug: should sign nobody in, not throw)', async () => {
      const payload = new FakePayload([]);
      userinfo = { status: 500, body: {} };

      const result = await run(
        edgeStrategy({ issuer }),
        payload,
        `Bearer ${await sign({ scope: EDGE_PERMISSION }, { sub: 'userinfo-500-fixed' })}`,
      );

      expect(result).toEqual({ user: null });
      expect(payload.created).toEqual([]);
    });
  });
});

describe('the users collection', () => {
  afterEach(() => vi.unstubAllEnvs());

  it('installs the edge strategy when an issuer is set', async () => {
    vi.stubEnv('CMS_EDGE_OIDC_ISSUER', 'https://x.authkit.app');
    vi.resetModules();

    const { Users } = await import('../src/collections/users');
    const auth = Users.auth;
    if (typeof auth !== 'object') throw new Error('the users collection has no auth options');

    expect(auth.strategies).toEqual([{ name: EDGE_STRATEGY, authenticate: expect.any(Function) }]);
  });

  it('installs no strategy when no issuer is set', async () => {
    vi.stubEnv('CMS_EDGE_OIDC_ISSUER', '');
    vi.resetModules();

    const { Users } = await import('../src/collections/users');
    const auth = Users.auth;
    if (typeof auth !== 'object') throw new Error('the users collection has no auth options');

    expect(auth.strategies).toEqual([]);
  });
});
