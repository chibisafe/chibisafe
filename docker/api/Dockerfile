FROM node:26-alpine AS workspace
ENV CI=true VP_GIT_HOOKS=0
WORKDIR /workspace
RUN apk add --no-cache python3 make g++ ca-certificates
RUN npm install --global pnpm@12.16.1
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml tsconfig.json ./
COPY apps/api ./apps/api
RUN pnpm install --frozen-lockfile
RUN pnpm --filter @files/api deploy --prod /out/api

FROM node:26-alpine AS runtime
RUN apk add --no-cache ffmpeg exiftool
WORKDIR /app/apps/api
ENV NODE_ENV=production DATABASE_FILE=/app/database/local.db TSX_TSCONFIG_PATH=/app/apps/api/tsconfig.runtime.json
RUN mkdir -p /app/database /app/uploads && chown -R node:node /app/database /app/uploads /app/apps
COPY --from=workspace --chown=node:node /out/api ./
USER node

FROM runtime AS migrate
CMD ["node", "--import=tsx", "src/db/migrate.ts"]

FROM runtime AS api
EXPOSE 3001
CMD ["node", "--import=tsx", "src/main.ts"]
