# dev-3.0 logo

The mark is a terminal prompt (`>`) followed by three Kanban columns; the single accent card is "done".

| File | Use |
|---|---|
| `dev3-app-icon.svg` | macOS app icon master — 824 px tile on the 1024 px Apple grid, transparent margin |
| `dev3-mark.svg` | Full-bleed mark for favicons, the website and the artifact template |
| `dev3-mark-light.svg` | Same mark for light backgrounds (deeper blue, near-black cards) |

Edit the SVGs, then run `scripts/render-icons.sh` (macOS) to regenerate `icon.iconset/`, `docs/icon*.png`, the
renderer favicons and `src/assets/artifact-template/dev3-icon.png`. It renders through AppKit because
`qlmanage` flattens transparency onto white. The Android launcher vector
(`android/app/src/main/res/drawable/ic_launcher_foreground.xml`) is hand-scaled from `dev3-mark.svg`.
