#!/bin/sh
set -eu

# s6 requests a down state during normal container shutdown. Preserve its exit code.
if [ "$(/command/s6-svstat -o wantedup .)" = false ]; then
	exit 0
fi

service_exit_code=$1
if [ "$service_exit_code" -eq 256 ]; then
	service_exit_code=$((128 + $2))
elif [ "$service_exit_code" -eq 0 ]; then
	service_exit_code=1
fi

echo "Service ${3:-unknown} exited unexpectedly; stopping the container." >&2
echo "$service_exit_code" > /run/s6-linux-init-container-results/exitcode
exec /run/s6/basedir/bin/halt
