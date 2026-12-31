import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { setTimeout as sleep } from 'node:timers/promises'
import { readIfThere } from '../config/private-file.ts'
import { quotedForShell } from './macos.ts'
import { ask } from './system.ts'

const ASKS = ['on run {line, question}', 'do shell script line with prompt question with administrator privileges', 'end run'].flatMap((line) => ['-e', line])
const LOOKS = 240
const LOOK_AGAIN_MS = 250

/** Starts this program once more with an administrator's rights, after the Mac's own question for them, and answers the address of the page it opens. Null when the person says no. */
export async function startedAsAdministrator(args: readonly string[], question: string): Promise<string | null> {
  const folder = mkdtempSync(join(tmpdir(), 'file-server-administrator-'))
  const said = join(folder, 'said')
  const line = `${[process.execPath, ...args].map(quotedForShell).join(' ')} > ${quotedForShell(said)} 2>&1 &`
  try {
    if ((await ask('osascript', [...ASKS, line, question], { LC_ALL: 'en_US.UTF-8' })).code !== 0) return null
    for (let look = 0; look < LOOKS; look += 1) {
      const address = /http:\/\/127\.0\.0\.1:\d+\/\S+(?=\s)/.exec(readIfThere(said) ?? '')?.[0]
      if (address) return address
      await sleep(LOOK_AGAIN_MS)
    }
    return null
  } finally {
    rmSync(folder, { recursive: true, force: true })
  }
}
