# 13-pwa-and-app-icon: Full-bleed app icon & PWA polish

**TL;DR:** Replaced the small double-bordered beer bottle icon with a full-bleed midnight-navy gradient icon across all PWA/favicon sizes, split manifest `any`/`maskable` entries, added iOS meta tags, excluded `/api`, `/ws`, `/q` from Service Worker navigation, and reused the new icon on `/login`.

## What changed
- Old `icon-512x512.png` (pre-rounded box with ~20% white border) -> full-bleed 1:1 midnight-navy icon with bold white bottle (~72% height) regenerated across `72..512` + `180x180` + multi-size `favicon.ico`.
- `manifest.webmanifest`: added `id`, `description`, `theme_color`/`background_color` (`#0f224a`), updated `name`/`short_name` to `Die Bar`, and split `"purpose": "any"` and `"purpose": "maskable"` icons.
- `index.html`: added `apple-mobile-web-app-capable`, `apple-mobile-web-app-status-bar-style`, `apple-mobile-web-app-title`, `180x180` `apple-touch-icon`, and `favicon.ico`.
- `ngsw-config.json`: added `navigationUrls` excluding `/api/**`, `/ws/**`, `/q/**`.
- `login.ts`: replaced placeholder Lucide icon box with `icons/icon-180x180.png`.

## Assumptions
| Assumed | Why | If wrong / how to check |
|---|---|---|
| `orientation: "portrait-primary"` in manifest | App is mobile-first (Kiosk works on landscape tablets in browser/desktop) | Remove `orientation` in `manifest.webmanifest` if Kiosk tablets install the PWA in landscape |
| Manifest `theme_color` `#0f224a` | Matches the new full-bleed app icon splash screen | Change `theme_color` / `background_color` in `manifest.webmanifest` |
| Service Worker remains prod-only (`!isDevMode()`) | Avoids stale cache issues during local Angular dev server reloads | Check `provideServiceWorker` in `src/main.ts` |

## Files & tests
- `src/main/webui/public/icons/icon-*.png`, `public/favicon.ico`, `src/main/resources/META-INF/favicon.ico` - Regenerated icons verified with dark-navy corners.
- `src/main/webui/public/manifest.webmanifest`, `src/index.html`, `ngsw-config.json`, `src/app/features/login/login.ts` - PWA config & login icon.
- Tests: `biome check`, `tsc --noEmit`, `ng test --watch=false`, `ng build`, `./mvnw package -DskipTests`, and live checks on `manifest.webmanifest`, `ngsw.json`, and `icon-512x512.png`.
