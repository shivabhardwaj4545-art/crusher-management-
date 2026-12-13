FROM node:22.14.0-alpine AS base
WORKDIR /app
RUN addgroup -S appgroup && adduser -S appuser -G appgroup

COPY package.json package-lock.json* ./
COPY apps/worker/package.json ./apps/worker/
RUN npm ci --workspace=@aikodx/worker --include-workspace-root=false || npm install --workspace=@aikodx/worker

COPY apps/worker ./apps/worker
RUN npm --workspace=@aikodx/worker run build

USER appuser
CMD ["node", "apps/worker/dist/main.js"]
