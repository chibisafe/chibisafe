#!/command/with-contenv sh
set -eu

node /usr/local/lib/chibisafe/validate-env.mjs

# Keep the default startup path intact. The service scripts switch to node by name.
if [ -n "${PGID:-}" ] && [ "$PGID" != "$(id -g node)" ]; then
	groupmod -g "$PGID" node
fi
if [ -n "${PUID:-}" ] && [ "$PUID" != "$(id -u node)" ]; then
	usermod -u "$PUID" node
fi

mkdir -p /app/database /app/uploads
chown node:node /app/database /app/uploads

cd /app/apps/api
echo 'Applying backend database migrations...'
exec /command/s6-setuidgid node node --import=tsx src/db/migrate.ts
