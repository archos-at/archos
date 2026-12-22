# The agent host: `apps/agent-host`

The backend's HTTP and socket front end, and its background jobs. One image, one process role each (ADR-0082):

```bash
PROCESS_ROLE=api dotenv -f deploy/.env run nat serve --config configs/config_oib_openrouter.yml   # HTTP routes
```

`chat` serves the socket and needs its own port beside `api`; `folder-cards-worker` is started through
`apps/agent-host/entrypoint.py`. `PROCESS_ROLE` has no default. A headless caller sends `X-Chat-Mode: headless`.

A background task on Hatchet (ADR-0150):

- carries ids, a priority and `payload_crypto` ciphertext, never plaintext;
- raises only the exception's class and category to Hatchet, `from None`: the message may name a file or a URL;
- is delivered at least once, so it takes the job in `jobs/run_ownership.py` before it runs.

When you rename or remove a `run_agent_job` parameter, name the old key in `RETIRED_PAYLOAD_KEYS` in the same change:
jobs waiting at the upgrade replay the old payload.
