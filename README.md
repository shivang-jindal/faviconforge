# faviconforge

One command turns an SVG or PNG icon into the favicon kit a site actually needs - vector icons, a maskable variant, the web app manifest, browserconfig, an HTML snippet and a README for the output folder. Zero dependencies, no build step, no paid favicon service.

It is a free replacement for paid favicon generators and for hand-assembled `<link>` tag sets: every file is generated from one source icon, the manifest references real files with real sizes, and `faviconforge check` re-validates the folder afterwards.

- Zero dependencies - runs directly on Node 24 with native TypeScript type stripping
- Detects the source by content (PNG signature or SVG markup), not by file extension
- SVG source: `favicon.svg` plus `favicon-maskable.svg` with safe-zone padding, and a manifest that declares both `any` and `maskable` icons
- PNG source: exact-size manifest icons, a hand-built `favicon.ico` (PNG-in-ICO container), and `apple-touch-icon.png` when the PNG is 180x180
- `site.webmanifest` with name, derived short name, theme/background colors and icons
- `browserconfig.xml`, a paste-ready `head.html`, and a README inside the output folder
- `faviconforge check` validates the manifest JSON, referenced files, declared vs actual PNG sizes, the ICO directory and the apple-touch-icon size
- Never fakes a raster icon: an SVG source stays vector, because rasterizing needs a renderer

## Requirements

Node.js 24 or newer. Nothing else - no ImageMagick, no headless browser, no native modules.

## Install

Not published to npm yet. Run it from a checkout:

```sh
git clone https://github.com/shivang-jindal/faviconforge.git
cd faviconforge
node src/cli.ts --help
# optional: put `faviconforge` on your PATH
npm link
```

## Usage

```text
faviconforge icon <icon.svg|icon.png> --out <dir> --name <name> [--theme-color <#hex>] [--bg <#hex>] [--base-path <path>]
faviconforge check <dir> [--json]
```

| Command / flag       | Meaning                                                                 |
| -------------------- | ----------------------------------------------------------------------- |
| `icon <source>`      | Generate a kit from an SVG or PNG source                                 |
| `check <dir>`        | Validate a kit folder                                                   |
| `--out <dir>`        | Output directory (required; created if missing)                          |
| `--name <name>`      | Application name for the manifest (required)                             |
| `--theme-color <hex>`| Theme color, `#rgb` or `#rrggbb` (default `#ffffff`)                      |
| `--bg <hex>`         | Background color, `#rgb` or `#rrggbb` (default `#ffffff`)                 |
| `--base-path <path>` | URL path the kit is served from (default `/`; `docs` becomes `/docs`)     |
| `--json`             | With `check`: print a machine-readable report                            |
| `-h`, `--help`       | Show help                                                               |
| `-v`, `--version`    | Print the version                                                       |

Exit codes: `0` success, `1` a file could not be read or written (or `check` found problems), `2` bad usage.

### check --json

`check --json` prints one JSON document instead of the human checklist, for CI and scripts:

```json
{
  "tool": "faviconforge",
  "version": "0.1.0",
  "dir": "public",
  "files": 6,
  "ok": false,
  "errors": 1,
  "warnings": 1,
  "findings": [{ "severity": "error", "file": "site.webmanifest", "message": "is not valid JSON: ..." }]
}
```

The exit code is unchanged (`1` when there are errors, `0` otherwise), so it drops into a pipeline as-is.

## Examples

From an SVG:

```sh
faviconforge icon icon.svg --out public --name "My App" --theme-color "#0f172a" --bg "#f8fafc"
```

```text
faviconforge: wrote 6 files to public
  favicon.svg
  favicon-maskable.svg
  site.webmanifest
  browserconfig.xml
  head.html
  README.md
note: no PNG or ICO icons were generated: rasterizing SVG needs a renderer, so give faviconforge a PNG source for those
note: apple-touch-icon needs a 180x180 PNG because iOS does not support SVG icons
```

From a PNG:

```sh
faviconforge icon icon-32.png --out public --name "My App"
```

```text
faviconforge: wrote 6 files to public
  favicon.png
  favicon.ico
  site.webmanifest
  browserconfig.xml
  head.html
  README.md
note: apple-touch-icon.png was skipped: iOS expects a 180x180 PNG and the source is 32x32
note: no maskable icon was generated for a PNG source: maskable padding needs image editing
```

