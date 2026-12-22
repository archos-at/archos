# Development Scripts

Helper scripts for developing and running the workspace. `task --list` is the entry point; these are what some tasks call.

## Available Scripts

### `start_server_in_debug_mode.sh` - Server Mode

Starts the FastAPI server for deep research with async job support.

```bash
./scripts/start_server_in_debug_mode.sh
./scripts/start_server_in_debug_mode.sh--port 8080
./scripts/start_server_in_debug_mode.sh --config_file configs/config_oib_openrouter.yml
```

**Options:**

| Option | Description |
|--------|-------------|
| `--port <port>` | Server port (default: 8000) |
| `--config_file <path>` | Use a custom configuration file |

**Available Endpoints:**

| Endpoint | Description |
|----------|-------------|
| `http://localhost:8000/docs` | API Documentation (Swagger UI) |
| `http://localhost:8000/health` | Health check |
| `http://localhost:8000/v1/jobs/async/agents` | List available agent types |
| `http://localhost:8000/v1/jobs/async/submit` | Submit async job (POST) |
| `http://localhost:8000/v1/jobs/async/job/{id}/stream` | SSE stream for job progress |

### `start_e2e.sh` - End-to-End Mode

Starts both backend and frontend for full WebSocket support and HITL workflows.

```bash
./scripts/start_e2e.sh
```

**Services:**

| Service | URL |
|---------|-----|
| Backend | `http://localhost:8000` |
| Frontend | `http://localhost:3000` |

**Available Configs:**

| Config File | Description |
|-------------|-------------|
| `configs/config_oib_openrouter.yml` | The one shipped config: CLI, server and E2E modes, everything through OpenRouter (default) |

## Development Workflow

When developing new features:

1. **Update code**: Make your changes to the codebase
2. **Test your changes**:
   ```bash
   task be:test
   ```
3. **Format and lint**:
   ```bash
   task verify:fast
   ```
4. **Run the agent**:
   ```bash
   ./scripts/start_e2e.sh
   ```
