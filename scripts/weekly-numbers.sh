#!/usr/bin/env bash
#
# Weekly numbers: counts for the Friday report, read from the production
# database. Prints plain text to paste. Only counts: no name, address or id.
#
# It reads and never writes. Each database gets one SELECT, inside a read-only
# transaction, on a connection that is read-only by default.
#
# Run it on the server, in the folder of the app's checkout (the one with
# docker-compose.yml). It needs psql and reads the database's settings from
# .env and api/.env, as the API does:
#
#   scripts/weekly-numbers.sh
#   scripts/weekly-numbers.sh --billing /path/to/the/website/checkout
#
# Top-ups and subscriptions are in the website's own database, so they are
# printed only with --billing. See docs/weekly-numbers.md for what each number
# counts and which accounts are left out.

set -euo pipefail

usage() {
  cat <<'TEXT'
Usage: scripts/weekly-numbers.sh [options]

  --billing PATH   Also print top-ups and subscriptions from the website's
                   billing database. PATH is the website's checkout, or the
                   env file its API reads (api/.env there).
  --exclude FILE   Addresses to leave out, one a line: a wallet address or an
                   email. Default: scripts/weekly-numbers.exclude, if it exists.
  --env FILE       Read the app database's settings from FILE instead of
                   .env and api/.env.
  --as-of TIME     Count the 7 days up to TIME instead of up to now, such as
                   '2026-12-11 12:00+00'. Premium and contributor lists are
                   always as they are now.
  -h, --help       Show this.
TEXT
}

fail() {
  printf 'weekly-numbers: %s\n' "$1" >&2
  exit 1
}

ROOT=$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)
ENV_FILES=("$ROOT/.env" "$ROOT/api/.env")
EXCLUDE_FILE="$ROOT/scripts/weekly-numbers.exclude"
EXCLUDE_GIVEN=0
BILLING=""
AS_OF="now"

while (($# > 0)); do
  case "$1" in
    --billing | --exclude | --env | --as-of)
      (($# >= 2)) || fail "$1 needs a value. Try --help."
      case "$1" in
        --billing) BILLING="$2" ;;
        --exclude) EXCLUDE_FILE="$2" EXCLUDE_GIVEN=1 ;;
        --env) ENV_FILES=("$2") ;;
        --as-of) AS_OF="$2" ;;
      esac
      shift 2
      ;;
    -h | --help)
      usage
      exit 0
      ;;
    *) fail "Unknown option: $1. Try --help." ;;
  esac
done

command -v psql >/dev/null 2>&1 ||
  fail "psql is not installed here. Install the PostgreSQL client and run this again."

# setting KEY FILE... prints KEY's value from the first file that sets it,
# without the quotes or the comment an env file may put around it.
setting() {
  local key="$1" file line value
  shift
  for file in "$@"; do
    [[ -f "$file" ]] || continue
    line=$(grep -E "^[[:space:]]*(export[[:space:]]+)?${key}=" "$file" | tail -n 1) || continue
    value="${line#*=}"
    value="${value%$'\r'}"
    case "$value" in
      \"*\") value="${value#\"}" value="${value%\"}" ;;
      \'*\') value="${value#\'}" value="${value%\'}" ;;
      *) value="${value%%[[:space:]]#*}" ;;
    esac
    [[ -n "$value" ]] || continue
    printf '%s' "$value"
    return 0
  done
}

