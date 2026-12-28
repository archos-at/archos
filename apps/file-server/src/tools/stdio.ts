import { McpServer } from '@modelcontextprotocol/server'
import { serveStdio, StdioServerTransport } from '@modelcontextprotocol/server/stdio'
import { PROGRAM_VERSION } from '../config/product.ts'
import type { FileServer } from '../server.ts'
import { ToolError } from './errors.ts'
import { descriptions, inputSchemas, outputSchemas } from './schemas.ts'

/** What a local client is offered. `send` and `save` carry files over the link and mean nothing without it. */
const OFFERED = ['list', 'glob', 'grep', 'read'] as const

export function mcpServer(callTool: FileServer['callTool'], folderNames: readonly string[]): McpServer {
  const server = new McpServer(
    { name: 'file-server', version: PROGRAM_VERSION },
    { instructions: `The files of an office’s own file server, to look at and not to change. \`folder\` starts with one of the shared folders: ${folderNames.join(', ')}. Start with \`search\` for a question and \`list\` to look around, find files by name with \`glob\` and every place of a wording with \`grep\`, open them with \`read\`.` },
  )
  for (const name of OFFERED) {
    const { title, description, readOnly } = descriptions[name]
    server.registerTool(
      name,
      { title, description, inputSchema: inputSchemas[name], outputSchema: outputSchemas[name], annotations: { readOnlyHint: readOnly, destructiveHint: false, openWorldHint: false } },
      async (args: unknown, context: { mcpReq: { signal: AbortSignal } }) => {
        try {
          const structuredContent = await callTool(name, args, { signal: context.mcpReq.signal })
          return { content: [{ type: 'text' as const, text: JSON.stringify(structuredContent) }], structuredContent }
        } catch (error) {
          const { code, message } = error instanceof ToolError ? error : { code: 'internal', message: 'The program has a fault.' }
          return { isError: true, content: [{ type: 'text' as const, text: `${code}: ${message}` }] }
        }
      },
    )
  }
  return server
}

/** Until the client hangs up. */
export async function overStdio(callTool: FileServer['callTool'], folderNames: readonly string[]): Promise<void> {
  const ended = new Promise<void>((resolve) => {
    process.stdin.once('end', resolve)
    process.stdin.once('close', resolve)
  })
  const connection = serveStdio(() => mcpServer(callTool, folderNames), { transport: new StdioServerTransport() })
  await ended
  await connection.close()
}
