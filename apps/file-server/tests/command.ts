import { fileURLToPath } from 'node:url'

/** The built program when there is one, else the same from its source. */
export const [COMMAND, ...FIRST] = process.env.FILE_SERVER_PROGRAM ? [process.env.FILE_SERVER_PROGRAM] : [process.execPath, fileURLToPath(new URL('../src/cli.ts', import.meta.url))]
