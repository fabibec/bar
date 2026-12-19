# 01-db-wireguard-docker: Flyway schema, TimescaleDB retention, WireGuard images & Compose

**TL;DR:** Added 14-day TimescaleDB retention, the full Bar/Kiosk/Invoice/Activity schema with starter seeds, dev/prod Docker Compose stacks, embedded WireGuard container startup, and updated `.env.example` and native-image CI for Java 27.

## What changed
- Telemetry tables now auto-drop data older than 14 days while keeping existing 7-day compression policies intact.
- Added core relational schema (`heating_config`, `app_user`, `app_user_role`, `drink_category`, `drink`, `invoice`, `drink_entry`, `payment`, `email_outbox`, `activity_log`, `bar_settings`) with strict `CHECK` constraints, 6 indexes, and idempotent starter seeds.
- Added `src/main/docker/entrypoint.sh` (invoked by both Java 27 JVM and Debian Bookworm native Dockerfiles) to manage `wg-quick up/down` with JSON logging and zero secret leakage.
- Invalid `WG_ENABLED`, relative/traversal/symlink/non-regular `WG_CONFIG_PATH`, invalid interface names, or missing config with `WG_ENABLED=true` fail fast with exit code `1`.
- Added `docker-compose.dev.yml` (256 MiB TimescaleDB + optional `mail` profile Mailpit), `docker-compose.yml` (prod app + `NET_ADMIN` + TimescaleDB healthcheck), `wireguard/wg0.conf.example`, `.env.example`, and updated `.github/workflows/native-image.yml`.

## Diagram
```mermaid
flowchart LR
  Start[Container start] --> Mode{WG_ENABLED}
  Mode -- invalid --> Fail1[JSON ERROR + exit 1]
  Mode -- false --> App[exec app]
  Mode -- auto/true --> Path{Valid regular .conf?}
  Path -- bad/traversal/symlink --> Fail1
  Path -- missing & true --> Fail1
  Path -- missing & auto --> App
  Path -- present --> WgUp[wg-quick up + log endpoint only]
  WgUp --> App
  App --> Stop[TERM/INT or exit]
  Stop --> WgDown[wg-quick down]
```

## Assumptions
| Assumed | Why | If wrong / how to check |
|---|---|---|
| `WG_ENABLED` defaults to `auto`, `WG_CONFIG_PATH` to `/etc/wireguard/wg0.conf` | Matches handoff and allows running locally without a tunnel while enforcing strict startup in prod when set to `true` | Override via container env vars |
| Dockerfiles run as `root` | `wg-quick` invokes `ip`/`nft`/`iptables`/`sysctl`, which require root alongside `CAP_NET_ADMIN` | Move WireGuard to a dedicated sidecar container with `network_mode: service:wg` if unprivileged app UID is required |
| Interface name matches `^[a-zA-Z0-9_=+.-]{1,15}$` | Linux network interface length/character limit; prevents invalid names or option injection | Rename mounted file to e.g. `wg0.conf` |
| `mailpit` uses Compose profile `mail` | Prompt marked Mailpit optional; keeps default `docker compose -f docker-compose.dev.yml up -d` lightweight | Start with `--profile mail` or remove `profiles` in `docker-compose.dev.yml` |
| `prod` `docker-compose.yml` requires `DB_PASSWORD` via `:?` | Fail fast rather than shipping a weak default password | Supply `DB_PASSWORD` in `.env` |
| `eclipse-temurin:27-jre` and `debian:bookworm-slim` base tags | Both verified reachable via `docker manifest inspect`; `temurin:27-jre-noble` tag was unavailable | Pin digests or change `FROM` in `Dockerfile.jvm` / `Dockerfile.native` |
| `native-image.yml` uses `pnpm` v10 and `src/main/webui/pnpm-lock.yaml` | Requested by handoff; repo currently still has `package-lock.json` | Generate `pnpm-lock.yaml` in the frontend task before CI runs |
| `V2.0.1` seeds 4 categories + 9 German bar starter drinks | Matches handoff examples; idempotent via `ON CONFLICT` / `WHERE NOT EXISTS` | Edit `V2.0.1__Seed_Defaults.sql` before first prod deploy |
| `MigrationSchemaTest` disables OIDC and Quinoa via `@TestProfile` | `application.properties` still holds old Keycloak placeholders until Task 03 | Re-run full `./mvnw test` after Task 03 and sibling ArC test fixes |

## Files & tests
- `src/main/resources/db/migration/V1.0.2__Timescale_Retention_14d.sql` - 14-day retention policies for both hypertables.
- `src/main/resources/db/migration/V2.0.0__Bar_Core_Schema.sql` - Core schema, constraints, default `heating_config`, 6 indexes.
- `src/main/resources/db/migration/V2.0.1__Seed_Defaults.sql` - Idempotent `bar_settings`, categories, and drinks seed.
- `src/main/docker/entrypoint.sh` - Strict WireGuard lifecycle wrapper with JSON logging and key redaction.
- `src/main/docker/Dockerfile.jvm` / `Dockerfile.native` - Java 27 JRE and Debian Bookworm native images with WireGuard tools.
- `docker-compose.dev.yml` / `docker-compose.yml` - Dev (256 MiB DB + optional Mailpit) and prod stacks.
- `wireguard/wg0.conf.example` / `.env.example` / `.github/workflows/native-image.yml` - Placeholder WG template, Zitadel/Shelly/SMTP env vars, Java 27 + pnpm + `Dockerfile.native` CI.
- `src/test/java/bar/app/db/MigrationSchemaTest.java` - Quarkus Dev Services test verifying retention/compression policies, schema/indexes, seed idempotency, and `CHECK` constraint failures.
- Tests verified directly: `psql` against `timescale/timescaledb:latest-pg17` (all 5 migrations, duplicate seed, 4 jobs, 6 indexes, 24 negative `CHECK` cases), `bash -n` + 10 `entrypoint.sh` edge/secret-redaction tests, `docker compose config -q` (dev, prod, and missing-`DB_PASSWORD` failure), `spotless:check` on `MigrationSchemaTest.java`.

## Open questions
- `.dockerignore` (outside task scope) currently ignores everything except `target/*`, which blocks `COPY src/main/docker/entrypoint.sh` during `docker build`. Add `!src/main/docker/entrypoint.sh`.
- `.gitignore` (outside task scope) does not yet ignore `wireguard/wg0.conf`. Add `wireguard/wg0.conf` before creating real keys.
- `./mvnw test -Dtest=MigrationSchemaTest` is currently blocked at ArC augmentation by parallel sibling tests (`AuthRbacSecurityTest$1`, `ShellyWsClientTest$1`, `ShellyWsClientTest$2` implementing `@ConfigMapping AppConfig` anonymously). Re-run after those are fixed.
- Global `./mvnw spotless:check` reports formatting issues in 3 sibling files (`DeviceService.java`, `ShellyWsClient.java`, `DeviceWebSocket.java`).
