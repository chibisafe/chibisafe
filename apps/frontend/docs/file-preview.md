# File preview

The shared dashboard file browser opens the selected file in `FilesMasonryModal`. Images support zoom and swipe navigation; video and audio use Media Chrome controls. Readable text opens a read-only source viewer, and unsupported files show file details. The fixed toolbar exposes download, information, open in new tab, and delete controls.

## PDF previews

Files detected as `application/pdf` open in `FilePdfPreview` using the browser's native PDF viewer. The iframe uses same-origin `/api/media/{filename}?preview=pdf`, independent of `VITE_BASE_API_URL`. The preview parameter pins the response MIME type to `application/pdf`, including PDFs stored with another extension, without changing the original URL's type. It uses the same file availability and quarantine checks, streams bytes, and preserves HEAD, ranges and conditional requests. The API retains its sandbox policy; the frontend replaces it with the PDF response policy at the public ingress.

Successful PDF media responses omit CSP sandboxing, permit only same-origin framing with `frame-ancestors 'self'` and `X-Frame-Options: SAMEORIGIN`, and retain `nosniff` and the restrictive resource policy. HTML, SVG, unknown types and errors keep their sandbox and framing denial. Typeless 304 responses omit both CSP and X-Frame-Options so cached representations retain their original policy.

The iframe intentionally has no sandbox attribute because it blocks native PDF viewers. No PDF.js dependency or full-file blob download is needed. Browsers reporting `navigator.pdfViewerEnabled === false` show file details and download controls without first loading an iframe. Native viewer behavior, including pagination, search, zoom and password prompts, depends on the browser. Download and Open in new tab remain available in the existing toolbar because iframe load events do not reliably report viewer failures. Quarantined files never mount the preview. Closing or changing files unmounts the iframe.

Focused media and header tests cover MIME pinning, errors, quarantine denial, byte ranges, HEAD and cached response policy. `tests/pdf-preview-browser.test.mjs` uses the isolated navigation fixture (`/__fixture?count=1&pdf=true`) and the environment variables in [navigation performance](navigation-performance.md). It checks a real native Chromium PDF load, desktop/mobile bounds, toolbar recovery controls, dismissal and the disabled-viewer fallback. Use the full Chromium channel; headless shell does not include the native viewer. `PDF_PREVIEW_SCREENSHOT_DIR` optionally saves desktop/mobile captures to an existing directory.

The production frontend was also checked with Firefox's built-in PDF viewer enabled (`pdfjs.disabled: false` in Playwright), confirming a rendered PDF canvas. Playwright's default Firefox settings disable that viewer and exercise the download fallback instead. WebKit automation mounted the PDF iframe but could not inspect or capture its native PDF surface; Safari rendering still needs a manual check.

## Downloads

The toolbar and unsupported-file download links use `/api/v1/files/{uuid}/download` on the frontend origin. The API proxy forwards the session cookie and streams the backend response, preserving `Content-Disposition` and the original filename. The backend currently restricts this endpoint to the file owner and rejects quarantined files; a collaborator or administrator viewing another owner's file can receive a download error.

The shared `src/components/ui/Link.tsx` uses a native React Aria link when `download` is enabled, including an empty string or a filename. This keeps TanStack Router from intercepting clicks or preloading the download as a page. Ordinary internal links, including `download={false}`, retain router navigation. The upstream toolbar also uses a native anchor for downloads.

## Masonry preview cues

Files without a thumbnail show their filename inside the fallback preview only when Show file details is disabled. With details enabled, the fallback shows just the file-type icon and the filename appears once in the details card below. Accessible preview and selection labels retain the filename in both modes.

`FilesMasonry.tsx` marks videos with a small, persistent play badge inside the bottom-right of the preview. Videos with generated thumbnails use a muted, looping WebM preview on pointer hover or keyboard focus, with a hover hint on the preview link. Video links also identify the media type in their accessible name. Videos without thumbnails still show the badge but do not advertise hover playback.

