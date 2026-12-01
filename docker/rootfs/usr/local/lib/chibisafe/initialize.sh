#!/command/with-contenv sh
set -eu

node /usr/local/lib/chibisafe/validate-env.mjs
mkdir -p /app/database /app/uploads
chown node:node /app/database /app/uploads

cd /app/apps/api
echo 'Applying backend database migrations...'
exec /command/s6-setuidgid node node --import=tsx src/db/migrate.ts
