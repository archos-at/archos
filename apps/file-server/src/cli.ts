import { main } from './commands/main.ts'
import { isHelper } from './helpers/role.ts'
import { runHelper } from './helpers/run.ts'

if (isHelper()) runHelper()
else
  main(process.argv.slice(2)).then(
    (code) => process.stdout.write('', () => process.exit(code)),
    (error: unknown) => process.stderr.write(`${error instanceof Error ? error.stack : String(error)}\n`, () => process.exit(1)),
  )
