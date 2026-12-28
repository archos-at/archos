import type { Entrance } from './installer'

/** What a NAS takes as a project of its own: apps/file-server/build/container/compose.yaml, filled in. */
export const composeText = (image: string, { code, workspace }: Entrance): string => `services:
  file-server:
    image: ${image}
    container_name: file-server
    hostname: buero-nas
    restart: unless-stopped
    user: "1026:100" # who may read the folders; \`id NAME\` on the NAS shows the numbers
    environment:
      FILE_SERVER_CODE: ${code}
      FILE_SERVER_WORKSPACE: ${workspace}
      FILE_SERVER_HIDE: ""
    volumes:
      - /volume1/Projekte:/folders/Projekte:ro
      - /volume1/Archiv:/folders/Archiv:ro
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
