# Deploy (bar.f-becker.dev + bar-test.f-becker.dev)

One `compose.yml` serves both instances; only `.env` differs.

| Instance | Server path | `BAR_PREFIX` | `BAR_IMAGE_TAG` | `BAR_HOST` | Built from |
|---|---|---|---|---|---|
| prod | `~/containers/bar/app` | `bar` | `latest` | `bar.f-becker.dev` | `main` |
| test | `~/containers/bar/test` | `bar-test` | `dev` | `bar-test.f-becker.dev` | `dev` |

Each instance has its own DB (`data/postgres/`), DB password, `wireguard/` and Zitadel service token.

## How updates ship
Push to `main` or `dev` → GitHub Actions builds the native image → pushes `:main`/`:dev`
(`main` also gets `:latest` and a date tag) → calls the Watchtower HTTP API → Watchtower
restarts the label-enabled app containers whose tag changed. DB containers are not watched.

## First setup (shown for prod; for test use `bar/test` and the values from the table)
```sh
mkdir -p ~/containers/bar/app/{data,wireguard} && cd ~/containers/bar/app
cp <repo>/deploy/compose.yml . && cp <repo>/deploy/.env.example .env && chmod 600 .env
sed -i "s|^DB_PASSWORD=.*|DB_PASSWORD=$(openssl rand -base64 32 | tr -d '/+=')|" .env
docker compose up -d
```
Check: `curl -s https://bar.f-becker.dev/api/config` (login flags are false until Zitadel is configured).

## Zitadel (auth.f-becker.dev)
1. Pick or create the org for the bar; copy its ID → `ZITADEL_ORG_ID`.
2. Users → Service Users → new `bar-backend`, access token type *Bearer*; create a PAT → `ZITADEL_SERVICE_TOKEN`.
3. Instance page (`/ui/console/instance`) → Managers → + → `bar-backend` with role `IAM_LOGIN_CLIENT`.
   It alone covers sessions, user creation and IdP intents. Org roles are not enough:
   `ORG_USER_MANAGER` lacks `session.write`, so logins would fail.
4. Org login settings: enable username/password and user registration.
5. Optional: add the Google identity provider; copy its ID → `ZITADEL_GOOGLE_IDP_ID`.
6. Passkeys (Face ID / fingerprint): login settings → allow *Passwordless*; add the app host
   (`bar.f-becker.dev`, `bar-test.f-becker.dev`) as an instance *Trusted Domain*. The backend uses the
   host of `APP_PUBLIC_URL` as WebAuthn domain; without an `https://` public URL passkeys stay off.
   Passkeys are bound to that host, so ones made on the test instance don't work on prod.
7. Set `BOOTSTRAP_ADMIN_EMAIL` to your login email, then `docker compose up -d app`.

## SMTP
Uncomment the `SMTP_*` block in `.env`, set `SMTP_ENABLED=true`, `docker compose up -d app`.
Keep the lines commented while unused: empty values fail config validation at startup.

## WireGuard
Put the client profile at `wireguard/wg0.conf` (`chmod 600`), remove any `DNS =` line
(no resolvconf in the container), then `docker compose up -d app`. Logs show `WireGuard interface is up`.

## Backup
```sh
docker exec bar-db pg_dump -U bar -Fc bar > bar-$(date +%F).dump
```
