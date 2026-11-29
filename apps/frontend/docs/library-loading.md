# Library loading skeletons

`/uploads`, `/folders`, and `/tags` use `LibrarySkeleton` while their browser queries are pending. File searches and pagination use the same placeholders, using the same fixed placeholder for masonry and list views. Folder and tag detail browsers inherit the file query skeleton through `UploadsBrowser`.

Uploads keeps `UploadsPending` for route suspension, but normal client navigation renders its real toolbar and result skeleton while shared queries load. Overview and collection pages likewise retain their real headings and controls. SSR queries hydrate into the same cache. See [Navigation performance](navigation-performance.md).

The shared component renders one 320px-tall loading panel with three compact placeholder rows centered inside it. It does not model result cards or read viewport hooks, saved preferences, or result counts. Server rendering, hydration, and pending queries therefore produce the same skeleton geometry, avoiding the former jump from four cards to eight when media-query hooks initialized. The existing `Skeleton` primitive uses the theme foreground at low opacity and only pulses when reduced motion is not requested. Decorative shapes are hidden from assistive technology; an output status announces the loading collection.

Key files: `src/components/library/LibrarySkeleton.tsx`, `src/components/Skeleton.tsx`, `src/components/library/CollectionBrowser.tsx`, `src/components/Masonries/files/UploadsBrowser.tsx`, and `src/routes/_default._dashboard.uploads.tsx`.

This is a presentation change. API calls, permissions, error handling, and empty states remain controlled by the existing browsers. The placeholder deliberately does not predict content geometry. The final content can differ in height, but the loading panel stays stable until it is replaced.

The shared `Masonry` wrapper also requires a caller-provided skeleton fallback during server rendering and hydration, before Masonic can safely construct its `ResizeObserver`. This covers direct refreshes even when route data is already available, including public file grids.
