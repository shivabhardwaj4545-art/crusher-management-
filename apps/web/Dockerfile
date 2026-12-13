FROM node:22.14.0-bookworm-slim AS base
WORKDIR /app
RUN groupadd -r appgroup && useradd -r -g appgroup appuser

ARG NEXT_PUBLIC_API_URL=""
ENV NEXT_PUBLIC_API_URL=$NEXT_PUBLIC_API_URL
ENV NEXT_TELEMETRY_DISABLED=1
ENV NODE_OPTIONS="--max-old-space-size=2048"

COPY package.json ./
COPY apps/api/package.json ./apps/api/
COPY apps/web/package.json ./apps/web/
COPY apps/worker/package.json ./apps/worker/
RUN npm install --workspace=@aikodx/web --include-workspace-root=false --no-audit --no-fund

COPY apps/web ./apps/web
RUN npm --workspace=@aikodx/web run build

USER appuser
EXPOSE 3000
CMD ["npm", "--workspace=@aikodx/web", "run", "start"]
