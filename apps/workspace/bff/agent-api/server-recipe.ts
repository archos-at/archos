import { SERVER_MOUNT } from '@/lib/file-server/wire'
import type { AgentPrincipal } from './principal'
import { SCRIPT_READ, SCRIPT_RUN, offersScriptRun } from './script-run-offer'

type Asking = Pick<AgentPrincipal, 'credential' | 'door'>

const inputOf = (projectId: string) => `{ projectId: "${projectId}", path: "${SERVER_MOUNT}", ...input }`

const FROM_OUTSIDE = (projectId: string) => `const server = (input) => tools.files_browse(${inputOf(projectId)})`

const FROM_INSIDE = (projectId: string) => `import tools from "agent-tools"
const server = async (input) => (await tools.call_operation({ name: "files-browse", input: ${inputOf(projectId)} })).data.result`

/** The whole way over the office’s server, ready to send, so that nobody has to look up how to ask it. */
export function serverRecipe(asking: Asking, projectId: string): string {
  const outside = offersScriptRun(asking)
  const look = outside ? 'tools.document_look({ projectId, document: path, page: 1 })' : 'document-look with `document` the path'
  return [
    `Look there next with one ${outside ? SCRIPT_READ : 'script'}, as it stands here with your words in it; it needs no search-operations and no describe-operation:`,
    `${(outside ? FROM_OUTSIDE : FROM_INSIDE)(projectId)}
export default async () => {
  const [said, named] = await Promise.all([
    server({ how: "grep", mode: "regex", pattern: "<word>|<its other name>", output_mode: "content", context: 1 }),
    server({ how: "glob", pattern: "**/*{<word>,<other>}*", sort: "newest" }),
  ])
  return { said: said.files, named: named.files, notSearched: said.without_text }
}`,
    'Then in one script `server({ how: "read", paths: [/* up to 100 */] })`: `files: [{ path, url, text: [{ page, text }], problem }]`. ' +
      `\`notSearched\` names scans, plotted plans and files that are damaged or locked: \`read\` says which is which. Return ${look} of the likely ones and see them.`,
    `Only when the person wants a file in the project: document-upload { as: "server", projectId, paths, idempotencyKey }${outside ? `, in a ${SCRIPT_RUN}` : ''}. ` +
      'Which of several plans counts, filling a project, what is new since a day: skill://office-server-files/SKILL.md.',
  ].join('\n')
}
