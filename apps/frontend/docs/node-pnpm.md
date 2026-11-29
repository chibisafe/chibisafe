# Node and pnpm tooling

The repository root pins pnpm 12.16.1 and Node 26.13 or later within Node 26. The frontend uses upstream Vite and Biome. The API uses Vite+.

Run frontend package commands from `apps/frontend` or prefix them with `pnpm --filter @chibisafe/frontend` from the root.

| Command | Behavior |
| --- | --- |
| `pnpm dev` | Start Vite on port 24424 |
| `pnpm build` | Generate sharing artwork and build the Vite client and Nitro server |
| `pnpm start` | Run the Nitro output and load `.env` when present |
| `pnpm typecheck` and `pnpm lint` | Run TypeScript and Biome checks |
| `pnpm test` | Run the frontend's Node test suite |
| `pnpm preview:sharing-cards` | Generate sharing-card previews |
| `pnpm build:openapi` | Regenerate the frontend API contract. Run by the project owner. |

For a focused test, use `pnpm exec node --import=tsx --test path/to/example.test.ts`. The SSE regression uses public, test-only localhost TLS fixtures. Tests and fixtures stay outside the Docker image.

Production sharing tests are opt-in. Run the following from the repository root after a build.

```sh
SHARING_HTTP_TEST=1 pnpm --filter @chibisafe/frontend exec node --import=tsx --test tests/sharing-http.test.mjs
```
