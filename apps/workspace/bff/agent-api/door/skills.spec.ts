/**
 * @vitest-environment node
 *
 * The office's skills as MCP skills (the `io.modelcontextprotocol/skills`
 * extension, SEP-2640): every skill `skill-get` reads, its SKILL.md and the
 * files beside it, through the real SDK.
 */
import { webcrypto } from 'node:crypto'
import { createMcpHandler } from '@modelcontextprotocol/server'
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest'
import { parse as parseYaml } from 'yaml'
import { AGENT_KIND } from '@/lib/agent-kind'
import { REGISTRY_FLAG_SLUGS } from '@/lib/authz/feature-flags'
import { serialiseSkillMd, sha256Hex } from '@/lib/skills/folder'
import * as discovery from '../discovery'
import { buildMcpServer, createAgentDoorHandler } from '../mcp-server'
import type { AgentPrincipal } from '../principal'
import { skillAddressOf } from './skills'

const session = {
  userId: 'user_1',
  email: 'a@example.test',
  name: null,
  accessToken: '',
  organizationId: 'org_1',
  organizationMembershipId: 'om_1',
  role: 'admin' as const,
  permissions: [],
  featureFlags: [...REGISTRY_FLAG_SLUGS],
}
const outside: AgentPrincipal = { actor: 'external_agent', credential: 'person', clientId: 'c', scopes: [], session }
const inProduct: AgentPrincipal = { actor: AGENT_KIND, credential: 'turn', clientId: null, scopes: [], session }

beforeAll(() => {
  Object.defineProperty(globalThis, 'crypto', { value: webcrypto, configurable: true })
  vi.stubEnv('REQUIRE_AUTH', 'true')
})

afterAll(() => {
  vi.unstubAllEnvs()
})

afterEach(() => {
  vi.restoreAllMocks()
})

async function rpc(principal: AgentPrincipal, method: string, params: Record<string, unknown> = {}) {
  const handler = createMcpHandler(() => buildMcpServer(principal), { responseMode: 'json' })
  const response = await handler.fetch(
    new Request('https://app.example.test/api/mcp', {
      method: 'POST',
      headers: { 'content-type': 'application/json', accept: 'application/json, text/event-stream' },
      body: JSON.stringify({ jsonrpc: '2.0', id: 1, method, params }),
    }),
  )
  const raw = await response.text()
  const data = raw.split('\n').find((line) => line.startsWith('data:'))
  return JSON.parse(data ? data.slice(5) : raw) as { result?: Record<string, unknown>; error?: { code: number; message: string } }
}

const PPTX = { name: 'pptx', description: 'Making a PowerPoint deck.', metadata: { agents: 'researcher' }, body: '# Decks\n\nRun `scripts/deck.mjs`.' }
const PPTX_MD = serialiseSkillMd(PPTX, PPTX.body)
const SCRIPT = 'export default async function deck() {}\n'
const FONT = new Uint8Array([0, 1, 2, 255])

const PPTX_FILES = [
  { path: 'SKILL.md', size: Buffer.byteLength(PPTX_MD), sha256: sha256Hex(PPTX_MD) },
  { path: 'scripts/deck.mjs', size: Buffer.byteLength(SCRIPT), sha256: sha256Hex(SCRIPT) },
  { path: 'assets/mark.bin', size: FONT.byteLength, sha256: sha256Hex(FONT) },
]

function serveSkills() {
  return vi.spyOn(discovery, 'readOperationBody').mockImplementation(async (_ctx, _name, input) => {
    if (input.view === 'search') {
      return { body: { skills: [{ ...PPTX, origin: 'platform', scope: 'platform', files: PPTX_FILES, lines: [] }], total: 1 } }
    }
    const name = (input.params as { name: string }).name
    if (name !== 'pptx') return { refusal: 'Unknown skill.', status: 404 }
    const file = (input.query as { file?: string } | undefined)?.file
    if (!file) return { body: { skill: { ...PPTX, origin: 'platform', scope: 'platform', files: PPTX_FILES } } }
    const entry = PPTX_FILES.find((candidate) => candidate.path === file)
    if (!entry) return { refusal: 'No such file.', status: 404 }
    if (file === 'SKILL.md') return { body: { file: { skill: 'pptx', ...entry, text: PPTX_MD } } }
    if (file === 'scripts/deck.mjs') return { body: { file: { skill: 'pptx', ...entry, text: SCRIPT } } }
    return { body: { file: { skill: 'pptx', ...entry, base64: Buffer.from(FONT).toString('base64') } } }
  })
}

describe('skill URIs', () => {
  it('address a skill of the person’s reach, and a project’s, by the name its folder carries', () => {
    expect(skillAddressOf('skill://pptx/SKILL.md')).toEqual({ name: 'pptx', path: 'SKILL.md' })
    expect(skillAddressOf('skill://pptx/scripts/deck.mjs')).toEqual({ name: 'pptx', path: 'scripts/deck.mjs' })
    expect(skillAddressOf('skill://projects/p-1/stair-check/SKILL.md')).toEqual({ projectId: 'p-1', name: 'stair-check', path: 'SKILL.md' })
    expect(skillAddressOf('skill://pptx')).toBeNull()
    expect(skillAddressOf('skill://pptx/../x')).toBeNull()
    expect(skillAddressOf('workspace://guide')).toBeNull()
  })
})

