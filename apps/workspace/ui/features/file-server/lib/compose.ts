import type { Entrance } from './installer'

/** What a NAS takes as a project of its own: apps/file-server/build/container/compose.yaml, filled in. */
export const composeText = (image: string, { code, workspace }: Entrance): string => `services:
  file-server:
    image: ${image}
    container_name: file-server
    hostname: buero-nas
    restart: unless-stopped
    user: "1026:100" # \`id NAME\` on the NAS shows the numbers; the right to read has to belong to this user itself
    # group_add: ["65536"] # or to this group: only one named here counts
    environment:
      FILE_SERVER_CODE: ${code}
      FILE_SERVER_WORKSPACE: ${workspace}
      FILE_SERVER_HIDE: "" # names of folders to leave out everywhere, such as "Personal, Honorar"
    volumes: # on a QNAP the folders begin with /share, such as /share/Projekte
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
