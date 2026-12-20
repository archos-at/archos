import { readFileSync, readdirSync, statSync } from 'node:fs'
import { join, relative } from 'node:path'
import { compile } from './src/index.mjs'

const INPUT_FOLDERS = ['fonts', 'assets', 'templates']

function filesUnder(root, dir) {
  return readdirSync(dir)
    .sort()
    .flatMap((name) => {
      const path = join(dir, name)
      return statSync(path).isDirectory() ? filesUnder(root, path) : [[relative(root, path).split('\\').join('/'), readFileSync(path)]]
    })
}

export function readSource(dir, { design } = {}) {
  const present = (folder) => readdirSync(dir).includes(folder)
  return {
    design: design ?? JSON.parse(readFileSync(join(dir, 'design.json'), 'utf8')),
    readme: readFileSync(join(dir, 'README.md'), 'utf8'),
    files: new Map(INPUT_FOLDERS.filter(present).flatMap((folder) => filesUnder(dir, join(dir, folder)))),
  }
}

export function compiledFolder(dir, { design, scope = 'platform' } = {}) {
  const source = readSource(dir, { design })
  const { files } = compile({ ...source, scope })
  return new Map([
    ['design.json', `${JSON.stringify(source.design, null, 2)}\n`],
    ['README.md', source.readme],
    ...source.files,
    ...files,
  ])
}
