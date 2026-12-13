FROM node:22.14.0-alpine AS base
WORKDIR /app
RUN addgroup -S appgroup && adduser -S appuser -G appgroup

ARG NEXT_PUBLIC_API_URL=""
ENV NEXT_PUBLIC_API_URL=$NEXT_PUBLIC_API_URL

COPY package.json package-lock.json* ./
COPY apps/web/package.json ./apps/web/
RUN npm ci --workspace=@aikodx/web --include-workspace-root=false || npm install --workspace=@aikodx/web

COPY apps/web ./apps/web
RUN npm --workspace=@aikodx/web run build

USER appuser
EXPOSE 3000
CMD ["npm", "--workspace=@aikodx/web", "run", "start"]
