# MotoRide — Deployment (one VPS)

Everything runs on one server with Docker Compose: Caddy (automatic HTTPS) in front of the app,
Postgres/PostGIS, object storage for profile photos, Valhalla routing for the home region, the
map tile server, and a nightly database backup. Only ports 80 and 443 are open.

```
phone ──HTTPS──▶ Caddy ─┬─▶ app (Next.js) ─┬─▶ Postgres/PostGIS
                        │                  ├─▶ Valhalla (Spain + Portugal)
                        │                  ├─▶ worldwide routing (community server / Stadia) for other areas
                        │                  └─▶ Photon (place search)
                        ├─▶ /tiles  → map tile server (iberia.pmtiles)
                        └─▶ /media  → object storage (read only)
```

## 1. Rent the server

| | Recommendation |
|---|---|
| Size | 4 vCPU, 8 GB RAM, ≥ 80 GB disk (e.g. Hetzner CX32 / CPX31, ~€10–20/month) |
| CPU type | **x86 (Intel/AMD)**, not ARM: the PostGIS image is x86 only |
| OS | Ubuntu 24.04 LTS |
| Location | Close to the riders (e.g. a German or Finnish data centre for Spain is fine) |
| Access | Add your SSH key when creating it |

You also need a **domain** (or a subdomain of one you own), e.g. `ride.example.com`.

## 2. Point the domain at the server

At your domain registrar, add an `A` record for the (sub)domain → the server's IPv4 address
(and an `AAAA` record → its IPv6 address, if it has one). Wait until `ping ride.example.com` shows
the server's address. HTTPS certificates are issued automatically on first start.

## 3. Prepare the server (once)

```bash
scp scripts/deploy/server-setup.sh root@SERVER:
```

```bash
ssh root@SERVER bash server-setup.sh
```

## 4. Settings

```bash
scripts/deploy/push.sh root@SERVER --data
```

