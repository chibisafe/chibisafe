# Component library

## Development playground

Open `/style` from the sidebar while running `pnpm run dev`. The shared parent layout requires a validated session before the style page renders. Signed-out visitors are redirected to login with `/style` as the return destination. It uses the shared sidebar layout.

Both the link and route use `import.meta.env.DEV`. Production requests return 404, and the conditional import excludes the showcase component from the production bundle. This is a development tool, not an account permission. There are no new backend endpoints or mutations.

The page demonstrates three button treatments, disabled and pending actions, icon buttons, a split upload action, text inputs, validation, password visibility, and switches. The file picker only reports selection; it never reads or uploads file contents. Folder creation and upload settings are local previews. Status updates use a live output element.

## Direction and shared controls

Buttons use a shared medium weight (500), including nested labels, so upload, collection creation, and admin CTAs match the `/style` specimens. `UploadFilesButton` already composes the shared `Button` on both Files and Overview. Button descendants inherit the weight instead of picking up the global element default independently.

Internal links pass React Aria's `className` and children render props through separate adapter props before reaching TanStack Router. This preserves interaction styles and layouts such as the homepage logo/name row without the router stringifying the style callback.

Use the Ink canvas (#101114), with Sky (#a8ccf0) for primary actions and selected preferences. Use eight-pixel control corners, subtle surface shadows, persistent field labels, and visible focus. Retain the existing typography and root font smoothing.

- `src/components/ui/Button.tsx` and `src/styles/ui/button.ts`: existing React Aria button, refined filled/outline/discreet variants, 44px standard targets, and a subtle 1px downward press shift and a `static` prop that disables it. Existing specialized variants remain available. Shared changes affect existing consumers.
- `src/components/ui/ButtonGroup.tsx`: React Aria Group for adjacent buttons. Provide an accessible group name. Compose independent FileTrigger/DialogTrigger children as demonstrated by the page, and use static buttons to keep seams still while pressing.
- `src/components/ui/TextField.tsx` and `Field.tsx`: shared dark fields, helper/error text, forwarded input props, and keyboard-accessible named clear/reveal controls. Clearable fields use controlled value/onChange. Explicit invalid state is respected; a validation-message callback alone does not mark a field invalid.
- `src/components/ui/Switch.tsx`: existing React Aria switch, Sky selection, thumb translation, visible focus, and a 44px label target.
- `src/styles/components.css`: control surfaces and state styles, with reduced-motion and forced-colors handling.
- `src/components/style/StylePage.tsx`: development specimens and local interaction state.
- `src/routes/_default.style.tsx`: development guard and conditional showcase import.

React Aria Components is upgraded to 1.21.1 and React Aria to 3.52.1. No additional production dependency was added.

## Scope and next decisions

This is the first component design study, not a product feature port. No upstream behavior or backend contract changes are intended. The existing upload component still owns its upload transport and options behavior; the playground is the proposed composition for discussion.

Selects, dialogs, and specialized legacy button variants have not received a visual pass. Checkboxes and tables now share the selection styling described below. Shared fields also affect number fields. The direction follows the app's existing dark palette; a separate light palette is not part of this study. Decide on broader migration and navigation consolidation after reviewing these basics.

## Original study validation

TypeScript, repository-wide Biome, and the production build pass. Browser checks covered 1440px and 390px layouts, no mobile horizontal overflow, popover Escape/focus restoration, keyboard switch changes, form errors, text clearing, and password reveal. Axe reported no violations within the playground main region; this does not replace manual assistive-technology testing. Production HTTP requests to /style returned 404 and the showcase copy was absent from the output bundle.

## Accent comparison

The /style accent radio group offers Tangerine, Ivory, White, Sage, Sky, and Lilac. Selection updates primary buttons, hover colors, selected switches, focus rings, and the palette swatch immediately. Arrow keys move between options. Overrides are scoped to the playground and explicitly passed to its portaled options popover. Other pages keep their current colors; reloading resets to Sky. The selected hex value is shown for reference.

Sky is the default for the refined shared controls, using accent/accent-hover theme tokens. Playground overrides remain local; Ink (#101114) is the default canvas; surface and control colors retain their original values.

Canvas, Surface, and Control each have a React Aria color picker with a saturation/brightness area, hue slider, and hex field. Changes apply live to the playground canvas, specimen panels, and controls, including the upload-options portal. Color-picker popovers keep a fixed dark surface so they remain usable during experiments. Reset palette restores the Ink canvas, original surface/control colors, and Sky accent; changes are local and reset on reload. These development-only pickers live in components/style/ThemeColorPicker.tsx.

Each theme role now has a consistent preset row followed by Custom. Accent retains its six presets; Canvas, Surface, and Control each offer Original, Ink, Graphite, Slate, and Warm shades. Custom opens the same accessible color area, hue slider, and hex field for every role. Preset selection reflects the current color, including colors entered manually that match a preset. Custom accent hover colors are mixed toward white. The chooser itself uses a fixed dark background to remain readable while experimenting.

## Navigation elevation

Use the shared Tailwind `shadow-floating` utility for the subtle top highlight and layered drop shadow. It is defined by `--shadow-floating` in globals.css and applied by the shared `.card` class. Sidebar sections, page-header panels, and masonry containers inherit it automatically. The card base is in Tailwind's components layer so utility overrides win. Colors and layout are unchanged.


## Shared checkbox and table selection

`Checkbox.tsx` and `Table.tsx` use the current accent and dark control palette globally, including uploads, account/admin tables, and permission forms. Checkbox surfaces and row states live in `src/styles/components.css`.

- Checkboxes use 18px boxes with 5px corners, quiet neutral borders, and a 40px minimum control target. Selected and mixed states use the accent with a dark, heavier check/minus mark. Icon descendants explicitly inherit the box color so the global text rule cannot wash out the glyph.
- Hover, keyboard focus, disabled, and invalid states are distinct. Forced colors use system Highlight/HighlightText; reduced motion removes transitions.
- Tables use a 10% accent tint for selected rows and 15% on selected hover/focus. Normal hover is a faint neutral tint. The header separator uses 10% white and body dividers use 8% white. Selection and focus no longer use the old tangerine palette.
- Shared selection columns reserve room for checkbox targets. Uploads list rows rely on these shared colors rather than local overrides.

Browser checks covered checked/mixed/select-all states, visible checkmark contrast, keyboard toggling and focus, disabled controls, forced colors including hover, reduced motion, and mobile overflow. These are presentation changes with no API or permission changes.


## Floating brand mark

The sidebar uses the original SVG artwork from the sibling `chibisafe/packages/next/src/components/svg/ChibisafeLogo.tsx`, adapted as a synchronous, typed `src/components/svg/ChibisafeLogo.tsx` component. It is a named home link above the navigation groups. The source component's Next-specific custom-logo settings fetch is not part of this visual experiment.


## Modal surfaces

The shared `modalContentStyles` in `src/components/ui/Modal.tsx` uses `bg-card` and `shadow-floating`, matching panel surfaces and their layered shadow in both system color schemes. This includes Create folder and other `DialogContainer` dialogs, as well as the file preview media surface. The backdrop and modal width presets are unchanged.

## Reference-inspired card study

Shared .card surfaces now use an 8px radius, a solid background, a uniform 7% white border, and the existing shadow-floating elevation. The base surface color, Ink canvas, and Sky accent remain the palette anchors. This applies to sidebar groups, page headers, masonry wrappers, and style specimens. It does not change the masonry items or upload behavior.

The sidebar follows the supplied image with compact full-width icon rows and a Sky-tinted active row with a narrow illuminated left indicator. Main, Account, and Admin use card surfaces. Tools uses plain, muted links aligned with its heading, without a card. External destinations have small external-link icons; ShareX uses a download icon and opens the [configuration dialog](sharex.md). Link rows are 28px tall to read as a compact group, with 44px targets on touch devices. Link supplies aria-current for the selected page; keyboard focus has an inset outline, touch rows are at least 44px tall, and reduced-motion/forced-colors preferences are respected. Sidebar.tsx keeps the repeated group/link markup in one rendering path. Panel uses the project's merging helper so its zero-padding sidebar treatment overrides the default content padding reliably.


## Sidebar-only layout

The top navbar is removed. The shared _default layout now owns the sidebar and content columns, so uploads, account/admin pages, home, and the dev-only style page retain navigation for authenticated viewers. Signed-out public pages do not mount the sidebar or account Settings modal. The dashboard layout still owns its session guard, upload queue, and library events. The existing mobile disclosure contains the same sidebar.

The logo is 82px tall above the sidebar groups, matching the desktop toolbox card's controls, padding, borders, and scroll clearance. Its 28px top offset aligns it with the toolbox below the breadcrumb row. Account includes Preferences, which opens the existing user-settings sheet, and the existing login/logout controls. Style is the final development-only Admin item. In development, the Admin group remains visible even without admin permissions so the playground stays accessible. Production navigation still filters the group by permissions. No backend, permission, or settings-persistence behavior changes.


## System design playground

The `/style` page uses a single “System design” heading and component names for section titles. Study numbering and decorative prose have been removed. The output region starts empty and reports interactions.

The playground now also includes the existing checkbox/group, select, number field, selectable table, menu, modal, sheet, tooltip, breadcrumbs, pagination, and skeleton components. Examples include mixed/disabled/invalid checkboxes, selected table rows, disabled menu actions, an empty table, and local dialog confirmation. Pagination demonstrates the shared control with a sample result count independently of the three-row table. All preview state is local; no API requests or mutations are introduced. The breadcrumb links to the existing folders route.

Key files are `src/components/style/StylePage.tsx` and `src/components/Sidebar.tsx`. The route guard and conditional development import are unchanged. This is a component showcase update, not an upstream feature port. Backend contracts and permissions are unchanged.

Validation for this update: TypeScript, repository-wide Biome, and the production build pass. A local Chromium check covered opening and dismissing the dialog and sheet, menu actions, select changes, pagination, and checkbox label activation with no page errors. The 390px layout has no document-level horizontal overflow. The development route returns HTTP 200 with the new sections and without the removed decorative copy. The production build emits dependency-level `use client` directive warnings.

## Shared library cards

`SelectableCard` and `CardSelectionCheckbox` in `src/components/library/SelectableCard.tsx` own the selection ring and raised checkbox control for uploads, folders, and tags. The checkbox uses a 44px touch target (40px on desktop), appears on hover or keyboard-visible focus, and stays visible during selection. Change these components when adjusting card selection styling rather than adding per-page variants.

`CollectionCard` owns folder/tag cover media, labels, hover transitions, selection interactions, and upload drop targets. Both collection pages use it, with owner-only folder settings and folder NSFW masking preserved. Collection cards have no hover border or scale. Settings trigger transitions are shared through `src/styles/collectionCard.ts`; focus restoration remains compatible with pointer and keyboard dismissal.

Folder/tag masonry render components are defined at module scope. Do not replace them with inline functions: Masonic treats the renderer as a component type, and changing it during selection remounts cards and resets hover animations and dialog state.

`tests/collection-cards-browser.test.mjs` checks shared checkbox/ring styles, card DOM identity and hover continuity across selection changes, absence of collection hover borders/scaling, pointer/keyboard modal dismissal, and touch hit targets. It uses `NAVIGATION_TEST_BASE_URL` and `NAVIGATION_PLAYWRIGHT_MODULE` against `tests/fixtures/navigation-backend.mjs`; it is skipped without that isolated browser setup.
