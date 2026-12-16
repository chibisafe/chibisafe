# Docker application user

Existing installations can upgrade without changing their Compose file, environment or volumes. The application still runs as `1000:1000` by default. Leave Compose `user` unset so s6 can initialize the container and then start migrations, the API and the frontend as the unprivileged `node` account.

To choose different IDs for a fresh installation, set either or both values in `docker/compose.env` with the supplied Compose file.

```dotenv
CHIBISAFE_PUID=1009
CHIBISAFE_PGID=1009
```

Each omitted or empty value defaults to 1000. Choose positive decimal IDs without leading zeros that are available inside the image. If you maintain your own Compose file, pass `PUID` and `PGID` directly under the service's `environment`. These settings do not apply to the separate `migrate-v6` export service.

## Changing IDs on an existing installation

Startup adjusts ownership of the database and upload directories only. Existing files and subdirectories keep their owners. Changing IDs without migrating ownership can leave SQLite or uploads inaccessible.

1. Stop the service and back up both volumes. Use the same Compose project and volume names as your running installation.
2. Update the image and Compose file to versions supporting custom IDs. Set the new IDs in `compose.env`.
3. From the `docker` directory, run the following once with the updated image. This changes ownership of **all contents** of both mounts. Only use it on directories dedicated to chibisafe. For shared bind mounts, adjust permissions for the relevant files on the host instead.

```sh
docker compose --env-file compose.env run --rm --no-deps --entrypoint sh chibisafe -ec '
  node /usr/local/lib/chibisafe/validate-env.mjs
  chown -Rh "${PUID:-1000}:${PGID:-1000}" /app/database /app/uploads
'
```

4. After the command succeeds, run `docker compose --env-file compose.env up -d chibisafe`. Verify login, an existing download and a new upload.

To return to the defaults, remove both settings and repeat the ownership migration using the supporting image before downgrading.
