#!/usr/bin/env bash
# Staging migration replay for the staging promotion gate.
#
# Simulates the database side of a staging deployment on a throwaway local
# PostgreSQL server, so a broken migration fails the promotion PR instead of
# the staging deploy:
#   1. Build the database as staging has it: migrations, seed, provisioning
#      and company-bootstrap repair from the BASE commit (current staging).
#   2. Upgrade it with the HEAD commit (the promotion candidate): migrate
#      deploy, then the same provision + repair steps the deploy runs.
#   3. Fail when the HEAD Prisma schema differs from what its migrations
#      produce (a schema change committed without a migration).
#
# Only the core and books domains are replayed, matching db:migrate:staging.
# This never touches a shared, staging or production database: the env file
# it writes points at the local server, and the project's database guard
# (APP_ENV=local) only allows localhost.
#
# Usage: staging-migration-replay.sh <base-dir> <head-dir> <postgres-server-url>
# Example: staging-migration-replay.sh ./base ./head postgresql://ci:ci@127.0.0.1:5432
set -euo pipefail

base_dir=$(cd "$1" && pwd)
head_dir=$(cd "$2" && pwd)
server_url="$3"
domains=(core books)

case "$server_url" in
  postgresql://*@127.0.0.1:*|postgresql://*@localhost:*|postgres://*@127.0.0.1:*|postgres://*@localhost:*) ;;
  *) echo "Refusing to replay migrations against a non-local server." >&2; exit 2 ;;
esac

work_dir=$(mktemp -d)
trap 'rm -rf "$work_dir"' EXIT
env_file="$work_dir/replay.env"
{
  echo "APP_ENV=local"
  echo "NODE_ENV=development"
  echo "POSTGRES_URL=$server_url"
  echo "DATABASE_URL=$server_url/gr8neo_core"
  echo "DIRECT_URL=$server_url/gr8neo_core"
} > "$env_file"

export APP_ENV=local
export POSTGRES_URL="$server_url"
export DATABASE_URL="$server_url/gr8neo_core"
export DIRECT_URL="$server_url/gr8neo_core"

section() { printf '\n::group::%s\n' "$1"; }
end_section() { printf '::endgroup::\n'; }

run_in() {
  local directory="$1"; shift
  (cd "$directory" && "$@")
}

migrate_all() {
  local directory="$1" label="$2"
  for domain in "${domains[@]}"; do
    section "$label: migrate deploy ($domain)"
    run_in "$directory" node node_modules/ts-node/dist/bin.js scripts/shared/run-domain-prisma.ts "$domain" migrate-deploy
    end_section
  done
}

run_guarded() {
  local directory="$1" label="$2" script="$3"
  if [[ ! -f "$directory/$script" ]]; then
    echo "$label: $script does not exist at this commit; skipped."
    return 0
  fi
  section "$label: $script"
  run_in "$directory" node scripts/shared/run-with-env.cjs "$env_file" ts-node "$script"
  end_section
}

echo "Replaying staging migrations: base=$(git -C "$base_dir" rev-parse --short HEAD) head=$(git -C "$head_dir" rev-parse --short HEAD)"

# 1. Current staging state.
migrate_all "$base_dir" "base"
run_guarded "$base_dir" "base" prisma/seed.ts
run_guarded "$base_dir" "base" prisma/scripts/seed-local-fixtures.ts
run_guarded "$base_dir" "base" prisma/scripts/provision-platform.ts
run_guarded "$base_dir" "base" prisma/scripts/repair-company-bootstrap.ts

# 2. Upgrade to the promotion candidate, in deploy order.
migrate_all "$head_dir" "head"
run_guarded "$head_dir" "head" prisma/scripts/provision-platform.ts
run_guarded "$head_dir" "head" prisma/scripts/repair-company-bootstrap.ts

# 3. Schema drift: the HEAD Prisma models must match the migrated database.
drift_found=0
for domain in "${domains[@]}"; do
  section "head: schema drift check ($domain)"
  set +e
  run_in "$head_dir" node node_modules/prisma/build/index.js migrate diff \
    --from-url "$server_url/gr8neo_$domain" \
    --to-schema-datamodel "prisma/$domain" \
    --exit-code
  status=$?
  set -e
  end_section
  if [[ "$status" -eq 2 ]]; then
    echo "::error::The $domain Prisma schema differs from its migrations. Create a migration for the schema change."
    drift_found=1
  elif [[ "$status" -ne 0 ]]; then
    echo "::error::Schema drift check for $domain could not run (exit $status)."
    exit "$status"
  fi
done

if [[ "$drift_found" -ne 0 ]]; then
  exit 1
fi

echo "Staging migration replay passed: base migrations, seed and provisioning, then head migrations, provisioning and drift check."
