# The backend's front end: `apps/agent-host`

- Access is decided in the BFF. This tier validates the token, verifies the BFF's request envelope and forwards it; it never builds, signs or logs one (ADR-0108).
- Resolve the JWT validator from the `agent_host.validators` entry point, never by import (ADR-0002).
- Background work is a Hatchet task (ADR-0150). Its input holds ids and ciphertext, and it raises to Hatchet `from None`, or the payload lands in Hatchet's log.
- Emit a job phase through `jobs/phase_events.py`, and store a payload through `jobs/payload_crypto.py`.
