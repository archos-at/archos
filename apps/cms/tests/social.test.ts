import assert from 'node:assert/strict';
import { afterEach, test, vi } from 'vitest';
import { CREATE_POST_MUTATION, createPostInput, sendToBuffer } from '../social/buffer.mjs';
import { handoff } from '../social/handoff.mjs';
import { blogPostPath, shareImageUrl, trackedLink } from '../social/links.mjs';
import { summaryPost } from '../social/release-summaries.mjs';

const SITE = 'https://example.com';
const CMS = 'https://cms.example.com';
const NOW = new Date('2026-11-05T10:00:00Z');

const account = { id: 1, key: 'linkedin-company', network: 'linkedin', maxLength: 3000, publisherChannelId: 'chan-1', active: true };
const blogPost = { id: 7, coverType: 'drawing', cover: 'welcome', publishedAt: '2026-11-01T00:00:00Z', slug: { de: 'willkommen', en: 'welcome' } };
type Built = { input: { text: string; channelId: string; mode: string; dueAt?: string; assets?: unknown[] }; error: string };
const build = (post: object, ctx: { siteUrl: string; cmsPublicUrl: string; now: Date }) => createPostInput(post, ctx) as unknown as Built;
const approved = (extra: Record<string, unknown> = {}) => ({ id: 12345678901, status: 'approved', language: 'de', text: 'Neu im Blog.', linkUrl: null, utmCampaign: null, image: null, scheduledAt: null, account, blogPost, ...extra });

test('a tracked link carries the four UTM parameters and drops old ones', () => {
  const link = new URL(trackedLink('https://example.com/blog/x/?utm_source=old&ref=1', { network: 'linkedin', campaign: 'x', accountId: 'linkedin-company', postId: '1a2b3c4d-9999' }));
  assert.equal(link.searchParams.get('utm_source'), 'linkedin');
  assert.equal(link.searchParams.get('utm_medium'), 'social');
  assert.equal(link.searchParams.get('utm_campaign'), 'x');
  assert.equal(link.searchParams.get('utm_content'), 'linkedin-company-1a2b3c4d');
  assert.equal(link.searchParams.get('ref'), '1');
  assert.equal(blogPostPath('en', 'welcome'), '/en/blog/welcome/');
  assert.equal(shareImageUrl(SITE, 'welcome'), 'https://example.com/media/covers/welcome.png');
});

test('an approved post becomes a queued Buffer post with its tracked link and share image', () => {
  const { input } = build(approved(), { siteUrl: SITE, cmsPublicUrl: CMS, now: NOW });
  assert.equal(input.channelId, 'chan-1');
  assert.equal(input.mode, 'addToQueue');
  assert.match(input.text, /^Neu im Blog\.\n\nhttps:\/\/example\.com\/blog\/willkommen\/\?utm_source=linkedin&utm_medium=social&utm_campaign=willkommen&utm_content=linkedin-company-12345678$/);
  assert.deepEqual(input.assets, [{ image: { url: 'https://example.com/media/covers/welcome.png' } }]);
});

test('a scheduled post goes at its time, and its own image wins over the share image', () => {
  const image = { url: 'http://cms.cms.svc:3000/api/media/file/f1.png', sizes: { share: { url: 'http://cms.cms.svc:3000/api/media/file/f1-1200x630.jpg' } } };
  const { input } = build(approved({ scheduledAt: '2026-11-06T08:00:00Z', image }), { siteUrl: SITE, cmsPublicUrl: CMS, now: NOW });
  assert.equal(input.mode, 'customScheduled');
  assert.equal(input.dueAt, '2026-11-06T08:00:00.000Z');
  assert.deepEqual(input.assets, [{ image: { url: 'https://cms.example.com/api/media/file/f1-1200x630.jpg' } }]);
  const covered = { ...blogPost, coverType: 'image', cover: null, coverImage: { sizes: { share: { url: '/api/media/file/c-1200x630.jpg' } } } };
  const { input: second } = build(approved({ blogPost: covered }), { siteUrl: SITE, cmsPublicUrl: CMS, now: NOW });
  assert.deepEqual(second.assets, [{ image: { url: 'https://cms.example.com/api/media/file/c-1200x630.jpg' } }]);
});

