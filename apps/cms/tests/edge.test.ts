import assert from 'node:assert/strict';
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { exportJWK, generateKeyPair, SignJWT } from 'jose';
import type { Payload } from 'payload';
import { afterAll, beforeAll, describe, expect, it, test } from 'vitest';
import { bearerToken, EDGE_PERMISSION, edgeSettings, edgeStrategy, holdsPermission, newcomerRole } from '../src/auth/edge';
import { gatewayKeyGrants } from '../src/provision';

let issuer = '';
let server: Server;
let sign: (claims: Record<string, unknown>, iss?: string) => Promise<string>;

beforeAll(async () => {
  const { publicKey, privateKey } = await generateKeyPair('RS256');
  const jwk = { ...(await exportJWK(publicKey)), kid: 'k1', alg: 'RS256' };
  server = createServer((req, res) => {
    res.setHeader('Content-Type', 'application/json');
    if (req.url === '/oauth2/jwks') return res.end(JSON.stringify({ keys: [jwk] }));
    if (req.url === '/oauth2/userinfo' && req.headers.authorization?.startsWith('Bearer ')) {
      return res.end(JSON.stringify({ sub: 'user_1', email: 'Person@Example.com', email_verified: true }));
    }
    res.statusCode = 404;
    res.end('{}');
  });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  issuer = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  sign = (claims, iss = issuer) =>
    new SignJWT(claims).setProtectedHeader({ alg: 'RS256', kid: 'k1' }).setIssuer(iss).setSubject('user_1').setExpirationTime('5m').sign(privateKey);
});
afterAll(() => server.close());

function fakePayload(users: Array<{ id: number; email: string; role: string }>) {
  const created: Array<Record<string, unknown>> = [];
  const payload = {
    find: async ({ where }: { where: { email: { equals: string } } }) => ({ docs: users.filter((u) => u.email === where.email.equals) }),
    create: async ({ data }: { data: Record<string, unknown> }) => {
      const doc = { id: 100 + created.length, ...data };
      created.push(doc);
      return doc;
    },
    logger: { info: () => undefined },
  };
  return { payload: payload as unknown as Payload, created };
}

const headers = (value: string) => new Headers({ authorization: value });
const run = (strategy: ReturnType<typeof edgeStrategy>, payload: Payload, auth: string) =>
  strategy.authenticate({ headers: headers(auth), payload, isGraphQL: false, canSetHeaders: false, strategyName: 'edge-oidc' } as never);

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

test('a gated token signs in the CMS user with that e-mail, in the role the CMS gives them', async () => {
  const { payload, created } = fakePayload([{ id: 7, email: 'person@example.com', role: 'publisher' }]);
  const result = await run(edgeStrategy({ issuer }), payload, `Bearer ${await sign({ scope: `openid ${EDGE_PERMISSION}` })}`);
  assert.equal(result.user?.id, 7);
  assert.equal((result.user as { role?: string } | null)?.role, 'publisher');
  assert.equal(result.user?.collection, 'users');
  assert.equal(created.length, 0);
});

test("a person's first visit creates their CMS user", async () => {
  const { payload, created } = fakePayload([]);
  const result = await run(edgeStrategy({ issuer, adminEmail: 'person@example.com' }), payload, `Bearer ${await sign({ scope: EDGE_PERMISSION, email: 'Person@Example.com' })}`);
  assert.equal((result.user as { role?: string } | null)?.role, 'admin');
  assert.equal(created[0]?.email, 'person@example.com');
});

test('nothing without the permission, from another issuer, or for a robot account', async () => {
  const { payload } = fakePayload([{ id: 9, email: 'person@example.com', role: 'website' }]);
  const strategy = edgeStrategy({ issuer });
  assert.equal((await run(strategy, payload, `Bearer ${await sign({ scope: 'openid email' })}`)).user, null);
  assert.equal((await run(strategy, payload, `Bearer ${await sign({ scope: EDGE_PERMISSION }, 'https://elsewhere.example')}`)).user, null);
  assert.equal((await run(strategy, payload, `Bearer ${await sign({ scope: EDGE_PERMISSION })}`)).user, null);
  assert.equal((await run(strategy, payload, 'Bearer not-a-jwt')).user, null);
});

test("the gateway's key may do every operation the MCP server offers, and no delete", () => {
  const grants = gatewayKeyGrants();
  assert.deepEqual(grants.posts, { find: true, create: true, update: true });
  assert.deepEqual(grants.socialPosts, { find: true, create: true, update: true });
  assert.deepEqual(grants.socialAccounts, { find: true });
  assert.ok(Object.values(grants).every((ops) => !('delete' in ops)));
});