The first push uploads the code and the map + routing data (~8 GB from `.data`; build them first
with `scripts/data/build-region.sh iberia` if you haven't). It stops because the settings file
doesn't exist yet. Create it on the server:

```bash
ssh root@SERVER
cd /opt/motoride
cp .env.production.example .env.production
nano .env.production
```

Fill in at least `DOMAIN`, `ACME_EMAIL`, `POSTGRES_PASSWORD` (`openssl rand -hex 24`) and the
`SMTP_*` lines (needed for password-reset emails; any SMTP provider works).

## 5. Start

From your Mac:

```bash
scripts/deploy/push.sh root@SERVER
```

The first start builds the app image (a few minutes), applies database migrations and requests
the HTTPS certificate. Then open `https://your-domain`.

## 6. Create the riders' accounts

Sign-up is closed (`REGISTRATION=closed`). Create each account on the server; it prints a
one-time password to give the rider, who changes it in Settings → Account:

```bash
ssh root@SERVER
cd /opt/motoride
docker compose -f docker-compose.prod.yml exec app node tools/create-user.mjs --username marta --email marta@example.com --name "Marta"
```

Forgot password and no email set up yet:

```bash
docker compose -f docker-compose.prod.yml exec app node tools/create-user.mjs --username marta --reset-password
```

## 7. On the phone

Open the address in Chrome (Android) or Safari (iPhone), sign in, then **Add to Home screen**.
Before a ride: open the route → **Save offline**. While riding, keep the screen on (phone in a
mount, ideally charging): browsers don't track GPS with the screen off.

## Everyday operations

All commands on the server in `/opt/motoride`, with `dc` short for
`docker compose -f docker-compose.prod.yml --env-file .env.production`.

| Task | Command |
|---|---|
| Deploy a new version | `scripts/deploy/push.sh root@SERVER` (from the Mac) |
| Status | `dc ps` |
| App logs | `dc logs -f --tail=200 app` |
| Restart everything | `dc restart` |
| Backups | `ls .data/backups` (nightly, 14 days kept). Copy them off the server regularly, e.g. `rsync -a root@SERVER:/opt/motoride/.data/backups/ ~/motoride-backups/` |
| Restore a backup | `gunzip -c .data/backups/motoride-YYYYMMDD-HHMM.sql.gz \| dc exec -T db psql -U motoride -d motoride` (into an empty database) |
| Update map/routing data | `scripts/data/build-region.sh iberia` (on the Mac), then `push.sh … --data` and `dc restart tiles valhalla` |
| Open sign-up to everyone | `REGISTRATION=open` in `.env.production`, then `dc up -d --build app` |

## Deploying with Coolify (alternative to steps 3–5)

Use this if Coolify is installed on the server. Coolify handles HTTPS and the domain, so the
Caddy-based `docker-compose.prod.yml` is not used; `docker-compose.coolify.yml` is. Coolify itself
uses about 1–2 GB of RAM, so take a server with 12 GB (e.g. Contabo Cloud VPS 6 with NVMe).

**1. Put the code on GitHub.** Create a **private** repository and push this project to it
(`.env*` files and `.data` are git-ignored, so no secrets or map data are uploaded):

```bash
git add -A
```

```bash
git commit -m "MotoRide"
```

```bash
git remote add origin git@github.com:YOUR-USER/motoride.git
```

```bash
git push -u origin main
```

**2. Build the map + routing data on the server (once).** It is too big for git, so it lives in
`/opt/motoride-data`. Copy the data scripts up and run them there (about 1–2 hours; it downloads
~1.5 GB from Geofabrik and uses ~20 GB of temporary space):

```bash
ssh root@SERVER mkdir -p /opt/motoride-tools/scripts
```

```bash
scp -r scripts/data root@SERVER:/opt/motoride-tools/scripts/
```

```bash
ssh root@SERVER "cd /opt/motoride-tools && DATA_DIR=/opt/motoride-data nohup bash scripts/data/build-region.sh iberia > build.log 2>&1 &"
```

Follow it with `ssh root@SERVER tail -f /opt/motoride-tools/build.log`. It ends with
`✔ /opt/motoride-data/valhalla (iberia)`. (To save time you can upload the map file built on the
Mac instead: `scp .data/tiles/iberia.pmtiles root@SERVER:/opt/motoride-data/tiles/` and then build
only routing with `… build-region.sh iberia routing`.)

**3. Create the resource in Coolify.** New Resource → your GitHub repository (connect the GitHub
App, or use a deploy key for a private repo) → Build Pack **Docker Compose** → Docker Compose
location **`/docker-compose.coolify.yml`**.

**4. Domain.** On the **app** service, set Domains to `https://ride.example.com:3000` (`:3000` is
the container's port, not a public one). Leave the other services without a domain. Point the
domain's DNS `A` record at the server first.

**5. Environment variables** (Coolify lists the ones the compose file uses):

| Variable | Value |
|---|---|
| `DOMAIN` | `ride.example.com` (same as above, without `https://`) |
| `POSTGRES_PASSWORD` | a long random string (`openssl rand -hex 24`) |
| `SMTP_HOST`, `SMTP_USER`, `SMTP_PASSWORD`, `MAIL_FROM` | for password-reset emails |
| optional | `REGISTRATION` (`closed`), `MAP_TILESET`, `MAP_COVERAGE`, `MAP_COVERAGE_NAME`, `VALHALLA_FALLBACK_URL`, `VALHALLA_FALLBACK_API_KEY`, `PHOTON_URL`, `DATA_DIR` (`/opt/motoride-data`) |

`REGISTRATION` and the `MAP_*` values are compiled into the app: after changing them, **Redeploy**
(a restart is not enough).

**6. Deploy.** The first deploy builds the image (several minutes), runs the database migrations
and gets the certificate. Then create accounts from the app container's **Terminal** in Coolify:

```bash
node tools/create-user.mjs --username marta --email marta@example.com --name "Marta"
```

**Updates:** push to GitHub, then Redeploy in Coolify (or turn on auto-deploy on push).
**Backups:** nightly dumps land in `/opt/motoride-data/backups`; copy them off the server
(`rsync -a root@SERVER:/opt/motoride-data/backups/ ~/motoride-backups/`).
**Map/routing update:** rerun step 2, then restart the `tiles` and `valhalla` services in Coolify.

## Changing region

`scripts/data/build-region.sh` knows `iberia` and `alps`; add a case with a Geofabrik extract and an
area file for others. Then set `MAP_TILESET`, `MAP_COVERAGE` and `MAP_COVERAGE_NAME` in
`.env.production` to match and rebuild the app (`dc up -d --build app`). Routes outside the area
use `VALHALLA_FALLBACK_URL` automatically.

## Before opening it to paying users

- **Routing outside the home region:** switch `VALHALLA_FALLBACK_URL` from the community server to
  Stadia Maps (`https://api.stadiamaps.com` + `VALHALLA_FALLBACK_API_KEY`), or run a worldwide
  Valhalla on a larger server.
- **Place search:** the public Photon server is for light use; self-host Photon or use a paid geocoder.
- **Map:** for worldwide maps, use the Protomaps world file (~120 GB) on object storage (e.g.
  Cloudflare R2) and point the tile URL at it.
- **Off-site backups**, uptime monitoring, error reporting, a privacy policy (location history is
  personal data under GDPR), terms of service, billing.
