# syntax=docker/dockerfile:1

# ---------- build: compile TS, install prod deps (native modules for Linux) ----------
FROM node:22-bookworm-slim AS build
WORKDIR /app
RUN apt-get update && apt-get install -y --no-install-recommends python3 make g++ \
    && rm -rf /var/lib/apt/lists/*
COPY package.json package-lock.json ./
RUN npm ci
COPY tsconfig.json ./
COPY src ./src
COPY scripts ./scripts
COPY test ./test
RUN npm run build && npm prune --omit=dev

# ---------- runtime ----------
FROM node:22-bookworm-slim
ENV NODE_ENV=production \
    HOME=/home/node \
    PATH=/home/node/.local/bin:$PATH \
    UV_PYTHON_INSTALL_DIR=/home/node/.local/share/uv/python \
    GARMIN_MCP_COMMAND=garmin-mcp \
    GARMIN_MCP_ARGS= \
    DB_PATH=/app/data/coach.db
RUN apt-get update && apt-get install -y --no-install-recommends ca-certificates curl git fonts-dejavu-core tzdata \
    && rm -rf /var/lib/apt/lists/*

USER node
WORKDIR /app

# garmin_mcp preinstalled (no download on every start); provides `garmin-mcp` and `garmin-mcp-auth`
RUN curl -LsSf https://astral.sh/uv/install.sh | sh \
    && uv tool install --python 3.12 git+https://github.com/Taxuspt/garmin_mcp \
    && command -v garmin-mcp && command -v garmin-mcp-auth

COPY --chown=node:node --from=build /app/node_modules ./node_modules
COPY --chown=node:node --from=build /app/dist ./dist
COPY --chown=node:node package.json ./

# data: SQLite · .garminconnect: Garmin tokens · .claude: Claude sessions (/ask dialog memory)
RUN mkdir -p /app/data /home/node/.garminconnect /home/node/.claude
VOLUME ["/app/data", "/home/node/.garminconnect", "/home/node/.claude"]

CMD ["node", "dist/src/index.js"]
