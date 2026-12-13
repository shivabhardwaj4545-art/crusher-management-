FROM node:22.14.0-alpine AS base
WORKDIR /app
RUN addgroup -S appgroup && adduser -S appuser -G appgroup

COPY package.json package-lock.json* ./
COPY apps/api/package.json ./apps/api/
RUN npm ci --workspace=@aikodx/api --include-workspace-root=false || npm install --workspace=@aikodx/api

COPY apps/api ./apps/api
RUN npm --workspace=@aikodx/api run prisma:generate && npm --workspace=@aikodx/api run build

USER appuser
EXPOSE 4000
CMD ["node", "apps/api/dist/main.js"]
