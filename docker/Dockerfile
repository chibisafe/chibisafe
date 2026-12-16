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
RUN apk upgrade --no-cache && apk add --no-cache ffmpeg exiftool
WORKDIR /app/apps/api
ENV NODE_ENV=production DATABASE_FILE=/app/database/local.db TSX_TSCONFIG_PATH=/app/apps/api/tsconfig.runtime.json
RUN mkdir -p /app/database /app/uploads && chown -R node:node /app/database /app/uploads /app/apps
COPY --from=workspace --chown=node:node /out/api ./
COPY LICENSE /app/LICENSE
USER node

FROM runtime AS migrate
CMD ["node", "--import=tsx", "src/db/migrate.ts"]

FROM runtime AS api
EXPOSE 3001
CMD ["node", "--import=tsx", "src/main.ts"]

FROM node:26-alpine AS frontend-build
ENV CI=true VP_GIT_HOOKS=0
WORKDIR /workspace
RUN npm install --global pnpm@12.16.1
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml ./
COPY apps/frontend/package.json ./apps/frontend/
RUN pnpm install --frozen-lockfile --filter @chibisafe/frontend
COPY apps/frontend ./apps/frontend
ENV VITE_BASE_API_URL="" NITRO_PRESET=node-server
RUN pnpm --filter @chibisafe/frontend build

FROM runtime AS application
USER root
RUN apk add --no-cache shadow
ARG TARGETARCH
RUN set -eu; \
	apk add --no-cache --virtual .s6-install curl xz; \
	case "$TARGETARCH" in \
		amd64) s6_arch=x86_64; s6_sha=e6befcc96a437a3831386ecfc51808c5d3e939dc5fe3c02ae9284599e8aa2408 ;; \
		arm64) s6_arch=aarch64; s6_sha=b17f17a82e7a515c682a91edaf2ffdabb73f891981b6c1fd712115693a2f8b4c ;; \
		*) echo "Unsupported architecture: $TARGETARCH" >&2; exit 1 ;; \
	esac; \
	release=https://github.com/just-containers/s6-overlay/releases/download/v3.2.3.2; \
	cd /tmp; \
	curl -fsSL --retry 3 -O "$release/s6-overlay-noarch.tar.xz" -O "$release/s6-overlay-$s6_arch.tar.xz"; \
	printf '%s  %s\n' '5379750ed30a84bbd2e2dd74847ba6b5bd29cd0b2e3ea2ec58049b57eb2eda12' s6-overlay-noarch.tar.xz \
		"$s6_sha" "s6-overlay-$s6_arch.tar.xz" | sha256sum -c -; \
	tar -C / -Jxpf s6-overlay-noarch.tar.xz; \
	tar -C / -Jxpf "s6-overlay-$s6_arch.tar.xz"; \
	rm s6-overlay-*.tar.xz; \
	apk del .s6-install

ENV API_HOST=127.0.0.1 API_PORT=3001 TRUST_PROXY=loopback \
	BASE_API_URL=http://127.0.0.1:3001 \
	NITRO_HOST=0.0.0.0 NITRO_PORT=24424 \
	S6_BEHAVIOUR_IF_STAGE2_FAILS=2 \
	S6_CMD_WAIT_FOR_SERVICES_MAXTIME=180000 S6_SERVICES_GRACETIME=60000

COPY --from=workspace --chown=node:node /workspace/apps/api/scripts/migrate-v6.ts ./src/migration/v6.ts
COPY --from=frontend-build --chown=node:node /workspace/apps/frontend/.output /app/frontend/.output
COPY docker/rootfs/ /
RUN chmod +x /usr/local/lib/chibisafe/*.sh /etc/s6-overlay/s6-rc.d/*/run /etc/s6-overlay/s6-rc.d/*/finish
EXPOSE 24424
HEALTHCHECK --interval=30s --timeout=10s --start-period=60s --retries=3 \
	CMD ["node", "/usr/local/lib/chibisafe/check-http.mjs", "http://127.0.0.1:24424/api/ready", "http://127.0.0.1:24424/auth/login"]
ENTRYPOINT ["/init"]