The top-left selection checkbox has an opaque card background, a subtle ring and shadow, and a clickable 40px desktop / 44px mobile surface. The card is the React Aria checkbox label itself, so clicking its padding selects the file without opening the preview. Existing keyboard focus, hover reveal, touch visibility, and selection-mode visibility are preserved.

This applies to the shared dashboard masonry (uploads, folders, tags, and admin file views). The upstream references are `../chibisafe/packages/next/src/components/Masonry.tsx` and `FileThumbnail.tsx`; the badge and checkbox surface are intentional visual additions. MIME type and thumbnail dimensions use the existing generated API metadata; media URLs, permissions, and endpoints are unchanged. Public shares use a separate renderer.

## Gallery media loading

`FileThumbnailImage.tsx` defers the image source until its reserved frame is within 200 px of the viewport. This applies to file masonry and list views. Width and height are required, keeping card measurements stable before bytes arrive. Once eligible, the image loads eagerly and decodes asynchronously; it stays eligible while mounted. Browsers without Intersection Observer load normally after hydration.

Masonic first mounts unmeasured cards with `visibility: hidden` at the top of its container. These are not visible gallery items, even if their temporary rectangles intersect the viewport. `src/components/ui/Masonry.tsx` exposes that measurement phase through `MasonryMeasurementContext`; thumbnail images only attach their intersection observer after the cell receives its visible position. This prevents sizing batches and overscan from fetching an entire page early, without changing Masonic's layout or scroll behavior.

The file card uses React Aria hover and focus-ring handling. `FileThumbnailVideo.tsx` mounts only for an eligible video card during pointer hover or keyboard focus, outside selection mode. Touch interaction does not synthesize hover playback. The still image keeps its layout and remains underneath the video until the first decoded frame arrives. Leaving the card or its keyboard focus unmounts the preview, pauses it, removes its source, and calls `load()` to stop its media work. Failed previews leave the still image visible. Existing NSFW masking wraps both layers.

This restores the original frontend's intent-based preview mounting, while adding keyboard support and viewport-based still-image requests. Routes, media URLs, thumbnail version tokens, API permissions, and backend cache policy are unchanged. The media endpoints remain `/api/media/thumbnails/{identifier}.webp` and `.webm`, reached through the frontend's clean `/thumbnails/` URLs. Quarantined file branches still create no media elements.

Folder and tag collection covers in `CollectionCard.tsx` retain their existing media behavior; this change covers file browsing within those collections, uploads, and administrative file views.

The opt-in `tests/gallery-thumbnails-browser.test.mjs` uses the existing navigation fixture's `thumbnailFiles=true` mode and generated, solid-color WebP/WebM fixtures. It checks initial request counts, deferral of hidden measurement cells, scroll-triggered requests, hover and keyboard playback, stable card dimensions, media cleanup, touch reveal behavior, and NSFW masking. Run it using the environment described in [navigation performance](navigation-performance.md), substituting this test filename. These are isolated production-build checks, not measurements of the deployment's storage or network.

### Production latency investigation

The October 26 capture had browser caching disabled and no network throttling: one small thumbnail spent 1.41 seconds waiting for the first byte and 0.36 ms downloading. This measures the full path through Cloudflare, Caddy, the frontend, and backend, including network transit and upstream queuing; it does not identify backend processing time alone. Public browser probes reproduced roughly 0.5 to 0.8 seconds individually and 0.9 to 1.3 seconds for successful responses in a small concurrent burst. With ordinary browser caching, immediate repeat reads took 2 to 3 ms on that connection. These observations do not establish the underlying production bottleneck.

Compare the frontend container's direct backend and same-origin frontend header/body timings, then Caddy and the public URL. The existing linked `http:proxy` and `http:request` `HEADERS` timings also separate upstream waiting from application forwarding. Keep cold-load and cached-load comparisons distinct. The backend deliberately revalidates media so quarantine and restore can reuse a URL; longer cache lifetimes need a separate availability/invalidation design.

