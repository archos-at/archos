import { execFile, spawn } from 'node:child_process'
import { win32 } from 'node:path'
import { Problem } from '../config/problem.ts'
import { PRODUCT_NAME, PROGRAM_VERSION } from '../config/product.ts'
import { thisMachine } from '../config/data-folder.ts'
import { type Managed, type Places, PUBLISHER, SERVICE_TITLE, type ServiceState, WEBSITE } from './places.ts'
import { placeProgram } from './program-file.ts'
import { ask, type Ran } from './system.ts'
import { WINDOWS_SCRIPTS } from './windows-scripts.ts'

const LOCAL_SYSTEM = 'S-1-5-18'
const ACCOUNT_REFUSED = 3
const NOT_ALLOWED = 223

const escaped = (value: string): string => value.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')

/** Starts with the computer, and is looked after every minute: a task that already runs is left alone. */
export function task({ program, dataFolder }: Pick<Places, 'program' | 'dataFolder'>, account: string | null): string {
  const principal = account
    ? `<UserId>${escaped(account)}</UserId><LogonType>Password</LogonType><RunLevel>LeastPrivilege</RunLevel>`
    : `<UserId>${LOCAL_SYSTEM}</UserId><RunLevel>HighestAvailable</RunLevel>`
  return `<?xml version="1.0" encoding="UTF-16"?>
<Task version="1.2" xmlns="http://schemas.microsoft.com/windows/2004/02/mit/task">
  <RegistrationInfo><Author>${escaped(PUBLISHER)}</Author><Description>${escaped(SERVICE_TITLE)}</Description></RegistrationInfo>
  <Triggers>
    <BootTrigger><Enabled>true</Enabled></BootTrigger>
    <TimeTrigger><Repetition><Interval>PT1M</Interval><StopAtDurationEnd>false</StopAtDurationEnd></Repetition><StartBoundary>2020-01-01T00:00:00</StartBoundary><Enabled>true</Enabled></TimeTrigger>
  </Triggers>
  <Principals><Principal id="Author">${principal}</Principal></Principals>
  <Settings>
    <MultipleInstancesPolicy>IgnoreNew</MultipleInstancesPolicy>
    <DisallowStartIfOnBatteries>false</DisallowStartIfOnBatteries>
    <StopIfGoingOnBatteries>false</StopIfGoingOnBatteries>
    <AllowHardTerminate>true</AllowHardTerminate>
    <StartWhenAvailable>true</StartWhenAvailable>
    <RunOnlyIfNetworkAvailable>false</RunOnlyIfNetworkAvailable>
    <IdleSettings><StopOnIdleEnd>false</StopOnIdleEnd><RestartOnIdle>false</RestartOnIdle></IdleSettings>
    <AllowStartOnDemand>true</AllowStartOnDemand>
    <Enabled>true</Enabled>
    <Hidden>false</Hidden>
    <RunOnlyIfIdle>false</RunOnlyIfIdle>
    <WakeToRun>false</WakeToRun>
    <ExecutionTimeLimit>PT0S</ExecutionTimeLimit>
    <Priority>6</Priority>
    <RestartOnFailure><Interval>PT1M</Interval><Count>999</Count></RestartOnFailure>
  </Settings>
  <Actions Context="Author"><Exec><Command>${escaped(program)}</Command><Arguments>supervise --data "${escaped(dataFolder)}"</Arguments></Exec></Actions>
</Task>`
}

const powershell = (): string => win32.join(process.env.SystemRoot ?? 'C:\\Windows', 'System32\\WindowsPowerShell\\v1.0\\powershell.exe')
const AS_SCRIPT = ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-Command']

/** Windows PowerShell started below PowerShell 7 would look for its own modules in the other's folders. */
const cleanEnvironment = (): NodeJS.ProcessEnv => Object.fromEntries(Object.entries(process.env).filter(([name]) => name.toLowerCase() !== 'psmodulepath'))

function values({ places, account }: Managed): Record<string, string> {
  return {
    FS_TITLE: SERVICE_TITLE,
    FS_PRODUCT: PRODUCT_NAME,
    FS_PROGRAM: places.program,
    FS_DATA: places.dataFolder,
    FS_VERSION: PROGRAM_VERSION,
    FS_PUBLISHER: PUBLISHER,
    FS_WEBSITE: WEBSITE,
    FS_TASK: task(places, account ? fullName(account.name) : null),
    FS_ACCOUNT: account ? fullName(account.name) : '',
    FS_PASSWORD: account?.password ?? '',
  }
}

const fullName = (name: string): string => (/[\\@]/.test(name) && !name.startsWith('.\\') ? name : `${process.env.COMPUTERNAME ?? '.'}\\${name.replace(/^\.\\/, '')}`)

const run = (script: keyof typeof WINDOWS_SCRIPTS, env: Record<string, string>): Promise<Ran> =>
  ask(powershell(), [...AS_SCRIPT, WINDOWS_SCRIPTS[script]], env, cleanEnvironment())

async function must(script: keyof typeof WINDOWS_SCRIPTS, env: Record<string, string>): Promise<void> {
  const { code, said } = await run(script, env)
  if (code === ACCOUNT_REFUSED) throw new Problem('service_account', { account: env.FS_ACCOUNT ?? '', said })
  if (code !== 0) throw new Problem('service_refused', { command: script, said })
}

function needsAdministrator(places: Places): void {
  if (!thisMachine().administrator) throw new Problem('no_rights', { path: places.program })
}

export async function installOnWindows(managed: Managed): Promise<void> {
  needsAdministrator(managed.places)
  const env = values(managed)
  await must('stop', env)
  await placeProgram(managed.places)
  await must('install', env)
}

export async function removeFromWindows(managed: Managed): Promise<void> {
  needsAdministrator(managed.places)
  const env = values(managed)
  await must('remove', env)
  const broom = spawn(powershell(), [...AS_SCRIPT, WINDOWS_SCRIPTS.removeProgram], {
    env: { ...cleanEnvironment(), ...env },
    cwd: process.env.SystemRoot,
    detached: true,
    stdio: 'ignore',
    windowsHide: true,
  })
  broom.unref()
}

/** It belongs to the administrators or the system, and takes over no rights from the folder above, which might let anybody write. */
export async function isClosedOnWindows(folder: string): Promise<boolean> {
  return (await run('whose', { FS_DATA: folder })).said === 'closed'
}

export async function windowsState(managed: Managed): Promise<ServiceState> {
  const { said } = await run('state', values(managed))
  return said === 'running' || said === 'stopped' ? said : 'absent'
}

export function showVersionInApps(version: string): void {
  if (process.platform !== 'win32') return
  const key = `HKLM\\SOFTWARE\\Microsoft\\Windows\\CurrentVersion\\Uninstall\\${SERVICE_TITLE}`
  execFile('reg.exe', ['add', key, '/v', 'DisplayVersion', '/d', version, '/f'], { windowsHide: true }, () => {})
}

export async function elevated(args: readonly string[]): Promise<number> {
  const { code } = await run('elevate', { FS_PROGRAM: process.execPath, FS_ARGUMENTS: args.map(quoted).join(' ') })
  if (code === NOT_ALLOWED) throw new Problem('no_rights', { path: process.execPath })
  return code
}

export const quoted = (argument: string): string => (/^[^\s"]+$/.test(argument) ? argument : `"${argument.replace(/(\\*)"/g, '$1$1\\"').replace(/(\\+)$/, '$1$1')}"`)
