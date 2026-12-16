#!/bin/sh
# Run against a built application image. Each case uses a disposable container.
set -eu
image=${1:-chibisafe:local}

run_case() {
	docker run --rm --security-opt no-new-privileges \
		-e PUBLIC_ORIGIN=https://test.example.org -e JWT_SECRET=01234567890123456789012345678901 \
		-e "EXPECTED=$1" -e "PUID=$2" -e "PGID=$3" --entrypoint sh "$image" -ec '
		init=/usr/local/lib/chibisafe/initialize.sh
		chown 1234:1234 /app/database /app/uploads
		touch /app/uploads/existing
		if [ "$EXPECTED" = invalid ]; then
			if sh "$init" > /tmp/log 2>&1; then exit 1; fi
			grep -E "^(PUID|PGID) " /tmp/log
			test "$(id -u node):$(id -g node)" = 1000:1000
			test "$(stat -c %u:%g /app/database)" = 1234:1234
			test "$(stat -c %u:%g /app/uploads)" = 1234:1234
			exit 0
		fi
		for pass in 1 2; do
			sh "$init"
			test "$(id -u node):$(id -g node)" = "$EXPECTED"
			for path in /app/database /app/database/local.db /app/uploads; do
				test "$(stat -c %u:%g "$path")" = "$EXPECTED"
			done
			test "$(stat -c %u:%g /app/uploads/existing)" = 0:0
		done
	'
}

run_case 1000:1000 '' ''
run_case 1000:1000 1000 1000
run_case 1009:1011 1009 1011
run_case 1009:1000 1009 ''
run_case 1000:1011 '' 1011
run_case invalid 0 1011
run_case invalid 1009 0
run_case invalid 1 1011
run_case invalid 1009 1
run_case invalid -1 1011
run_case invalid 1009 010
run_case invalid 4294967295 1011
run_case invalid 1009 abc