From the deployment directory containing `docker-compose.yml` and `compose.env`, this read-only probe reads one existing thumbnail three times per hop. Replace its filename/version when testing a different instance:

```sh
docker compose --env-file ./compose.env -f ./docker-compose.yml exec -T frontend node --input-type=module -e '
for (const [name, base] of [["backend", "http://backend:3001/api/media"], ["frontend", "http://127.0.0.1:24424"]]) {
  for (let attempt = 1; attempt <= 3; attempt++) {
    const start = performance.now();
    const response = await fetch(base + "/thumbnails/5fndaxIY.webp?v=1765170309399", { signal: AbortSignal.timeout(10000) });
    const headersMs = Math.round(performance.now() - start);
    const bytes = (await response.arrayBuffer()).byteLength;
    console.log({ name, attempt, status: response.status, headersMs, totalMs: Math.round(performance.now() - start), bytes });
  }
}
'
```

The earlier video delivery failure was independently traced to a deployed Bun 1.3.11 frontend losing streamed `Content-Length`. The backend returned `206` with the correct length, but the frontend omitted it. Deploying the existing Node 24 image restored the header and correct public range delivery. That runtime issue is separate from the remaining cold-thumbnail first-byte latency.

The subsequent deployment probe returned the same 3,334-byte thumbnail with backend header timings of 255/189/189 ms and frontend timings of 185/182/183 ms. These sequential samples establish that substantial latency already exists on the internal backend path, bypassing Caddy and Cloudflare. They do not measure frontend overhead under concurrent load.

The inspected backend uses `@fastify/static` 10.1.4. Its default wildcard handler checks path spelling by reading every containing directory before sending a file, so a thumbnail request enumerates both the uploads root and thumbnails directory. See the dependency's [handler and path-spelling implementation](https://github.com/fastify/fastify-static/blob/v10.1.4/index.js). A temporary local fixture reproduced warm HTTP times increasing from roughly 1 ms to 8 ms after adding 20,000 thumbnail entries, while reading the same small file remained around 0.1 ms. That reproduction prompted the follow-up production probe below. Preserve path validation, byte ranges, and quarantine behavior in any eventual fix.

The follow-up production probe confirmed Node 24.21.0 and `@fastify/static` 10.1.4. File stat/read took 0 to 1 ms. Enumerating 92,856 uploads entries took 83 to 95 ms, and enumerating 93,205 thumbnail entries took 85 to 101 ms. Warm loopback health requests took 2 to 3 ms, while thumbnail responses took 184 to 197 ms. Together with the verified request path and local reproduction, these measurements identify per-request directory enumeration as the backend thumbnail bottleneck. Fifty thumbnail requests repeat roughly 9.3 million directory entries of enumeration; this is aggregate work, not a prediction of wall-clock latency. Replacing that enumeration in the backend media path is the next remediation; the gallery's request deferral reduces the burst but does not remove this per-request cost.

## Modal structure

`src/components/Masonries/files/FilesMasonryModal.tsx` places both the toolbar and media inside the React Aria `Modal` and `Dialog`. A toolbar rendered as a sibling of `Modal` is outside its interaction boundary and becomes inert, even when it is visually above the preview.

The outer modal and dialog remain untransformed and allow visible overflow. The inner media surface retains the existing sizing, clipping, surface styles, and swipe transform. This keeps the toolbar fixed to the viewport and includes it in keyboard focus containment. Information and deletion open nested overlays from `FilesMasonryModalToolbar.tsx`.

## API and scope

Media uses the configured backend origin. Download links use `/api/v1/files/{uuid}/download`; deletion uses the existing `deleteFile` action. Backend authorization remains responsible for access control. This fix changes only modal structure, with no API or permission changes.

Share now copies the public media URL, and regenerate-thumbnail uses the backend operation for owned files. The information sheet contains searchable Folders and Tags inputs in place of the Organize button. Information fetches current file details, authenticated downloads use the same-origin proxy, and deletion only closes after success. Thumbnail URLs carry the backend version token. Existing media-layout TODOs remain in the component.

