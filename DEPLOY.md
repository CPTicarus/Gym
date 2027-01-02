# Deploying the gym app

The whole app ships as **one Docker image**, which runs as one container
with one data volume:

| Inside the container | What it does |
| --- | --- |
| **Nginx** (ports 80 / 443) | Serves the React app and public uploads; passes `/api/` and `/admin/` to Django |
| **Django** under gunicorn | The backend, **compiled to native code**: no `.py` source of the app is in the image |
| **PostgreSQL 17** | The database. Only reachable from inside the container (Unix socket, no password) |
| **Backups** | A database dump every 24 hours, into the volume |
| **Chat media cleanup** | Deletes expired chat attachments at startup and every 15 minutes, using the gym's retention setting |

Everything that has to survive an upgrade lives in the volume, mounted at
`/data`: the database, uploads, the generated secret key and backups. The
image itself holds nothing you'd lose by replacing it.

Build the image on your machine and copy the release folder to the server.
Nginx serves the production JavaScript, CSS and fonts locally. The app's
Python modules run as stripped native extensions.

---

## 1. Build (on your Windows machine)

With Docker Desktop running, from the project folder:

```powershell
.\docker\build.ps1 1.1.0
```

That builds the image, runs the full test suite against the compiled
backend on Postgres (a failing test stops the build), and puts everything a
server needs in `release\gym-1.1.0\`:

```
gym-1.1.0.tar.gz     the image (gym:1.1.0 and gym:latest)
SHA256SUMS           SHA-256 digest of the image archive
compose.yaml         how to run it
gym.env.example      its settings
DEPLOY.md            this file
```

The first build downloads base images and packages and takes several
minutes. Later builds reuse most of that. `-SkipTests` skips the test run
while you're iterating, but don't ship a build made that way.

The image includes the database migration history. Include new migrations
with model changes so future images can upgrade an existing data volume.

## 2. First install on the server

The server needs Docker Engine with the compose plugin. It needs no
access to Docker Hub, PyPI or npm.

```bash
# from your machine
scp -r release/gym-1.1.0 root@SERVER:/opt/gym

# on the server
cd /opt/gym
sha256sum -c SHA256SUMS
docker load -i gym-1.1.0.tar.gz
cp gym.env.example gym.env
nano gym.env          # ALLOWED_HOSTS and the three ADMIN_ lines
docker compose up -d
docker compose logs -f   # first start takes a few seconds: wait for "Starting services"
```

Open `http://SERVER/` and log in with the admin account from `gym.env`.
Then delete `ADMIN_PASSWORD` from `gym.env`, since it isn't needed again. Change
the password in the app's Settings if it was ever written down anywhere.

No `ADMIN_` lines? Make the admin by hand instead:

```bash
docker exec -it gym manage ensure_admin --username owner --national-id 0012345678
```

## 3. HTTPS

Logins and member data should not cross the internet unencrypted. Three
ways, depending on where the certificate comes from:

**Let's Encrypt (free), with certbot on the server.** Needs a domain whose
DNS points at the server.

1. In `gym.env`, set `ALLOWED_HOSTS=gym.example.com`.
2. In `compose.yaml`, uncomment the `/var/www/acme` and `/etc/letsencrypt`
   volume lines, then `sudo mkdir -p /var/www/acme && docker compose up -d`.
3. Get the certificate. The container answers certbot's challenge from
   `/var/www/acme`:
   ```bash
   sudo certbot certonly --webroot -w /var/www/acme -d gym.example.com \
       --deploy-hook "docker exec gym nginx -s reload"
   ```
4. In `gym.env`:
   ```
   TLS_CERT=/etc/letsencrypt/live/gym.example.com/fullchain.pem
   TLS_KEY=/etc/letsencrypt/live/gym.example.com/privkey.pem
   ```
   then `docker compose up -d`. The log says `Serving https`, and port 80
   now redirects to 443.

certbot renews by itself, and the `--deploy-hook` makes Nginx pick up each
new certificate.

**A certificate from anywhere else** (bought, or a CDN's origin
certificate): put `fullchain.pem` and `privkey.pem` in `/opt/gym/certs`,
uncomment the `./certs:/certs:ro` line in `compose.yaml`, then
`docker compose up -d`.

**HTTPS handled by a CDN or proxy in front of the server:** leave the
container on plain http and tell it so in `gym.env`:

```
HTTPS=true
TRUSTED_PROXIES=<the proxy's address ranges, comma-separated>
```

Without `TRUSTED_PROXIES`, every visitor would appear to come from the
proxy's address: one shared login and sign-up allowance for everyone.

## 4. Updating

```powershell
.\docker\build.ps1 1.1.0          # on your machine; copy release\gym-1.1.0 over
```

```bash
docker exec gym backup            # on the server: a backup first, always
docker load -i gym-1.1.0.tar.gz   # gym:latest now means 1.1.0
docker compose up -d              # recreates the container; migrations run on start
```

To go back, run `GYM_VERSION=1.0.0 docker compose up -d`. That's only safe
if 1.1.0 didn't change the database; otherwise restore the backup you took
first.

### One-time signup and membership cutover

For an existing gym upgrading from the environment-based signup policy, record
the old signup mode from `gym.env` before upgrading. In the command below,
use Python `True` if the old mode was explicitly set to `self`. Use `False`
for `staff` or if the old setting was omitted. Fresh installs skip this step
and allow signup by default.

Check membership start and end dates before the upgrade. Members with missing,
future or expired coverage lose access to their assigned plan content until
their membership is active. Record dates and payments from the gym's records.
Existing membership dates, trainer links and plan assignments carry forward.