describe('the office’s skills as MCP skills, through the real SDK', () => {
  it('lists every skill skill-get reads, its frontmatter that of the SKILL.md it serves and its manifest complete', async () => {
    const read = serveSkills()
    const { result } = await rpc(outside, 'skills/list')
    const skills = result?.skills as { uri: string; frontmatter: Record<string, unknown>; resources: { uri: string; digest: string; size: number }[] }[]
    expect(skills.map((skill) => skill.uri)).toEqual(['skill://pptx/SKILL.md'])
    const frontmatter = parseYaml(/^---\n([\s\S]*?)\n---/.exec(PPTX_MD)![1]) as Record<string, unknown>
    expect(skills[0].frontmatter).toEqual(frontmatter)
    expect(skills[0].resources).toEqual(
      PPTX_FILES.map((file) => ({ uri: `skill://pptx/${file.path}`, digest: `sha256:${file.sha256}`, size: file.size })),
    )
    expect(read).toHaveBeenCalledWith(expect.anything(), 'skill-get', { view: 'search', query: { limit: expect.any(Number) } })
  })

  it('gets one skill by URI, a project’s through skill-get with that project, and refuses an unknown one', async () => {
    const read = serveSkills()
    const got = await rpc(outside, 'skills/get', { uri: 'skill://pptx/SKILL.md' })
    expect((got.result?.skill as { uri: string }).uri).toBe('skill://pptx/SKILL.md')
    await rpc(outside, 'skills/get', { uri: 'skill://projects/0b9f5a54-8c1e-4f61-9b55-3f2a5c1d7e10/pptx/SKILL.md' })
    expect(read).toHaveBeenCalledWith(expect.anything(), 'skill-get', {
      view: 'one',
      params: { name: 'pptx' },
      query: { projectId: '0b9f5a54-8c1e-4f61-9b55-3f2a5c1d7e10' },
    })
    expect((await rpc(outside, 'skills/get', { uri: 'skill://nope/SKILL.md' })).error?.code).toBe(-32602)
  })

  it('reads SKILL.md, a script and a binary file with resources/read, each the bytes its manifest names', async () => {
    serveSkills()
    const skillMd = await rpc(outside, 'resources/read', { uri: 'skill://pptx/SKILL.md' })
    expect((skillMd.result?.contents as { text: string; mimeType: string }[])[0]).toMatchObject({ text: PPTX_MD, mimeType: 'text/markdown' })
    const script = await rpc(outside, 'resources/read', { uri: 'skill://pptx/scripts/deck.mjs' })
    expect((script.result?.contents as { text: string }[])[0].text).toBe(SCRIPT)
    const binary = await rpc(outside, 'resources/read', { uri: 'skill://pptx/assets/mark.bin' })
    expect(Buffer.from((binary.result?.contents as { blob: string }[])[0].blob, 'base64')).toEqual(Buffer.from(FONT))
    expect((await rpc(outside, 'resources/read', { uri: 'skill://pptx/scripts/none.mjs' })).error).toBeDefined()
  })

  it('answers an error, never an empty list or an unknown skill, when the skills could not be read', async () => {
    vi.spyOn(discovery, 'readOperationBody').mockResolvedValue({ refusal: 'Failed on our side: skill-get did not answer.', status: 500 })
    for (const [method, params] of [
      ['skills/list', {}],
      ['skills/get', { uri: 'skill://pptx/SKILL.md' }],
      ['resources/read', { uri: 'skill://pptx/SKILL.md' }],
    ] as const) {
      expect((await rpc(outside, method, params)).error?.code, method).toBe(-32603)
    }
  })

  it('declares the extension in server/discover to an outside agent, never to our own agent’s turn, which loads its skills itself', async () => {
    const extensions = async (principal: AgentPrincipal) => {
      const response = await createAgentDoorHandler(() => undefined).fetch(
        new Request('https://app.example.test/api/mcp', {
          method: 'POST',
          headers: {
            'content-type': 'application/json',
            accept: 'application/json, text/event-stream',
            'mcp-protocol-version': '2026-07-28',
            'mcp-method': 'server/discover',
          },
          body: JSON.stringify({
            jsonrpc: '2.0',
            id: 1,
            method: 'server/discover',
            params: {
              _meta: {
                'io.modelcontextprotocol/protocolVersion': '2026-07-28',
                'io.modelcontextprotocol/clientCapabilities': {},
                'io.modelcontextprotocol/clientInfo': { name: 'spec-host', version: '1' },
              },
            },
          }),
        }),
        { authInfo: { token: '', clientId: principal.clientId ?? '', scopes: [], extra: { principal } } },
      )
      const raw = await response.text()
      const data = raw.split('\n').find((line) => line.startsWith('data:'))
      const body = JSON.parse(data ? data.slice(5) : raw) as { result: { capabilities: { extensions?: Record<string, unknown> } } }
      return body.result.capabilities.extensions ?? {}
    }
    expect(await extensions(outside)).toHaveProperty(['io.modelcontextprotocol/skills'])
    expect(await extensions(inProduct)).not.toHaveProperty(['io.modelcontextprotocol/skills'])
  })
})