## File source metadata

`FileSourceInformation.tsx` adds a Source & attribution section beneath Original Filename in the shared information panel. Owners can add, edit, or clear the original URL/reference, title, creator/artist, creator profile URL, original publication date, and plain-text notes. Cancel discards the draft. Saving disables the form; errors retain it for retry. The publication date stays a calendar date without timezone conversion. Field limits and HTTP(S) profile URL validation match the backend. Blank values become null.

The summary links HTTP(S) references and creator profiles in a new tab with `noopener noreferrer`; other references remain plain text. Title, date, and notes appear only when present. Owners see an Add action when all source fields are empty; other viewers see no empty section. Editing waits for the owned-file detail response so it cannot overwrite fields absent from a list response. Shared files still ignore cached owner details. Admins can inspect source metadata but can edit only files they own. Public share renderers do not expose source fields.

The typed `file-source` command in `src/actions/library.ts` validates all six fields and calls `PATCH /api/v1/files/{uuid}`. The backend enforces ownership, including for administrators. Successful mutations refresh the affected file detail and every cached file search, including empty matches and admin/picker queries, while keeping route identity and decoded file content. This applies to uploads, folder/tag files, admin browsers, quarantine information, and unsupported-file details.

Browse same source uses an exact complete-reference filter, so multiple images from one post can be found together. Browse same creator uses exact creator matching, which the backend performs case-insensitively. Domain browsing only appears for HTTP(S) source URLs; it strips `www.` and trailing dots while retaining other subdomains. These actions close the preview and search the personal library, or all files from an admin preview. They intentionally search across collections rather than retaining a folder/tag restriction.

The existing Filters popover also exposes source and creator text with contains/exact modes and a domain field. The same filters combine with file type, upload dates, tags, folders, and admin scope. Quarantine retains its existing IP-only filters because its endpoint does not support source searches. Active source filters have removable chips. `/uploads` and `/admin/files` persist source filters as `source`, `sourceMatch=exact`, `creator`, `creatorMatch=exact`, and `domain` URL parameters; pagination/selection reset when they change. Folder/tag browsers support the filters locally. Search uses `POST /api/v1/search` with `source`, `sourceCreator`, and `sourceDomain` from the generated contract.

Behavior was checked against backend commit `7fdeae6271b41bec562932db870c4fe5f6549279` (source schemas, file patch route, search route, and the website reference) and the current staging OpenAPI document. The owner-generated `src/utils/openapiSchema.ts` was copied unchanged from the main checkout into this worktree; it was not regenerated or hand edited. The earlier chibisafe frontend has no source editing counterpart. Source is edited after automatic uploads; the upload transport and queue remain unchanged.

Focused tests cover blank clearing, length limits, calendar dates, HTTP(S) links, domain normalization, URL/filter round-tripping, refresh scope, and private cached-detail isolation. Browser verification uses an isolated fixture backend and the production frontend, not live user media or permissions. It covers successful saves, all-field clearing to null, failed-save draft retention, safe profile validation with field focus, focus restoration after saving, exact-source navigation and chip removal, an empty contains search, admin creator/domain request payloads, and 390px layouts with a scrollable filter popover and visible Apply action.

## Media request mode

Video and audio elements intentionally omit `crossOrigin`: ordinary playback uses the public media URL without requiring CORS approval. The upstream `FileDialog.tsx` sets an empty `crossOrigin`, but the current backend rejects untrusted origins with an error that becomes HTTP 500. Staging's health endpoint reproduced this distinction: 200 without an Origin header, 500 with `Origin: http://localhost:24424`. Removing the attribute avoids that failure for media playback without changing backend permissions or trusted origins. Playback of the affected uploads still needs browser verification.

## Audio preview

