#!/usr/bin/env bash
#
# Run database migrations for the dev database in docker, in the same image
# and with the same settings as ./start-docker-dev.sh.
#
# Prerequisite: postgres running on localhost (../bin/docker-db.sh).
# The web container may be running or not.
#
# Usage:
#   ./migrate-docker-dev.sh              # rake db:migrate
#   ./migrate-docker-dev.sh status       # rake db:migrate:status
#   ./migrate-docker-dev.sh rollback     # rake db:rollback (undo the last one)
#   ./migrate-docker-dev.sh redo         # rollback then migrate again
#
# rake rewrites db/schema.rb from the database afterwards; the diff is shown
# at the end, and no diff means schema.rb already matched.
set -euo pipefail
cd "$(dirname "$0")"

source local-settings.sh
export HOST_UID="$(id -u)" HOST_GID="$(id -g)"

if docker compose version >/dev/null 2>&1; then
  COMPOSE="docker compose"
else
  COMPOSE="docker-compose"
fi

case "${1:-migrate}" in
  migrate)  TASK="db:migrate" ;;
  status)   TASK="db:migrate:status" ;;
  rollback) TASK="db:rollback" ;;
  redo)     TASK="db:migrate:redo" ;;
  *) echo "usage: $0 [migrate|status|rollback|redo]" >&2; exit 2 ;;
esac

# --no-deps: redis is not needed for a migration
$COMPOSE -f docker-compose-dev.yml run --rm --no-deps foodsoft bundle exec rake "$TASK"

echo
echo "--- db/schema.rb compared with git:"
git --no-pager diff --stat -- db/schema.rb
git diff --quiet -- db/schema.rb && echo "no change"
