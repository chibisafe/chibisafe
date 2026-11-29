# Chibisafe frontend

This package is Chibisafe's TanStack Start frontend. The Fastify API lives in `apps/api`. Check the backend route and schema before changing API behavior.

- Use the workspace Node version and pnpm. Run `pnpm install --frozen-lockfile` from the repository root. See [frontend development](docs/development.md) and [Docker deployment](docs/docker.md).
- Run `pnpm typecheck`, `pnpm lint`, `pnpm test`, and `pnpm build` from this package, or use `pnpm --filter @chibisafe/frontend` from the root. For a focused test, use `pnpm exec node --import=tsx --test path/to/example.test.ts`.
- Keep `src/utils/openapiSchema.ts` generated. The project owner runs `pnpm build:openapi`. Keep strict types and use `@/` for imports from `src/`.
- Browser API calls go through same-origin `/api/*`. Server functions use `BASE_API_URL` for direct backend access. Clean file and thumbnail URLs go through the frontend media proxy. The API enforces permissions and owns storage.
- Reuse React Aria components in `src/components/ui/` and Tailwind theme tokens. Follow `biome.json` for formatting. Keep server-only code out of client components.
- Find new routes and loaders under `src/routes/`, mutations under `src/actions/`, and typed API clients and server functions under `src/lib/`. See the [feature notes](docs/README.md) and update the relevant note when behavior changes.
