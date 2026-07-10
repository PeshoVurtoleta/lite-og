# Changelog

All notable changes to `@zakkster/lite-og` are documented here.
The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/),
and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [1.1.0]

### Added
- **Character-level fallback wrapping**: any word (or span run) wider than
  `maxWidth` is broken at character boundaries so it can never overflow the box.
- **`maxLines` + ellipsis truncation**: when wrapped content exceeds `maxLines`,
  the last visible line is trimmed and terminated with `...`.
- **Rich text spans** (`spans: [{ text, color?, font? }]`): multiple styles laid
  out as a single flow with shared greedy wrapping and line progression. The
  node's `font`/`color` act as defaults for spans that omit them.
- Exported `VERSION` constant.

### Fixed
- Rich-text `maxLines` ellipsis now accounts for the width of the preceding
  segments on the last line, so the trailing `...` fits within `maxWidth`
  instead of being sized against the last segment alone.

### Notes
- Public API is unchanged from 1.0.0; plain `text` nodes behave as before.
- `@napi-rs/canvas` remains a lazily-imported peer dependency.

## [1.0.0]

### Added
- Initial release: declarative scene-graph to PNG/JPEG/WebP `Buffer` via
  `renderOG`, backed by Canvas2D (`@napi-rs/canvas`).
- Nodes: `text`, `rect`, `image`, `line`, and translate-only `group`.
- Backgrounds: solid color, linear/radial gradient, and fitted image.
- Greedy word-wrapping with `maxWidth`; `align`, `lineHeight`, `letterSpacing`,
  `shadow`, and `opacity` on text.
- Hi-DPI rendering via `scale` (logical coordinates, scaled output resolution).
- Bounded LRU image cache with `setImageCacheLimit`, `imageCacheSize`,
  `clearImageCache`.
- Font registration via `loadFont` / `listFonts`.
- Typed `OGError` with `code` values: `missing_canvas`, `invalid_scene`,
  `font_load_failed`, `image_load_failed`, `unsupported_node`.
