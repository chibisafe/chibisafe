# Navigation and query caching

## User experience

Client navigation switches to the destination shell while its data loads. Cached lists render immediately; cold lists use the existing skeletons and retry controls. This applies to Overview, Files, Folders, Tags, collection details, Users, and IP bans. Existing client-fetched admin views also benefit from the shared viewer cache. Public shares retain their existing data flow.

A cold document request still verifies identity and awaits required route queries on the server. The completed query cache is hydrated into the browser, avoiding a second initial fetch. Sidebar visibility continues to use presented route matches, so browser back/forward never combines the old content with the new shell.

## Cache ownership and keys

- Each router owns a QueryClient. Server routers and caches are created per request; the browser retains one cache for its document lifetime.
- `src/lib/queryClient.ts` sets ordinary query freshness to 60 seconds.
- `src/utils/viewerQuery.ts` caches only the existing safe viewer projection for 30 seconds. Navigation and preloading share in-flight verification. Missing sessions still redirect; network and permission errors remain distinct from expired authentication. Optional public identity failures are handled outside the query so an outage is not cached as a successful signed-out response.
- Library query keys use owner UUID, resource, filters, sorting, and pagination. Route timestamps no longer participate in cache identity.
- `src/utils/navigationQueries.ts` defines the queries used by loaders and components. `prepareRouteQuery` awaits SSR queries and starts browser queries without awaiting them. Prefetch failures are held in Query's error state for the destination's retry UI.
- `src/lib/libraryClient.ts` uses Start's isomorphic function boundary: SSR uses `protectedAPIServer` with the current request cookie, and the browser uses the authenticated same-origin proxy. The generated API contract is unchanged.
- Router dehydration serializes completed JSON API queries, excluding mutation state. Keep data in these hydrated queries JSON-compatible; do not add promises, class instances, or non-JSON values to this path without adding appropriate serialization support.

## Preloading and loading feedback

Both sidebar links and shared internal React Aria links now use TanStack link preloading. The Aria adapter preserves its children render prop separately from TanStack's active-state children API, along with keyboard behavior, modified clicks, and external-link handling. Links with `_blank` continue through the native Aria path.

`defaultPreloadStaleTime: 0` lets Query freshness determine whether a preload needs a request. This does not disable caching: preloading and rendering use the same query key and share requests. Routes keep the 100ms pending threshold and no forced minimum pending display. Cold client library pages generally commit their actual shell before that fallback is needed.

## Mutations and session changes

- Upload completion, SSE processing events, and library mutations invalidate the stable `library` queries without re-running account verification or replacing route data. Membership changes also refresh Overview and collection detail counts.
- Legacy `invalidateRoutes` actions refresh library/admin query data as well as the route. Admin mutations invalidate the viewer before re-running guards so changed permissions are checked.
- A backend 401 still stops session activity and redirects. The root provider clears the query cache before the session redirect.
- Login (including passkeys), registration, logout, current-session revocation, and impersonation broadcast an identity change across tabs. Other tabs clear their cache and reload. The initiating tab uses the existing full-document navigation, discarding its router/query cache.
- Identity caching is UI navigation state, never API authorization. Every backend read and mutation still checks the actual session and permissions.

## Verification and timing

Measured locally with a production frontend under Node and an isolated fixture backend delaying `/users/me` by 400ms and file search by 1400ms. These are controlled comparison measurements, not a production-service latency claim:

| Navigation | Previous shell | Updated shell | Updated data ready |
| --- | ---: | ---: | ---: |
| Homepage to Overview, cold | 1857ms | 78ms | 1482ms |
| Overview to Folders, cold | 423ms | 32ms | 35ms |
| Return to Overview | 429ms | 8ms | 8ms |
| Return to Folders | 426ms | 11ms | 12ms |

The data network delay remains; cold destinations become usable sooner and fresh repeat visits avoid the network. Navigation after viewer freshness expires may still wait for verification. First-time JavaScript downloads can also add latency.

Unit tests cover query identity, account/request isolation, SSR hydration reuse, prefetch deduplication, membership invalidation, viewer freshness, and explicit auth invalidation. Browser tests cover hover prefetch, shell timing, cached returns, API errors/retry, 401 redirects, mobile layout, back-navigation shell consistency, SSR hydration, and cross-tab identity invalidation.

The browser suite is opt-in and requires Playwright available locally. Run only against the included fixture, never a real backend:

```sh
node tests/fixtures/navigation-backend.mjs
# In another terminal, build and serve an isolated production frontend:
pnpm run build
BASE_API_URL=http://127.0.0.1:34568 PORT=24426 node .output/server/index.mjs
# Then run the browser checks. The module can be a package name or an absolute module path.
NAVIGATION_TEST_BASE_URL=http://127.0.0.1:24426 NAVIGATION_FIXTURE_URL=http://127.0.0.1:34568 NAVIGATION_PLAYWRIGHT_MODULE=playwright pnpm exec node --import=tsx --test tests/navigation-browser.test.mjs
```

The existing bundled Undici `markAsUncloneable` failure under Bun remains outside this change; the production browser checks use Node, as documented in the authentication checks.
