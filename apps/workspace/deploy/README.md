# Workspace UI - Docker Deployment

This directory contains the Dockerfile to build and deploy the workspace UI as a Docker container.

## Quick Start

### 1. Build the Image

From the **`apps/workspace/`** directory:

```bash
docker build -f deploy/Dockerfile -t frontend:latest .
```

### 2. Run the Container

**With WorkOS AuthKit authentication:**

```bash
docker run -p 3000:3000 \
  -e BACKEND_URL=http://api:8000 \
  -e BACKEND_CHAT_URL=http://chat:8000 \
  -e REQUIRE_AUTH=true \
  -e WORKOS_CLIENT_ID=client_xxx \
  -e WORKOS_API_KEY=sk_test_xxx \
  -e WORKOS_REDIRECT_URI=https://your-domain.com/api/auth/callback \
  -e WORKOS_COOKIE_PASSWORD=$(openssl rand -hex 32) \
  frontend:latest
```

## Troubleshooting

### Authentication not working

1. Verify `REQUIRE_AUTH` is set to `true`.
2. Check that `WORKOS_CLIENT_ID`, `WORKOS_API_KEY`, `WORKOS_REDIRECT_URI`, and `WORKOS_COOKIE_PASSWORD` are set.
3. Ensure the `WORKOS_REDIRECT_URI` registered in the WorkOS dashboard matches the container's public callback URL (`/api/auth/callback`).
4. Verify the WorkOS API key has permission to read sessions and organizations.