Audio files in the shared uploads, folder, tag, and admin masonry viewer use `FileAudioPreview.tsx`. The player is 42rem wide at most, with a responsive record illustration, a multiline original filename, and file size when metadata is available. The illustration spins during playback and stops when paused; reduced motion disables the animation. It is decorative, not cover art or a waveform.

Seeking has a full-width row above the play, time, speed, mute, and volume controls. The volume slider is hidden on narrow screens, where mute remains available. Media Chrome retains its keyboard-accessible controls and time updates. Closing or moving to another file unmounts the audio element, so playback stops. The file URL and error fallback are unchanged. The current generated file-list schema supplies the filename, MIME type, and size; no new API endpoint or permission is involved. This expands and restyles the simple control bar used by the upstream `../chibisafe/packages/next/src/components/dialogs/FileDialog.tsx`.

A temporary browser fixture with a generated WAV verified playback and desktop/mobile layout at 1280px and 375px viewport widths, including no horizontal overflow. It did not exercise the user's uploads or live backend media delivery.

## Video preview

Video files in the same shared masonry viewer use `FileVideoPreview.tsx`. The original single Media Chrome control row is replaced with a full-width seek row and a separate action row over a dark gradient at the bottom of the video. Play and current/total time are grouped on the left; mute, volume, picture in picture, and fullscreen are grouped on the right. Controls have 40px desktop targets and 44px targets on coarse pointers. Narrow screens hide the volume slider while retaining mute, and screens below 420px show current time without duration to keep every button visible. Time uses tabular numbers, and reduced motion disables control transitions.

The video keeps autoplay, inline playback, media URL, loading and error callbacks, and fullscreen and picture-in-picture controls. Media Chrome saves volume and mute choices in browser local storage and restores them when opening another video or reloading. The video does not force `muted`, which would override the saved mute preference. With no saved choice, Media Chrome uses the browser's default volume and unmuted state. Browser autoplay policies can still require pressing Play for playback with sound. Fullscreen video can fill the viewport instead of retaining the modal height cap. The poster is rendered only when thumbnail dimensions are present, matching the masonry's thumbnail check and avoiding a broken image when no thumbnail exists. The upstream `../chibisafe/packages/next/src/components/dialogs/FileDialog.tsx` also uses Media Chrome without forcing mute. No backend API or permission changes are involved.

A temporary component fixture with a generated WebM verified that changing the volume slider, muting, and unmuting persist across keyed video changes, closing/reopening, and page reloads. Zero volume is also retained. These checks used the real `FileVideoPreview` and Media Chrome controls without live user media.

`FileVideoPreview.tsx` reserves a viewport-fitted frame immediately, using original metadata dimensions first and thumbnail dimensions second. The video and Media Chrome poster fill that frame with contained media, so buffering no longer starts with the browser's small default video size and then expands. `src/styles/components.css` fits the frame within the modal's mobile/desktop horizontal padding and existing video height cap; fullscreen removes the frame's aspect-ratio constraint and fills the screen.

When both metadata dimension pairs are absent, the initial frame uses 16:9 and updates from the video's intrinsic dimensions on `loadedmetadata`. That fallback may resize once; files with stored dimensions retain their initial frame through buffering and playback. File changes remount the preview, keeping decoded dimensions scoped to the selected file. The existing file-list API and generated schema already supply nullable original and thumbnail dimensions; no new endpoint or permission is needed. This intentionally reserves space earlier than the upstream video branch.

A temporary browser fixture held video responses until after initial layout and verified stable original/thumbnail-based landscape, portrait, and square frames at 1440px, 375px, and 320px widths. It also verified missing-dimension correction from actual video metadata, fullscreen sizing, dismissal, and no preview JavaScript errors. These checks use generated WebM fixtures and mocked media delivery, not live backend uploads.

Earlier generated WebM fixture checks also verified playback, seeking, muting, and no horizontal overflow at 375px and 320px. Those checks did not use live uploads or backend media responses.

## Verification