Use the following sequence instead of the normal update commands for this
cutover. The one-off container migrates the existing volume without publishing
web ports. Stop the regular container first so the two cannot use the volume
at the same time.

```bash
docker exec gym backup
docker load -i gym-1.1.0.tar.gz
docker compose stop gym
docker compose run --rm -d --no-deps --name gym-policy-cutover gym
docker logs -f gym-policy-cutover
# After "Starting services", press Ctrl+C to exit the log viewer.
docker exec gym-policy-cutover healthcheck
docker exec gym-policy-cutover manage shell -c 'from apps.branding.models import GymBranding; policy, _ = GymBranding.objects.update_or_create(pk=1, defaults={"self_signup_enabled": False}); print(policy.self_signup_enabled)'
```

Confirm the command prints the intended setting, then bring the gym back online.

```bash
docker stop gym-policy-cutover
docker compose up -d
```

## 5. Backups

| | |
| --- | --- |
| Automatic | A database dump every 24 h in `/data/backups/gym-db-*.dump`, keeping the newest 14 (`BACKUP_INTERVAL_HOURS`, `BACKUP_KEEP`) |
| By hand | `docker exec gym backup`: database **and** all uploads, as `gym-full-*.tar.gz` |
| Restore | `docker exec gym restore /data/backups/<file>` (stops the app while it runs) |

Gym admins can download the latest completed database dump and full archive
from **System Settings → Backups**. Full archives appear after the first full
backup is created. Downloads use the existing archives in the data volume.

Full backups can contain chat attachments that have since expired on the live server.
After a database-only restore, files with no matching attachment record can remain in
private storage. A full restore replaces the uploads together with the database.

A backup on the same disk goes down with that disk. Copy them off the
server regularly:

```bash
docker cp gym:/data/backups/gym-full-20261015-030000.tar.gz .
```

To restore a backup made elsewhere, copy it in first
(`docker cp <file> gym:/data/backups/`). Moving to a new server is just
that: install there as in step 2, then restore a full backup.

## 6. Day to day

**System Settings → Server resources** shows available RAM and free space in
the data volume. It flags RAM usage at 85% or higher and shows a flashing light
in the admin's menu when free space drops below 5 GiB.

```bash
docker compose logs -f                  # Nginx, Django, Postgres, all in one log
docker exec gym supervisorctl status    # the processes
docker exec -it gym manage shell        # Django shell, as the app's own user
docker exec -it -u gym gym psql -h /run/postgresql gym    # the database
docker exec gym cat /usr/share/gym/test-report.txt         # tests this build passed
```

If you run Django outside the container, install the `file` utility for chat media
type detection and schedule `python manage.py purge_chat_media` every 15 minutes
alongside your Django service. On Windows, Django can also use the `file.exe`
bundled with Git for Windows.

### Membership policy and manual payments

Admins manage the four switches in **System Settings → Signup and member access**.
Fresh installs enable public signup, unpaid feature access, plans included in
membership, and trainer choice at signup. Changes take effect on subsequent
requests. Admins and trainers can create members in either signup mode.

With unpaid feature access off, members without active membership can sign
in, manage their account, and use My Body. Other member sections show how
to activate or renew membership at the front desk.

Admin and accounting staff record monthly membership payments by extending
the member's membership. When plans are billed separately, an admin or the
member's trainer sets a quote on the assignment. After receiving the fee,
admin or accounting staff record that payment on the assignment in the
member's record. This unlocks that assignment while membership is active.
Payment records carry forward when membership expires or the pricing policy
changes. Existing unquoted assignments can be priced in place.

## Settings

All in `gym.env`, all optional except as noted in step 2.

| Variable | Default | Meaning |
| --- | --- | --- |
| `ALLOWED_HOSTS` | `*` | Domain(s)/IP the app answers on, comma-separated |
| `ADMIN_USERNAME`, `ADMIN_NATIONAL_ID`, `ADMIN_PASSWORD` | | The first admin, made on start if the username doesn't exist |
| `TLS_CERT`, `TLS_KEY` | `/certs/fullchain.pem`, `/certs/privkey.pem` | Certificate files. When present, https turns on |
| `HTTPS` | on with a certificate | Say `true` when https ends at a proxy in front |
| `TRUSTED_PROXIES` | | Address ranges of that proxy |
| `SECRET_KEY` | generated | Kept in `/data/secret_key` when not set |
| `WEB_CONCURRENCY` | `3` | gunicorn workers, about 70 MB each |
| `BACKUP_INTERVAL_HOURS`, `BACKUP_KEEP` | `24`, `14` | Automatic database dumps; `0` hours turns them off |
| `MEDIA_MAX_*_MB`, `MEMBER_PASSWORD_MIN_LENGTH`, `*_THROTTLE_RATE` | as in `.env.example` | Same meaning as in development |

Nginx's upload limit follows the largest `MEDIA_MAX_*_MB` by itself.

## Code in the release

The Django application and its migrations ship as stripped native Linux
extensions. Empty Python package markers, deployment scripts, server
configuration and third-party runtime libraries remain readable. Browsers
receive minified JavaScript without source maps.

Native compilation makes casual inspection and editing harder. Someone who
controls the host can still inspect binaries, modify the image or replace
it. To verify a transferred archive, compare its SHA-256 with a digest
received from the builder through a trusted channel.

## For development

Nothing changes: `runserver` with SQLite and `npm run dev` work as before.
The container's settings are in `gym_backend/settings/container.py`; the
files the image is built from are in `docker/` and the `Dockerfile`.
