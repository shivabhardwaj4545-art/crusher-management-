FROM node:22.14.0-bookworm-slim AS base
WORKDIR /app
RUN groupadd -r appgroup && useradd -r -g appgroup appuser

COPY package.json ./
COPY apps/api/package.json ./apps/api/
COPY apps/web/package.json ./apps/web/
COPY apps/worker/package.json ./apps/worker/
RUN npm install --workspace=@aikodx/worker --include-workspace-root=false --no-audit --no-fund

COPY apps/worker ./apps/worker
RUN npm --workspace=@aikodx/worker run build

USER appuser
CMD ["node", "apps/worker/dist/main.js"]