A temporary browser fixture confirmed that the original toolbar was inert and that the corrected toolbar is interactive, with identical desktop toolbar and image bounds. Checks covered desktop and mobile information clicks, keyboard activation, opening the delete confirmation without deleting, focus restoration after closing information, and backdrop dismissal. TypeScript and focused Biome checks passed. This was a fixture check, not an authenticated backend mutation test.


## Preview navigation

Previous/next controls are always visible outside the media surface and remain inside the dialog focus scope. On desktop they sit 12px beyond each side, centered vertically. On narrow screens they sit below the image against the backdrop. Each has an accessible label and a 44px target; unavailable directions are disabled at the ends of the file list.

Desktop overlay padding reserves horizontal room for the controls, and media height is constrained on mobile too so the lower controls stay on screen. The controls are siblings of the transformed/clipped media surface, so zoom, clipping, and swipe animation cannot hide them. Browser checks covered ordinary and wide images, button and keyboard navigation, disabled endpoints, information-toolbar interaction, mobile bounds, and dismissal.

## Folder and tag memberships

`FileMemberships.tsx` uses the shared `CollectionInput.tsx` and reads attached values from `GET /files/{uuid}`. Each attached value is a pill with a labeled remove button. Typing filters existing choices; arrow keys and Enter attach an option, and Enter accepts an unambiguous typed match. New tags can be created and attached with Enter when the user has `canCreateTags`; folders are selected from existing folders. Creation and attachment are separate backend calls. If attachment fails after creation, the new tag remains available for retry.

While owned file details load, the information view shows the disabled Folders and Tags inputs in their final positions with their built-in loading indicators. The temporary loading label no longer adds and removes a row above the metadata. Read-only admin information uses a small corner spinner that does not take up a content row. Loading status remains available to screen readers.

Choices are loaded across every API page before local filtering because collection list endpoints only support pagination. This local filtering is limited to the complete membership picker, not paginated file searches. Query errors offer retry; failed mutations retain current memberships and display errors. Both inputs are disabled during a mutation; changes refresh file details and library data. Editing requires file ownership or file-management permission. Preview arrow shortcuts are suspended while the information sheet is open.

Fixture browser checks cover hover selection, bulk menus, keyboard attachment, pill removal, inline tag creation, and mobile bounds. Backend fixes remain tracked separately.

The membership and source editors use distinct, file-scoped React keys in `FileInformationContent.tsx`. Reusing the file UUID as both sibling keys caused React to retain duplicate Folders/Tags sections during detail loading and subsequent membership refreshes. Direct Enter attachment exposed the issue, but the reconciliation error was independent of selection method. Keep the key prefixes distinct while retaining the UUID so changing files resets each editor's local state.

`tests/file-information-browser.test.mjs` uses the isolated navigation fixture with `memberships=true` to start an image with an attached folder. It checks that loading, repeated direct Enter/arrow-key attachment and removal, and tag attachment retain exactly one Folders/Tags pair and original filename field, with one backend mutation per action and no duplicate-key errors. Run it using the opt-in environment variables documented in [Navigation performance](navigation-performance.md).

Membership inputs and the information sheet use the app's card/input backgrounds, standard field borders and focus styling, compact labels, and removable chips with an accent-tinted fill and clearer accent border. Dropdown options use the input surface for focus and hover. The shared control is also used by the tag-filter popover, so visual and keyboard behavior remain consistent.

## Text and unsupported files

The same viewer serves uploads, folder/tag files, and admin file browsers. Unsupported files and failed media show `FileDetailsPreview.tsx`: original filename, an explanation, download, and the same `FileInformationContent.tsx` used by the information sheet. UUID, stored filename, and hash are grouped under Technical details. Existing ownership and admin membership controls are preserved. File navigation and toolbar actions remain available in every mode.

`FileTextPreview.tsx` displays source with line numbers, selectable text, Copy contents, and a wrap toggle. Empty files have an explicit empty state. Arrow keys inside the text viewer scroll or select text without navigating files; previous/next buttons remain available. HTML, JSX, and Markdown are rendered as React text nodes, never interpreted as uploaded HTML or executable code. Copy preserves the decoded source's original line endings.

