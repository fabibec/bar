# Production deploy (bar.f-becker.dev)

Server path: `~/containers/bar/app` (`compose.yml`, `.env`, `wireguard/`, `data/postgres/`).

## How updates ship
Push to `main` → GitHub Actions builds the native image → pushes `ghcr.io/fabibec/bar:latest`
→ calls the Watchtower HTTP API → Watchtower restarts `bar-app` (label-enabled).
`bar-db` is not watched; bump the image manually.

## First setup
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
3. Grant `bar-backend` the instance role `IAM_LOGIN_CLIENT` (sessions, IdP intents) and the org role
   `ORG_USER_MANAGER` (create/read users).
4. Org login settings: enable username/password and user registration.
5. Optional: add Google/Apple identity providers; copy their IDs → `ZITADEL_GOOGLE_IDP_ID` / `ZITADEL_APPLE_IDP_ID`.
6. Set `BOOTSTRAP_ADMIN_EMAIL` to your login email, then `docker compose up -d app`.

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
