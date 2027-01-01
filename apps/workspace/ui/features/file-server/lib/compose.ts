import type { Entrance } from './installer'

/** What the person has to fill in, said above each line. */
export type ComposeNotes = Record<'user' | 'group' | 'hide' | 'folders', string>

/** What a NAS takes as a project of its own: apps/file-server/build/container/compose.yaml, filled in. */
export const composeText = (image: string, { code, workspace }: Entrance, notes: ComposeNotes): string => `services:
  file-server:
    image: ${image}
    container_name: file-server
    hostname: buero-nas
    restart: unless-stopped
    # ${notes.user}
    user: "1026:100"
    # group_add: ["65536"] # ${notes.group}
    environment:
      FILE_SERVER_CODE: ${code}
      FILE_SERVER_WORKSPACE: ${workspace}
      FILE_SERVER_HIDE: "" # ${notes.hide}
    # ${notes.folders}
    volumes:
      - { type: bind, source: /volume1/Projekte, target: /folders/Projekte, read_only: true, bind: { create_host_path: false } }
      - { type: bind, source: /volume1/Archiv, target: /folders/Archiv, read_only: true, bind: { create_host_path: false } }
      - settings:/data
    read_only: true
    tmpfs: [/tmp]
    cap_drop: [ALL]
    security_opt: ["no-new-privileges:true"]
    pids_limit: 256
    mem_limit: 4g
volumes:
  settings:
`
