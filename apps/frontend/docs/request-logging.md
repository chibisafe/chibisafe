# Server request logging

The frontend terminal logs incoming application requests through `src/server.ts`, server-side OpenAPI calls through `openAPIServer`, and browser API forwarding through `api.$.ts`. This works in development and production. Vite asset/HMR traffic is outside the application handler.

Each line contains a timestamp, scope, request ID, method, request target, event/status, and elapsed milliseconds. Outgoing calls include the incoming parent request ID when available.

- `START`: request began; useful even when no response arrives.
- `200 HEADERS` (or the actual HTTP code): response headers arrived.
- `200 END`: body finished.
- `NO_RESPONSE TimeoutError`: the request failed before receiving headers; no HTTP status was received.
- `200 AbortError`: headers arrived but the body failed.
- `200 CANCELLED`: the consumer closed the stream, including normal SSE teardown.

Bodies and headers (including cookies) are never logged. URL user information and sensitive query parameters are redacted. Streams are forwarded with backpressure, without buffering SSE, downloads, or SSR output.

Server-function targets display their function name and source module in both development and production. For example:

```text
2026-09-26T13:46:32.324Z [http:request] 20b9735d GET serverFn:hasSession (src/lib/session.functions.ts) 200 END 2ms
2026-10-01T09:36:27.243Z [http:request] 0b2e4a4c POST serverFn:mutateLibrary (src/actions/library.ts) START 0ms
```

`requestLogTarget` decodes development IDs and strips the compiler suffix. For opaque production IDs, `src/server.ts` supplies a metadata resolver using TanStack Start's generated `#tanstack-start-server-fn-resolver` registry and the handler's `serverFnMeta`. This covers every registered server function without maintaining a separate name map or changing RPC URLs. Registry lookup imports the handler module without executing the function; production imports are cached by Start. The name is resolved before `START`, and the same label is used for headers, completion, cancellation, and failures. Elapsed time includes metadata resolution.

`src/lib/serverFunctionRegistry.d.ts` declares the virtual registry using Start's existing `createServerRpc` return type. The installed Start package does not publish its own ambient declaration for this module. When upgrading Start, verify this integration against its generated registry and handler metadata.

Both names are validated before logging, and dynamic route filenames such as `folders.$uuid.tsx` are supported. Function arguments and query parameters are never included in server-function labels. Unknown, malformed, or unavailable IDs display `serverFn:unknown`; they never fall back to a raw `/_serverFn` URL. Failed metadata lookup does not prevent normal request handling. Tests cover development decoding, production metadata, every lifecycle label, parent IDs, lookup failures, and invalid IDs/names.

The production registry smoke check exercised all 22 compiled server functions under Node 26.5.0, including the `mutateLibrary` hash reported in the Docker logs. It used mismatched HTTP methods to verify logging without executing mutations or contacting the backend, plus a successful `hasSession` request.

The same smoke check under local Bun 1.3.11 encounters a bundled Undici initialization error: `webidl.util.markAsUncloneable is not a function`. Calling the bundled Undici initializer alone reproduces it without application logging. This also occurs with Nitro's Bun preset and is a separate runtime compatibility issue.

For a hanging folder creation, compare the incoming `POST serverFn:runCreateFolder` with its linked backend `POST /api/v1/folders`. A server-function HTTP 200 can contain an action error, so the backend log is needed to see the underlying failure. Reload logs show which account/file request is still pending. This distinction exposed the SSE transport issue described below.

## SSE transport isolation

The Node 26.5.0 native fetch implementation negotiated HTTP/2 and queued later API requests behind an open SSE response. The trace showed a folder POST and a reload's account GET timing out together while the stream remained open. The initial plain-HTTP fixture did not reproduce it; a local TLS/HTTP/2 server did.

`src/lib/eventStreamFetch.server.ts` supplies a dedicated Undici agent with `allowH2: false` for the SSE proxy only. Its fetch and agent come from the same Undici version because Node 24's native fetch cannot use Undici 8's dispatcher interface. It bridges the request and response Web API classes without buffering the stream. Normal backend calls keep their existing transport. This also prevents a stream waiting for its first heartbeat from occupying the API pool. No global dispatcher is replaced, and streams still follow browser cancellation.

`tests/event-stream.test.mjs` runs the regression under Node using committed, test-only localhost TLS fixtures. It explicitly enables HTTP/2 on the test API pool so Node 24 exercises both delayed SSE headers and an open event body while ordinary POST/GET calls continue over HTTP/2. The certificates are trusted only in the test subprocess. Earlier Bun verification above is historical; see [Node/pnpm tooling](node-pnpm.md).