Validate a kit:

```sh
faviconforge check public
# faviconforge: public: 6 files checked, no problems
```

A broken folder fails with exit code 1 and one line per problem:

```text
warning site.webmanifest: short_name is missing; launchers will fall back to name
error   site.webmanifest: theme_color must be a hex color string
error   site.webmanifest: background_color must be a hex color string
warning site.webmanifest: start_url is missing
warning site.webmanifest: display is missing
error   site.webmanifest: icons[0].src "missing.svg" does not exist in the kit directory
error   browserconfig.xml: is missing; run faviconforge icon to generate a kit
warning head.html: is missing; paste its tags into your <head> once generated
warning README.md: is missing; the generated kit documents itself in this file
faviconforge: public: 4 errors, 5 warnings
```

## What gets written

| Source  | Files                                                                                                              |
| ------- | ------------------------------------------------------------------------------------------------------------------ |
| SVG     | `favicon.svg`, `favicon-maskable.svg`, `site.webmanifest`, `browserconfig.xml`, `head.html`, `README.md`             |
| PNG     | `favicon.png`, `favicon.ico` (square, <= 256), `apple-touch-icon.png` (180x180 only), `site.webmanifest`, `browserconfig.xml`, `head.html`, `README.md` |

The generated `head.html` uses root-relative paths under `--base-path` (`/favicon.svg` at the site root, `/docs/favicon.svg` for `/docs`), and the manifest `start_url` follows the same base. The generated `README.md` in the output folder explains each file and how to add the missing raster pieces by hand.

## How the binary formats are handled

- PNG dimensions are read from the IHDR chunk (width/height are big-endian 32-bit values at fixed offsets) - no decoding, no re-encoding.
- `favicon.ico` is written by hand: the 6-byte `ICONDIR` header, one 16-byte `ICONDIRENTRY` per image, then the raw PNG payload. ICO has always allowed PNG-compressed entries, and every browser that matters plus Windows Vista+ reads them. The size byte encodes 256 as 0.
- The maskable SVG is a full-bleed square canvas with the source nested as an inner `<svg>`; the artwork is inset 10% per side so launcher masks do not cut it off.
- All generated values that reach HTML or XML are escaped.

## Limits

- **SVG is never rasterized.** Turning an SVG into PNG needs a renderer, so an SVG source produces no PNG, ICO or apple-touch-icon - and the tool says so instead of writing a fake one. Render a PNG first and run faviconforge on it.
- The maskable variant is an SVG, so it is declared with `sizes: "any"`. PNG maskable icons are not generated: padding a raster image needs an image library.
- `apple-touch-icon.png` is only written when the source is exactly 180x180. Other sizes are skipped with a note rather than mislabeled.
- `favicon.ico` embeds a single PNG entry, at the source's own size. There is no downscaling to 16/32/48.
- The maskable safe zone is the central 80% circle: a 10% inset protects the edges, but corner detail can still be clipped by a circular mask.
- `check` understands the file types faviconforge generates (`.svg`, `.png`, `.ico`, `.json`, `.webmanifest`, `.xml`, `.html`, `.md`, `.txt`). ICO parsing supports PNG-compressed entries, which is what the tool writes.
- Colors are limited to `#rgb` and `#rrggbb` hex values.
- `--base-path` changes the snippet paths and manifest `start_url`; the files still sit flat in the output folder.
- Not published to npm yet.

## Layout

```text
src/
  cli.ts       argument dispatch, file output, exit codes
  args.ts      flag parsing and validation
  kit.ts       kit assembly, manifest, browserconfig, generated README
  svg.ts       SVG inspection, viewBox math, maskable variant
  png.ts       PNG signature and IHDR size reading
  ico.ts       ICO container build and parse
  snippet.ts   HTML head snippet with escaping
  check.ts     kit validation (pure) and directory snapshot
  color.ts     hex color normalization
  version.ts   version constant
test/          node:test suites and real SVG/PNG fixtures
```

## Tests

```sh
npm test
# or
node --test
```

108 `node:test` cases cover manifest correctness, ICO container bytes, maskable padding math, snippet escaping and base paths, PNG/ICO parsing, validation errors and the CLI end to end (exit codes and written files).

## License

MIT - see [LICENSE](LICENSE).