Recognized source languages use the system monospace font, including while highlighting loads or falls back because of limits or errors. Plain text uses the existing Noto Sans interface font. The preview's nested code and token elements explicitly inherit its font so the global per-element font rule cannot override that choice.

Word wrapping starts enabled for each opened file. Wrap lines is a toggle button with `aria-pressed`, using the filled treatment when enabled and outline when disabled.

ShareX `.sxcu` configurations are explicitly recognized as JSON, including when the backend reports a generic MIME type. They use JSON highlighting and monospace typography. Requests from `FileInformationContent` load metadata, not file bytes; successful metadata loading does not reclassify a file. In development, the default TanStack Start client uses React Strict Mode, so its effect remount can cancel an initial request and start another.

All non-media files are attempted as text, regardless of extension or MIME type, subject to the existing size and access limits. `src/utils/textPreview/fileType.ts` uses original filename (stored filename fallback) and MIME only to choose a highlighting grammar. Media MIME types still take precedence, so an MPEG `.ts` stays video. Known source extensions keep their grammar; otherwise the complete validated text is parsed as JSON, using JSON highlighting on success and plain text on failure. This also supports extensionless files and arbitrary custom extensions without an allowlist. `.ics` remains readable plain text.

Content reads use the typed `GET /api/v1/files/{uuid}/download` client with `parseAs: 'stream'` through the existing same-origin proxy. The inspected backend (`../../api/src/routes/v1/files/root.ts`) limits this endpoint to the owner and rejects quarantine. Consequently non-owned and quarantined text files show details without fetching content; this includes admin viewing another user's file. No backend permissions were changed. Public folder shares do not use this viewer and are unchanged.

The reader checks an initial sample of up to 8 KiB from the same download stream, rejecting recognizable binary container headers (including PDF, GIF, RIFF, Ogg, FLAC, and SQLite), invalid encodings, and binary controls. It continues incremental decoding and validation after that sample, preserving Unicode sequences split across chunks, and cancels the stream on rejection. No second content request or Range support is required. Detection is heuristic; readable bytes without a recognized container signature can still be shown as text.

The reader enforces 1 MiB both before fetching (when size is known) and while consuming the stream, with a 30-second request timeout. Closing or changing files cancels the read, and content query data is removed when unused. UTF-8 and BOM-marked UTF-16 are supported; invalid encodings, binary controls, and more than 10,000 lines fall back to details. Network failures offer retry. These limits are viewer limits, not upload limits.

Shiki runs in a disposable module worker, with only selected grammars and the current dark theme loaded on demand. Vite uses ES module worker output to preserve these dynamic imports. Source appears before highlighting finishes, and worker failure or a 5-second timeout keeps it readable as plain text. Highlighting is limited to 100,000 characters, 2,000 lines, 2,000 characters per line, and 30,000 output tokens. Changing or closing the preview terminates its worker. The app currently uses a fixed dark palette; additional viewer themes should follow any future app theme support.

The upstream reference at `../chibisafe/packages/next/src/components/FileTextViewer.tsx` fetches server-rendered HTML from the older `file/{uuid}/highlight` endpoint. The current generated API has no equivalent highlighting endpoint. Client-side token rendering is intentional and avoids adding a backend contract or inserting uploaded markup as HTML.

Focused tests cover classification, chunk boundaries, UTF encodings, empty/binary/oversized files, aborts, highlighting limits, and TSX tokenization. A temporary Playwright fixture verifies desktop/mobile bounds, actual worker highlighting, escaped markup, clipboard contents, wrapping, keyboard behavior, information-sheet interaction, mixed-file navigation, metadata, retry, and stale-request cleanup. These checks use mocked file responses, not the user's actual uploads or live backend authorization.

