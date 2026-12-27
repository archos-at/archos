# Docker Compose

## Configure Environment Variables

Follow these steps to prepare your environment:
1. Copy the example environment file: `cp deploy/.env.example deploy/.env`.
2. Update `deploy/.env` with API keys and database settings.

## Start Services

### Option 1: Build locally (default)

Run the following commands from the repository root:

```bash
cd deploy/compose
docker compose --env-file ../.env -f docker-compose.yaml up -d --build
```

### Option 2: Use pre-built images from registry

To use pre-built images instead of building locally, set the `BACKEND_IMAGE` and `FRONTEND_IMAGE` environment variables and omit the `--build` flag:

```bash
cd deploy/compose

# Log in to the registry CI publishes to
docker login <registry>

# Run with pre-built images
BACKEND_IMAGE=<registry>/<backend image>:<tag> \
FRONTEND_IMAGE=<registry>/<frontend image>:<tag> \
docker compose --env-file ../.env -f docker-compose.yaml up -d
```

## Stop Services

```bash
cd deploy/compose
docker compose --env-file ../.env -f docker-compose.yaml down

# OR stop and remove volumes
docker compose --env-file ../.env -f docker-compose.yaml down -v
```

## Troubleshooting

**Health check:**
```bash
curl http://localhost:8000/health
```
