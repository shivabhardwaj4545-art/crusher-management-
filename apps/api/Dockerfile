FROM node:22.14.0-bookworm-slim AS base
WORKDIR /app
RUN apt-get update && apt-get install -y --no-install-recommends openssl ca-certificates && rm -rf /var/lib/apt/lists/*
RUN groupadd -r appgroup && useradd -r -g appgroup appuser

COPY package.json ./
COPY apps/api/package.json ./apps/api/
COPY apps/web/package.json ./apps/web/
COPY apps/worker/package.json ./apps/worker/
RUN npm install --workspace=@aikodx/api --include-workspace-root=false --include=dev --no-audit --no-fund

COPY apps/api ./apps/api
RUN npm --workspace=@aikodx/api run prisma:generate && npm --workspace=@aikodx/api run build

USER appuser
EXPOSE 4000
CMD ["node", "apps/api/scripts/docker-start.mjs"]
