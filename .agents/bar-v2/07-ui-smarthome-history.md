# 07-ui-smarthome-history: Climate Dashboard & 14-Day History

**TL;DR:** Replaced the `/dashboard` and `/history` stubs with an Apple-style live climate/heating dashboard (`shelly-wall-dashboard` control parity) and an interactive Chart.js history view with heating-interval shading and Vitest coverage.

## What changed
- `/dashboard`: stub -> responsive 2-card hero layout showing live temperature (`21,4 °C` / `--.- °C`), trend pill (`↑`/`↓`/`–`), humidity, battery badge (`< 20%` danger red), link status dot (`ONLINE` / `OFFLINE` / `FEHLER`), and role-gated quick actions.
- Heating card: read-only status pill for `member`; interactive power toggle, `AUTO` switch with hysteresis badge, clamped `10,0–30,0 °C` target stepper (`0,5 °C` steps), `0–12 h` countdown timer (`TIMER: AUS` / `TIMER: HH:MM`), and `Auto-Aus` footer for `smarthome`/`admin`.
- `/history`: stub -> timeframe segmented control (`24h`, `3T`, `7T`, `14T`), `Min`/`Ø`/`Max`/`Heizzeit` KPI cards, optional `+ Luftfeuchte` secondary Y-axis toggle, and Chart.js time-series chart with shaded `isOn` heating bands and live light/dark token updates.
- Bad/missing data handling: runtime type guard rejects malformed `/api/history` payloads, stale out-of-order HTTP responses are ignored, HTTP 403 renders a clear permission message, and `LoggerService` logs fetch/payload errors without stray `console.log`.

## Diagram
```mermaid
flowchart LR
  U[User] --> D[/dashboard/]
  D -->|climate tap: smarthome/admin| H[/history/]
  D -->|commands| WS[SmarthomeService]
  H -->|GET /api/history?hours=...| V{isValidHistoryResponse}
  V -- yes --> C[Stats + Chart.js + heating bands]
  V -- no / HTTP error --> E[Inline error + Retry + LoggerService]
```

## Assumptions
| Assumed | Why | If wrong / how to check |
|---|---|---|
| Temperature/target formatted with German comma (`21,4 °C`, `21,0 °C`) and `--.- °C` when null | Matches German UI copy and dashboard spec example | Adjust `formatTemperature` in `dashboard.ts` / `formatKpiTemp` in `history.ts` |
| Timer rounds up remaining seconds to whole minutes (`Math.ceil(s / 60)`) | Avoids showing misleading `TIMER: 00:00` while `< 60 s` remains active | Switch to `Math.floor` in `formatTimer` in `dashboard.ts` |
| Climate card navigation to `/history` and HTTP 403 message gated to `smarthome`/`admin` | Backend `HistoryResource` enforces `@RolesAllowed({"smarthome", "admin"})` | Update role check if `HistoryResource` grants `member` access |
| Quick action `Getränk buchen` hidden when user lacks `member`/`treasurer`/`admin` | Matches `app.routes.ts` guard for `/drinks` to avoid dead links | Update `canBookDrinks` in `dashboard.ts` if route roles change |
| Open `isOn: true` switch interval closes at latest timestamp in response (clamped to window) | Keeps `Heizzeit` bounded within the queried timeframe without inventing future time | Change `resolveWindowEnd` in `history.ts` to use `Date.now()` |

## Files & tests
- `src/app/features/dashboard/dashboard.ts` - Climate & heating dashboard, pure formatting/clamping helpers, quick actions
- `src/app/features/dashboard/dashboard.spec.ts` - 11 tests: formatting, clamping, low-battery badge, role gating, bounds disabling, offline toast, card navigation
- `src/app/features/history/history.ts` - History view, DTO guard, KPI/interval helpers, Chart.js rendering with heating bands & theme reactivity
- `src/app/features/history/history.spec.ts` - 12 tests: timeframe requests (`24|72|168|336`), KPI math, interval clamping, malformed payload rejection, empty/error/403/retry states, stale response race guard
