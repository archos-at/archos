import type { WantedFolder } from '../config/config.ts'

/** `Projekte=/srv/Projekte`, or only the way to the folder, which then keeps its own name. */
export function folderArgument(written: string): WantedFolder {
  const [, name, path] = written.match(/^([^\\/=]+)=(.+)$/s) ?? []
  return name && path ? { name: name.trim(), path } : { path: written }
}