test('nothing is handed over that a person has not approved, or that would break', () => {
  const ctx = { siteUrl: SITE, cmsPublicUrl: CMS, now: NOW };
  assert.match(build(approved({ status: 'in_review' }), ctx).error, /not approved/);
  assert.match(build(approved({ account: { ...account, publisherChannelId: null } }), ctx).error, /by hand/);
  assert.match(build(approved({ scheduledAt: '2026-10-01T00:00:00Z' }), ctx).error, /before the blog post/);
  assert.match(build(approved({ language: 'fr' }), ctx).error, /no fr version/);
  assert.match(build(approved({ blogPost: 7 }), ctx).error, /not live/);
  assert.match(build(approved({ text: 'x'.repeat(2950) }), ctx).error, /over the account's 3000/);
});

test('Buffer answers are read as an id or an error', async () => {
  const reply = (status: number, body: unknown) => (async (url: string, init: { headers: Record<string, string>; body: string }) => {
    assert.equal(url, 'https://api.buffer.com');
    assert.equal(init.headers.Authorization, 'Bearer key');
    assert.equal(JSON.parse(init.body).query, CREATE_POST_MUTATION);
    return { ok: status < 400, status, json: async () => body };
  }) as unknown as typeof fetch;
  assert.deepEqual(await sendToBuffer({}, 'key', reply(200, { data: { createPost: { post: { id: 'p9' } } } })), { id: 'p9' });
  assert.deepEqual(await sendToBuffer({}, 'key', reply(200, { data: { createPost: { message: 'Channel paused' } } })), { error: 'Channel paused' });
  assert.match((await sendToBuffer({}, 'key', reply(401, { errors: [{ message: 'bad key' }] }))).error, /401/);
});

test('a week summary becomes a draft that links the changelog with its own campaign', () => {
  const post = summaryPost('2026-W44', 'Ctrl+K now searches everything.', 'en', SITE);
  assert.deepEqual(post, {
    status: 'draft',
    account: 'linkedin-company',
    language: 'en',
    text: 'Ctrl+K now searches everything.',
    linkUrl: 'https://example.com/en/changelog/',
    utmCampaign: 'changelog-2026-w44',
    sourceRef: 'release-summary:2026-W44:en',
  });
});

test("the CMS client speaks Payload's REST query string and its API-key header", async () => {
  const { cms, query } = await import('../social/cms-client.mjs');
  assert.equal(query({ where: { status: { equals: 'approved' } }, depth: 2 }), '?where%5Bstatus%5D%5Bequals%5D=approved&depth=2');
  const seen: string[] = [];
  const client = cms('http://cms:3100/', 'key', (async (url: string, init: { headers: Record<string, string> }) => {
    seen.push(`${url} ${init.headers.Authorization}`);
    return new Response(JSON.stringify({ docs: [{ id: 1 }] }));
  }) as unknown as typeof fetch);
  assert.deepEqual(await client.find('social-posts'), [{ id: 1 }]);
  assert.deepEqual(seen, ['http://cms:3100/api/social-posts?limit=0 users API-Key key']);
});

const ENV = { CMS_URL: 'http://cms', CMS_SOCIAL_HANDOFF_API_KEY: 'k', SITE_URL: 'https://example.com', CMS_PUBLIC_URL: 'https://cms.example.com', BUFFER_API_KEY: 'b' };
const T0 = new Date('2026-11-11T10:00:00Z');
const LATER = new Date('2026-11-11T11:00:00Z');

type Doc = Record<string, unknown> & { id: number; status: string; updatedAt: string };
type BufferPost = { id: string; text: string; channelId: string; createdAt: string };
type Reply = { status: number; body: unknown };
type World = {
  docs: Doc[];
  bufferPosts: BufferPost[];
  created: number;
  now: Date;
  failPatch?: (data: Record<string, unknown>) => Reply | undefined;
  onCreate?: () => { landed: boolean; reply?: Reply };
  failList?: boolean;
};

const handoffAccount = { id: 1, key: 'linkedin-company', network: 'linkedin', maxLength: 3000, publisherChannelId: 'chan-1', active: true };
const claimedPost = (id: number, extra: Record<string, unknown> = {}): Doc => ({
  id, status: 'approved', language: 'de', text: 'Neu im Blog.', linkUrl: 'https://example.com/x/', blogPost: null, utmCampaign: null, image: null, scheduledAt: null, account: handoffAccount, updatedAt: T0.toISOString(), ...extra,
});

function cmsReply(world: World, method: string, url: URL, body: Record<string, unknown> | undefined): Reply {
  if (method === 'GET') {
    const status = url.searchParams.get('where[status][equals]');
    return { status: 200, body: { docs: world.docs.filter((d) => d.status === status).map((d) => ({ ...d })) } };
  }
  const doc = world.docs.find((d) => String(d.id) === url.pathname.split('/').pop());
  if (!doc || !body) return { status: 404, body: {} };
  const failed = world.failPatch?.(body);
  if (failed) return failed;
  Object.assign(doc, body, { updatedAt: world.now.toISOString() });
  return { status: 200, body: { doc } };
}

function bufferReply(world: World, query: string, variables: { input?: { text: string; channelId: string } }): Reply {
  if (query.includes('createPost')) {
    world.created += 1;
    const { landed, reply } = world.onCreate?.() ?? { landed: true };
    const id = `buf-${world.created}`;
    if (landed && variables.input) world.bufferPosts.unshift({ id, text: variables.input.text, channelId: variables.input.channelId, createdAt: world.now.toISOString() });
    return reply ?? { status: 200, body: { data: { createPost: { post: { id } } } } };
  }
  if (world.failList) return { status: 200, body: { errors: [{ message: 'boom', extensions: { code: 'UNEXPECTED' } }] } };
  if (query.includes('organizations')) return { status: 200, body: { data: { account: { organizations: [{ id: 'org-1' }] } } } };
  return { status: 200, body: { data: { posts: { edges: world.bufferPosts.map((node) => ({ node })), pageInfo: { hasNextPage: false, endCursor: null } } } } };
}

function fake(docs: Doc[]): World {
  const world: World = { docs, bufferPosts: [], created: 0, now: T0 };
  vi.stubGlobal('fetch', async (input: string, init: { method?: string; body?: string }) => {
    const url = new URL(input);
    const body = init.body ? JSON.parse(init.body) : undefined;
    const { status, body: answer } = url.host === 'cms' ? cmsReply(world, init.method ?? 'GET', url, body) : bufferReply(world, body.query, body.variables ?? {});
    return new Response(JSON.stringify(answer), { status });
  });
  return world;
}

async function runHandoff(world: World, now: Date): Promise<string[]> {
  world.now = now;
  const lines: string[] = [];
  await handoff({ apply: true, env: ENV as unknown as NodeJS.ProcessEnv, now, log: (line: string) => lines.push(line) }).catch((error: Error) => lines.push(`died: ${error.message}`));
  return lines;
}

afterEach(() => vi.unstubAllGlobals());

test('a post whose record fails after the send is not sent again: the next run finds it in Buffer', async () => {
  const world = fake([claimedPost(1)]);
  world.failPatch = (data) => (data.status === 'scheduled' ? { status: 500, body: { errors: [{ message: 'database gone' }] } } : undefined);
  await runHandoff(world, T0);
  assert.equal(world.created, 1);
  assert.notEqual(world.docs[0].status, 'approved', 'a post that was sent no longer reads as waiting to be sent');

  world.failPatch = undefined;
  await runHandoff(world, LATER);
  assert.equal(world.created, 1, 'Buffer received the post once');
  assert.equal(world.docs[0].status, 'scheduled');
  assert.equal(world.docs[0].externalId, 'buf-1');
});

test('an answer that does not say whether Buffer took the post leaves it claimed, and the next run reads Buffer', async () => {
  const world = fake([claimedPost(1), claimedPost(2, { text: 'Zweiter.' })]);
  const outcomes = [{ landed: true, reply: { status: 502, body: {} } }, { landed: false, reply: { status: 502, body: {} } }];
  world.onCreate = () => outcomes[world.created - 1];
  await runHandoff(world, T0);
  assert.deepEqual(world.docs.map((d) => d.status), ['sending', 'sending']);

  world.onCreate = undefined;
  await runHandoff(world, LATER);
  assert.equal(world.created, 2, 'neither post was sent a second time');
  assert.deepEqual(world.docs.map((d) => [d.status, d.externalId ?? null]), [['scheduled', 'buf-1'], ['failed', null]]);
  assert.match(String(world.docs[1].publishError), /Buffer holds no post/);
});

test('a claim another run made moments ago is left alone, and one Buffer cannot be asked about stays claimed', async () => {
  const world = fake([claimedPost(1, { status: 'sending' })]);
  const young = await runHandoff(world, new Date(T0.getTime() + 60_000));
  assert.equal(world.docs[0].status, 'sending');
  assert.match(young.join('\n'), /in flight/);

  world.failList = true;
  await runHandoff(world, LATER);
  assert.equal(world.docs[0].status, 'sending');
  assert.equal(world.created, 0);
});

test('a post Buffer refuses is failed with its reason, and a post another run claimed first is not sent', async () => {
  const world = fake([claimedPost(1), claimedPost(2)]);
  world.onCreate = () => ({ landed: false, reply: { status: 200, body: { data: { createPost: { message: 'Channel paused' } } } } });
  let claims = 0;
  world.failPatch = (data) => (data.status === 'sending' && ++claims === 2 ? { status: 409, body: {} } : undefined);
  await runHandoff(world, T0);
  assert.equal(world.created, 1);
  assert.deepEqual(world.docs.map((d) => d.status), ['failed', 'approved']);
  assert.equal(world.docs[0].publishError, 'Channel paused');
});
