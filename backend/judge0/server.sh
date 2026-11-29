#!/bin/bash
set -euo pipefail
cd /api
# The image pre-creates this one writable config file for the unprivileged user.
umask 077
tr -d '\r' < /judge0.conf > /api/judge0.conf
# Enforce these after operator config: wait=true executes IsolateJob in the API.
printf '\nENABLE_WAIT_RESULT=false\nENABLE_COMPILER_OPTIONS=false\nENABLE_COMMAND_LINE_ARGUMENTS=false\n' >> /api/judge0.conf
source ./scripts/load-config
rm -f tmp/pids/server.pid
rails db:create db:migrate db:seed
exec rails s -b 0.0.0.0