Content-detection regression checks additionally cover early stream cancellation, binary data after a readable sample, Unicode split at the sample boundary, incomplete Unicode at EOF, and content-based JSON recognition. A browser fixture confirms arbitrary-extension text, JSON highlighting and font selection, default wrapping, PDF/late-binary fallback, and one content stream per opened file.

## Progressive image previews

`FileImagePreview.tsx` opens images using the same versioned WebP thumbnail URL as the masonry. Its viewport-fitted frame uses the thumbnail metadata aspect ratio, reserving space before the original loads. Original dimensions are nullable and are not required. Thumbnail proportions are preserved by the backend, as confirmed by the project owner. If thumbnail dimensions are absent, the viewer uses original metadata when available, then decoded dimensions; with neither available it initially reserves a square, so that fallback can resize once the original is decoded.

The original downloads at high priority and is revealed only after `HTMLImageElement.decode()` resolves. The viewer swaps the source of one image element without remounting it, preserving zoom and pan. There is no additional fade delaying the upgrade. A small corner status appears after 200 ms if decoding is still pending; it does not dim or block the image. Reduced motion disables the status spinner and shortens the zoom double-tap animation.

A failed original leaves the thumbnail visible with an inline Retry button. Missing or failed thumbnails leave a reserved frame while the original loads. Toolbar download and open-in-new-tab controls remain available. State is scoped to the keyed file preview; closing or navigating away ignores stale decode results and clears pending timers. Adjacent originals are requested at low priority only after the selected image is decoded. Cleanup removes pending image sources, though cancellation of network work already started is browser-controlled. Non-image previews no longer speculatively preload adjacent image originals.

This intentionally improves on the original-only image branch in `../chibisafe/packages/next/src/components/dialogs/FileDialog.tsx`. It applies to the shared uploads, folder, tag, and admin viewer, not public shares. Media URLs and permissions are unchanged; the existing generated file-list metadata supplies thumbnail dimensions and the thumbnail version token, with no new API endpoints or schema changes.

A temporary Playwright fixture with delayed media responses verified immediate thumbnails, stable desktop/mobile bounds with null original dimensions, decoded source upgrades, preserved zoom, deferred neighbor requests, rapid navigation, retry after failure, missing/broken thumbnails, dismissal during loading, and reduced-motion loading status. This verifies browser behavior with fixture files, not live backend media delivery.

## Membership refresh scope

Folder/tag attachment and removal in the information dialog, bulk membership saves, and inline tag creation now use `src/utils/membershipRefresh.ts` through `useLibraryMutation`. These operations invalidate matching React Query caches without invalidating TanStack route loaders. The uploads query keeps its existing timestamp/key and visible masonry while refreshing, including active search, pagination, sort, and filters.

Refreshes cover affected file details, overlapping bulk membership snapshots, file search lists (personal, folder/tag scoped, admin, and file pickers), and lists/counts for the changed collection kind. All cached searches are marked stale because a membership change can introduce a file into a previously empty result. Folder changes also invalidate public folder metadata/file lists. Inline tag creation refreshes tag choices; ordinary membership changes do not refetch choice catalogs. File text, unrelated file details, sharing settings, collaborators, and account data retain their caches. Partial backend failures still refresh potentially changed data before reporting the error.

The backend remains `POST /api/v1/file-memberships`, with its existing permissions and per-file failure reporting. The reference `../chibisafe/packages/next/src/components/FileInformationDialogActions.tsx` also refreshed uploads; the intentional change here is retaining the active query identity and narrowing cache invalidation. No route, API schema, or permission changes are required.

Focused tests cover refresh scope, mixed bulk changes, inline tag creation, unrelated-cache retention, and keeping visible query data during a delayed fetch while updating filtered counts afterward.

A browser fixture exercised the real uploads browser and information-dialog removal with a mocked mutation response and delayed search response. It confirmed the folder pill updates, the original masonry card stays connected, uploads refetches once, route invalidation is not called, and membership choices are not refetched. No live memberships were changed.
