import { writeFileSync } from 'node:fs'
import { join, relative } from 'node:path'
import type { Reporter, TestModule } from 'vitest/node'

export default class DurationReporter implements Reporter {
  private readonly times = new Map<string, number>()
  private root = ''

  onInit(vitest: { config: { root: string } }): void {
    this.root = vitest.config.root
  }

  onTestModuleEnd(module: TestModule): void {
    const d = module.diagnostic()
    const total = d.environmentSetupDuration + d.prepareDuration + d.setupDuration + d.collectDuration + d.duration
    const path = relative(this.root, module.moduleId).replace(/\\/g, '/')
    this.times.set(path, Math.max(10, Math.round(total / 10) * 10))
  }

  onTestRunEnd(): void {
    const sorted = Object.fromEntries([...this.times].sort(([a], [b]) => (a < b ? -1 : 1)))
    writeFileSync(join(this.root, 'tests', 'vitest-durations.json'), `${JSON.stringify(sorted, null, 1)}\n`)
    console.log(`vitest-durations.json: ${this.times.size} files`)
  }
}