# read_only_sql LABEL FILE... [-- PSQL_ARGS...] runs the SQL on stdin against
# the database those env files name, and prints what it selects.
read_only_sql() {
  local label="$1" files=() host port user name
  shift
  while (($# > 0)) && [[ "$1" != -- ]]; do
    files+=("$1")
    shift
  done
  (($# > 0)) && shift

  host=$(setting APP_DB_HOST "${files[@]}")
  port=$(setting APP_DB_PORT "${files[@]}")
  user=$(setting APP_DB_USERNAME "${files[@]}")
  name=$(setting APP_DB_NAME "${files[@]}")
  [[ -n "$user" && -n "$name" ]] ||
    fail "No settings for the $label database (APP_DB_USERNAME, APP_DB_NAME) in: ${files[*]}"
  # Inside the containers the host machine has this name; out here it is local.
  if [[ -z "$host" || "$host" == host.docker.internal ]]; then host=127.0.0.1; fi

  PGPASSWORD=$(setting APP_DB_PASSWORD "${files[@]}") \
    PGOPTIONS='-c default_transaction_read_only=on -c statement_timeout=300000' \
    PGCONNECT_TIMEOUT=10 PGAPPNAME=weekly-numbers \
    psql --no-psqlrc --quiet --no-align --tuples-only --no-password \
    --set ON_ERROR_STOP=1 --host "$host" --port "${port:-5432}" \
    --username "$user" --dbname "$name" "$@" --file - ||
    fail "The $label database did not answer the query. Its message is above."
}

# Everything the dashboard's own database can say. Lines that start with
# "#excluded " carry the ids of the accounts left out, for the billing query;
# they are never printed.
product_sql() {
  cat <<'SQL'
BEGIN TRANSACTION READ ONLY, ISOLATION LEVEL REPEATABLE READ;

WITH span AS (
  SELECT m.as_of,
         m.as_of - interval '7 days' AS week_from,
         m.as_of - interval '14 days' AS before_from
  FROM (SELECT :'as_of'::timestamptz AS as_of) m
),
-- The exclusion file's addresses, in the form addresses are compared on
-- (AccountAddress.toCanonical).
listed AS (
  SELECT DISTINCT lower(btrim(entry)) AS address
  FROM unnest(string_to_array(:'exclude', E'\n')) AS entry
  WHERE btrim(entry) <> ''
),
flagged AS (
  SELECT u.id,
         lower(btrim(u.address)) AS address,
         CASE
           WHEN 'ROLE_ADMIN' = ANY (u.roles) THEN 'admin'
           WHEN lower(btrim(u.address)) IN (SELECT address FROM listed)
             OR lower(btrim(u.email)) IN (SELECT address FROM listed)
             THEN 'listed'
           -- The wallets of DEMO_KEYS in api/src/scripts/seed-demo-data.ts.
           WHEN lower(btrim(u.address)) IN (
             '0x19e7e376e7c213b7e7e7e46cc70a5dd086daff2a',
             '0x1563915e194d8cfba1943570603f7606a3115508',
             '0x5cbdd86a2fa8dc4bddd8a8f69dba48572eec07fb'
           ) THEN 'demo'
           -- The team's own mailboxes, and domains reserved for tests.
           WHEN concat_ws(' ', lower(btrim(u.address)), lower(btrim(u.email)))
             ~ '@([^@ ]+\.)?(address\.work|example\.(com|org|net)|test|example|invalid|localhost)( |$)'
             THEN 'test'
         END AS reason
  FROM "user" u
),
excluded AS (
  SELECT id, address, reason FROM flagged WHERE reason IS NOT NULL
),
-- Addresses that never count as a contributor on someone's list.
left_out_address AS (
  SELECT address FROM excluded
  UNION
  SELECT address FROM listed
),
account AS (
  SELECT u.id,
         u."createdAt" AS created_at,
         u.premium IS TRUE AS premium,
         lower(btrim(u.address)) AS address
  FROM "user" u
  WHERE u."deletedAt" IS NULL
    AND u.id NOT IN (SELECT id FROM excluded)
),
signed_in AS (
  SELECT DISTINCT address FROM account
),
-- Projects whose owner counts. A deleted project stays here, since the time
-- recorded on it was still recorded; only the contributor counts skip it.
counted_project AS (
  SELECT p.id,
         p."userId" AS owner_id,
         lower(btrim(o.address)) AS owner_address,
         p."deletedAt" IS NOT NULL AS deleted,
         p."workerAddresses" AS worker_addresses
  FROM project p
  JOIN "user" o ON o.id = p."userId"
  WHERE p."userId" NOT IN (SELECT id FROM excluded)
),
-- Time entries. Rows the Free plan has hidden at 14 days are soft-deleted and
-- still counted: hiding an entry does not undo the fact that it was recorded.
entry AS (
  SELECT t."userId" AS person,
         p.owner_id,
         t."fromAt" >= s.week_from AS in_week,
         t."fromAt" >= s.before_from AND t."fromAt" < s.week_from AS in_before,
         date_trunc('week', t."fromAt" AT TIME ZONE 'UTC') AS calendar_week
  FROM "time" t
  JOIN counted_project p ON p.id = t."projectId"
  CROSS JOIN span s
  WHERE t."fromAt" < s.as_of
    AND t."userId" NOT IN (SELECT id FROM excluded)
),
person AS (
  SELECT person,
         bool_or(in_week) AS in_week,
         bool_or(in_before) AS in_before,
         count(DISTINCT calendar_week) AS weeks
  FROM entry
  GROUP BY person
),
team AS (
  SELECT owner_id,
         bool_or(in_week) AS in_week,
         bool_or(in_before) AS in_before,
         count(DISTINCT calendar_week) AS weeks
  FROM entry
  GROUP BY owner_id
),
-- One row for each contributor a live project lists, as WorkerSeats reads
-- the lists: by canonical address, closed projects included. An owner on
-- their own list is the owner there (roleOf), so not a contributor.
contributor AS (
  SELECT DISTINCT p.id AS project_id,
         p.owner_id,
         lower(btrim(w.address)) AS address
  FROM counted_project p
  CROSS JOIN LATERAL unnest(p.worker_addresses) AS w (address)
  WHERE NOT p.deleted
    AND btrim(w.address) <> ''
    AND lower(btrim(w.address)) <> p.owner_address
    AND lower(btrim(w.address)) NOT IN (SELECT address FROM left_out_address)
),
project_size AS (
  SELECT c.project_id,
         count(*) AS listed,
         count(a.address) AS signed_in
  FROM contributor c
  LEFT JOIN signed_in a ON a.address = c.address
  GROUP BY c.project_id
),
owner_size AS (
  SELECT c.owner_id,
         count(DISTINCT c.address) AS listed,
         count(DISTINCT a.address) AS signed_in
  FROM contributor c
  LEFT JOIN signed_in a ON a.address = c.address
  GROUP BY c.owner_id
),
over_limit AS (
  SELECT o.owner_id, o.signed_in, a.premium
  FROM owner_size o
  JOIN account a ON a.id = o.owner_id
  WHERE o.listed > 2
),
run AS (
  SELECT r."userId" AS account_id,
         r."fromAt" >= s.week_from AS in_week,
         r."fromAt" >= s.before_from AND r."fromAt" < s.week_from AS in_before
  FROM time_agent r
  JOIN counted_project p ON p.id = r."projectId"
  CROSS JOIN span s
  WHERE r."fromAt" < s.as_of
    AND r."userId" NOT IN (SELECT id FROM excluded)
),
line (position, content) AS (
  SELECT 100, format('Work Address, weekly numbers: the 7 days to %s UTC',
           to_char(s.as_of AT TIME ZONE 'UTC', 'FMDD Mon YYYY HH24:MI'))
  FROM span s

  UNION ALL SELECT 200, ''
  UNION ALL SELECT 201, 'Sign-ups'
  UNION ALL
  SELECT 202, format('  Last 7 days: %s (the 7 days before: %s)',
           count(*) FILTER (WHERE a.created_at >= s.week_from),
           count(*) FILTER (WHERE a.created_at >= s.before_from
                              AND a.created_at < s.week_from))
  FROM account a JOIN span s ON a.created_at < s.as_of
  UNION ALL
  SELECT 203, format('  All time: %s', count(*))
  FROM account a JOIN span s ON a.created_at < s.as_of

  UNION ALL SELECT 300, ''
  UNION ALL SELECT 301, 'People who recorded time'
  UNION ALL
  SELECT 302, format('  Last 7 days: %s (the 7 days before: %s)',
           count(*) FILTER (WHERE in_week), count(*) FILTER (WHERE in_before))
  FROM person
  UNION ALL
  SELECT 303, format('  Of them, also in the 7 days before: %s',
           count(*) FILTER (WHERE in_week AND in_before))
  FROM person
  UNION ALL
  SELECT 304, format('  In two or more calendar weeks, all time: %s',
           count(*) FILTER (WHERE weeks >= 2))
  FROM person

  UNION ALL SELECT 400, ''
  UNION ALL SELECT 401, 'Teams: owners whose projects had time recorded, by anyone'
  UNION ALL
  SELECT 402, format('  Last 7 days: %s (the 7 days before: %s)',
           count(*) FILTER (WHERE in_week), count(*) FILTER (WHERE in_before))
  FROM team
  UNION ALL
  SELECT 403, format('  Of them, also in the 7 days before: %s',
           count(*) FILTER (WHERE in_week AND in_before))
  FROM team
  UNION ALL
  SELECT 404, format('  In two or more calendar weeks, all time: %s',
           count(*) FILTER (WHERE weeks >= 2))
  FROM team

  UNION ALL SELECT 500, ''
  UNION ALL SELECT 501, 'Contributors, as the lists are now'
  UNION ALL
  SELECT 502, format('  Projects with three or more contributors: %s (with three or more who have signed in: %s)',
           count(*) FILTER (WHERE listed >= 3),
           count(*) FILTER (WHERE signed_in >= 3))
  FROM project_size
  UNION ALL
  SELECT 503, format('  Owners over the Free limit of two contributors: %s (with more than two who have signed in: %s)',
           count(*), count(*) FILTER (WHERE signed_in > 2))
  FROM over_limit
  UNION ALL
  SELECT 504, format('  Of those owners, on Premium: %s, not on Premium: %s',
           count(*) FILTER (WHERE premium), count(*) FILTER (WHERE NOT premium))
  FROM over_limit

  UNION ALL SELECT 600, ''
  UNION ALL SELECT 601, 'Premium, as the dashboard has it now'
  UNION ALL
  SELECT 602, format('  Accounts with Premium on: %s', count(*))
  FROM account
  WHERE premium

  UNION ALL SELECT 700, ''
  UNION ALL SELECT 701, 'Agent runs'
  UNION ALL
  SELECT 702, format('  Runs in the last 7 days: %s (the 7 days before: %s)',
           count(*) FILTER (WHERE in_week), count(*) FILTER (WHERE in_before))
  FROM run
  UNION ALL
  SELECT 703, format('  Accounts with at least one run in the last 7 days: %s (the 7 days before: %s)',
           count(DISTINCT account_id) FILTER (WHERE in_week),
           count(DISTINCT account_id) FILTER (WHERE in_before))
  FROM run
  UNION ALL
  SELECT 704, format('  All time: runs %s, accounts with at least one %s',
           count(*), count(DISTINCT account_id))
  FROM run

  UNION ALL SELECT 800, ''
  UNION ALL SELECT 801, 'Left out of every number, with the projects they own'
  UNION ALL
  SELECT 802, format('  Accounts left out: %s (admin %s, exclusion file %s, demo seed %s, team or test address %s)',
           count(*),
           count(*) FILTER (WHERE reason = 'admin'),
           count(*) FILTER (WHERE reason = 'listed'),
           count(*) FILTER (WHERE reason = 'demo'),
           count(*) FILTER (WHERE reason = 'test'))
  FROM excluded
  UNION ALL
  SELECT 803, format('  Addresses in the exclusion file: %s (with an account: %s)',
           count(*),
           count(*) FILTER (WHERE EXISTS (
             SELECT 1 FROM "user" u
             WHERE l.address IN (lower(btrim(u.address)), lower(btrim(u.email))))))
  FROM listed l
  UNION ALL
  SELECT 804, '  Warning: no admin account and no address from the exclusion file was found, so your own account may be counted.'
  WHERE NOT EXISTS (SELECT 1 FROM excluded WHERE reason IN ('admin', 'listed'))

  UNION ALL
  SELECT 900, '#excluded ' || id FROM excluded
)
SELECT content FROM line ORDER BY position, content;

ROLLBACK;
SQL
}

# What only the website's billing database can say. An owner there is the id
# of an account in the dashboard, which is how the same accounts are left out.
billing_sql() {
  cat <<'SQL'
BEGIN TRANSACTION READ ONLY, ISOLATION LEVEL REPEATABLE READ;

WITH span AS (
  SELECT m.as_of,
         m.as_of - interval '7 days' AS week_from,
         -- Premium is free until this day and charged from it.
         timestamptz '2027-02-01 00:00:00+00' AS charging_from
  FROM (SELECT :'as_of'::timestamptz AS as_of) m
),
excluded AS (
  SELECT entry::uuid AS id
  FROM unnest(string_to_array(:'excluded_ids', ',')) AS entry
  WHERE entry <> ''
),
-- Who has Premium now: SubscriptionLifecycle.grantingSelection, with
-- LAPSE_GRACE_DAYS of 14.
premium AS (
  SELECT b."ownerId" AS owner_id,
         b."createdAt" <= s.as_of - interval '15 days' AS past_day_15
  FROM subscription b
  CROSS JOIN span s
  WHERE b."deletedAt" IS NULL
    AND b."ownerId" NOT IN (SELECT id FROM excluded)
    AND (b.status IN ('ACTIVE', 'PAST_DUE')
         OR (b.status = 'CANCELLED'
             AND b."currentPeriodEnd" > s.as_of - interval '14 days'))
),
-- A deposit is credited when it turns COMPLETED, which is the last change
-- its row gets (DepositLedger).
top_up AS (
  SELECT t."ownerId" AS owner_id,
         bool_or(t."updatedAt" >= s.week_from) AS in_week,
         bool_or(t."updatedAt" >= s.charging_from) AS since_charging
  FROM billing_transaction t
  CROSS JOIN span s
  WHERE t."deletedAt" IS NULL
    AND t.type IN ('DEPOSIT_CRYPTO', 'DEPOSIT_NOWPAYMENTS')
    AND t.status = 'COMPLETED'
    AND t."amountCents" > 0
    AND t."updatedAt" < s.as_of
    AND t."ownerId" NOT IN (SELECT id FROM excluded)
  GROUP BY t."ownerId"
),
charged AS (
  SELECT DISTINCT t."ownerId" AS owner_id
  FROM billing_transaction t
  CROSS JOIN span s
  WHERE t."deletedAt" IS NULL
    AND t.type = 'SUBSCRIPTION_CHARGE'
    AND t.status = 'COMPLETED'
    AND t."amountCents" < 0
    AND t."createdAt" >= s.charging_from
    AND t."createdAt" < s.as_of
    AND t."ownerId" NOT IN (SELECT id FROM excluded)
),
line (position, content) AS (
  SELECT 100, ''
  UNION ALL SELECT 101, 'Premium and payments, as the website''s billing has them now'
  UNION ALL
  SELECT 102, format('  Owners with Premium active: %s (subscribed more than 15 days ago: %s)',
           count(*), count(*) FILTER (WHERE past_day_15))
  FROM premium
  UNION ALL
  SELECT 103, format('  Owners with a credited top-up: %s in the last 7 days, %s all time',
           count(*) FILTER (WHERE in_week), count(*))
  FROM top_up
  UNION ALL
  SELECT 104, '  Charging starts on 1 February 2027. Premium is free until then, so nobody counts as paying yet.'
  FROM span s
  WHERE s.as_of < s.charging_from
  UNION ALL
  SELECT 105, format('  Owners with a top-up credited since 1 February 2027: %s',
           (SELECT count(*) FROM top_up WHERE since_charging))
  FROM span s
  WHERE s.as_of >= s.charging_from
  UNION ALL
  SELECT 106, format('  Paying owners, with a credited top-up and Premium active: %s',
           (SELECT count(*) FROM top_up t JOIN premium p ON p.owner_id = t.owner_id))
  FROM span s
  WHERE s.as_of >= s.charging_from
  UNION ALL
  SELECT 107, format('  Owners charged for Premium since 1 February 2027: %s',
           (SELECT count(*) FROM charged))
  FROM span s
  WHERE s.as_of >= s.charging_from
)
SELECT content FROM line ORDER BY position, content;

ROLLBACK;
SQL
}

EXCLUDE=""
if [[ -f "$EXCLUDE_FILE" ]]; then
  EXCLUDE=$(grep -v '^[[:space:]]*#' "$EXCLUDE_FILE" | tr -d '\r' || true)
elif ((EXCLUDE_GIVEN)); then
  fail "No exclusion file at $EXCLUDE_FILE."
fi

BILLING_ENV=""
if [[ -n "$BILLING" ]]; then
  if [[ -d "$BILLING" ]]; then BILLING_ENV="$BILLING/api/.env"; else BILLING_ENV="$BILLING"; fi
  [[ -f "$BILLING_ENV" ]] || fail "No env file for the billing database at $BILLING_ENV."
fi

PRODUCT=$(product_sql | read_only_sql "app" "${ENV_FILES[@]}" -- \
  --set as_of="$AS_OF" --set exclude="$EXCLUDE")

printf '%s\n' "$PRODUCT" | grep -v '^#excluded ' || true

if [[ -z "$BILLING_ENV" ]]; then
  printf '\n%s\n%s\n' \
    "Top-ups and subscriptions are in the website's billing database," \
    "which this run did not read. Add --billing with the website's checkout."
  exit 0
fi

EXCLUDED_IDS=$(printf '%s\n' "$PRODUCT" | sed -n 's/^#excluded //p' | paste -sd, -)

billing_sql | read_only_sql "billing" "$BILLING_ENV" -- \
  --set as_of="$AS_OF" --set excluded_ids="$EXCLUDED_IDS"
