import { z } from 'zod'

export const fileRunParams = (kind: 'move' | 'copy' | 'bin' | 'bin-entries') =>
  z.object({ runId: z.guid().describe(`The run’s \`id\`, as file-run-start \`kind: ${kind}\` answered it.`) })
