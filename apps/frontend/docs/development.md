# Frontend development

Use Node 26.13 or later within Node 26 and pnpm 12.16.1. Run these commands from the repository root.

```sh
pnpm install --frozen-lockfile
pnpm db:migrate
pnpm dev
```

Vite serves the frontend at `http://localhost:24424` and the API listens on port 3001. The development frontend defaults to `http://localhost:3001` for its API. Set `BASE_API_URL` in `apps/frontend/.env` to use another backend. For LAN access, include the frontend's actual origin in the API's `TRUSTED_ORIGINS`.

```sh
pnpm --filter @chibisafe/frontend typecheck
pnpm --filter @chibisafe/frontend lint
pnpm test
pnpm build
```

The frontend build writes Nitro output to `apps/frontend/.output/`. For a standalone production build, run `pnpm --filter @chibisafe/frontend start` with `BASE_API_URL` set in the process environment or in `apps/frontend/.env`. Set `PORT` to override Nitro's default of 3000.

The server reads `BASE_API_URL` at runtime. Browser API requests and clean media URLs use the frontend's origin. Set `VITE_BASE_API_URL` at build time if browser media is served by a separate service.

See [architecture](architecture.md) for routes and data flow, [Node and pnpm tooling](node-pnpm.md) for focused tests, and [Docker deployment](docker.md) for the full stack.
