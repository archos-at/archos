// AUTO-GENERATED from the Python sources named below — do not edit; run `uv run python scripts/generate/agent_host_contract.py`

/** The seconds a chat turn runs before the socket ends it, where the deploy sets no `CHAT_TURN_DEADLINE_SECONDS`: `TURN_DEADLINE_SECONDS` in `apps/agent-host/src/agent_host/chat_turn.py`. */
export const CHAT_TURN_DEADLINE_SECONDS = 2700.0 as const

/** The frame types the agent host hands over as a turn's steps: `STEP_FRAME_TYPES` in `apps/agent-host/src/agent_host/turn_record.py`. */
export const STEP_FRAME_TYPES = ["STEP_FINISHED", "STEP_STARTED", "SUBAGENT_ERROR", "SUBAGENT_FINISHED", "SUBAGENT_STARTED"] as const

/** The `CUSTOM` frame names it hands over as steps too: `STEP_CUSTOM_NAMES` in `apps/agent-host/src/agent_host/turn_record.py`. */
export const STEP_CUSTOM_NAMES = ["steer_applied", "steer_received"] as const

/** The most step rows the agent host keeps of one turn: `MAX_STEP_ROWS` in `apps/agent-host/src/agent_host/turn_record.py`. */
export const MAX_STEP_ROWS = 2400 as const

/** The most step frames it hands over for one turn: `MAX_STEP_FRAMES` in `apps/agent-host/src/agent_host/turn_record.py`. */
export const MAX_STEP_FRAMES = 7200 as const

/** The most proposals one script run files, the agent's and an MCP client's alike: `RUN_PROPOSAL_CAP` in `packages/agent/src/agent/tools/workspace/client.py`. */
export const RUN_PROPOSAL_CAP = 20 as const
