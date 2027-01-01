import { mkdirSync, mkdtempSync, realpathSync, rmSync, utimesSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { expect, onTestFinished } from 'vitest'
import { type FileServer, type ServerOptions, start } from '../src/server.ts'
import type { ToolErrorCode } from '../src/tools/errors.ts'
import { outputSchemas, type Output, type ToolName } from '../src/tools/schemas.ts'

export function temporaryFolder(): string {
  const folder = realpathSync.native(mkdtempSync(path.join(tmpdir(), 'file-server-')))
  onTestFinished(() => rmSync(folder, { recursive: true, force: true }))
  return folder
}

/** Writes files below `root`; the date is a day of 2026 for those that ask for one. */
export function put(root: string, files: Record<string, string | Buffer>, changed?: string): void {
  for (const [name, content] of Object.entries(files)) {
    const at = path.join(root, name)
    mkdirSync(path.dirname(at), { recursive: true })
    writeFileSync(at, content)
    if (changed) utimesSync(at, new Date(changed), new Date(changed))
  }
}

export interface Office {
  projects: string
  archive: string
  outside: string
  data: string
  server: FileServer
  call<Tool extends ToolName>(name: Tool, args: Record<string, unknown>, options?: Parameters<FileServer['callTool']>[2]): Promise<Output<Tool>>
}

/** An office with two shared folders and something beside them that nobody may reach. */
export function office(options: Partial<ServerOptions> = {}): Office {
  const root = temporaryFolder()
  const [projects, archive, outside, data] = ['Projekte', 'Archiv', 'Personal', 'data'].map((name) => path.join(root, name)) as [string, string, string, string]
  for (const folder of [projects, archive, outside]) mkdirSync(folder)
  const server = start({
    folders: [
      { name: 'Projekte', path: projects, saves: true },
      { name: 'Archiv', path: archive, saves: false },
    ],
    hidden: [],
    dataFolder: data,
    readAhead: false,
    ...options,
  })
  onTestFinished(() => server.stop())
  return {
    projects, archive, outside, data, server,
    async call(name, args, callOptions) {
      const answer = await server.callTool(name, args, callOptions)
      return outputSchemas[name].strict().parse(answer) as never
    },
  }
}

export const failsWith = (code: ToolErrorCode, words = /./) => ({ name: 'ToolError', code, message: expect.stringMatching(words) as string })
