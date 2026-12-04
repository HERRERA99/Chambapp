# Chambapp local edition — MCP image: the MCP server for assistants such as GitHub Copilot
# (tools/mcp), bundled into one file and run by Node. nginx (web image) publishes it at
# http://127.0.0.1:<port>/mcp; it reaches PostgREST on the Docker network.
# Build context: the repository root.

# The bundle does not depend on the target architecture: build once on the host's.
FROM --platform=$BUILDPLATFORM node:24-alpine AS build
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --ignore-scripts --no-audit --no-fund
COPY . .
RUN node tools/mcp/build.mjs

FROM node:24-alpine
WORKDIR /app
COPY --from=build /app/dist-mcp/http.mjs ./http.mjs
ENV NODE_ENV=production MCP_PORT=8080
USER node
EXPOSE 8080
HEALTHCHECK --interval=30s --timeout=3s --retries=3 \
  CMD wget -qO- http://127.0.0.1:8080/salud >/dev/null || exit 1
CMD ["node", "http.mjs"]

LABEL org.opencontainers.image.title="chambapp-local-mcp" \
      org.opencontainers.image.description="Chambapp local: servidor MCP para asistentes como GitHub Copilot"
