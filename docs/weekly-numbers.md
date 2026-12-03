# Weekly numbers

`scripts/weekly-numbers.sh` prints the week's counts from the production database as plain text to paste. It prints counts only: no name, address or id. It reads and never writes: each database gets one `SELECT`, inside a read-only transaction, on a connection that is read-only by default.

## Running it

On the server, in the folder of the app's checkout (the one with `docker-compose.yml`). It needs `psql` on the server itself, and reads the database's settings from `.env` and `api/.env`, as the API does.

```sh
scripts/weekly-numbers.sh
scripts/weekly-numbers.sh --billing /path/to/the/website/checkout
```

`--help` lists the other options.

## Two databases

The dashboard and the website keep separate databases, and neither one holds everything.

| Database                | What it can say                                                                                                                      |
| ----------------------- | ------------------------------------------------------------------------------------------------------------------------------------ |
| The app's               | Accounts, projects and their contributor lists, time entries, agent runs, and each account's Premium flag as billing last pushed it. |
| The website's (billing) | Subscriptions, top-ups and charges, by the owner's account id. It holds no project or time.                                          |

Without `--billing` only the app's numbers are printed. With it, the script reads the website's database too, with the settings in the website checkout's `api/.env`, and leaves out the same accounts there by their ids. Both databases must be reachable from where the script runs.

## What each number counts

All times are UTC. "Last 7 days" is the 168 hours up to the moment the script runs, and "the 7 days before" is the 168 hours before that.

- **Sign-ups.** Accounts by when they were created. An account exists once someone has signed in; an address on a project's list that nobody has signed in with is not one.
- **People who recorded time.** People with a time entry that started in the window, from any source. "Also in the 7 days before" is second-week use. Entries the Free plan has hidden at 14 days are still counted, since they were recorded.
- **Teams.** The same, counted by the owner of the project the time was recorded on, whoever recorded it. An owner tracking alone is a team of one.
- **In two or more calendar weeks, all time.** People, or teams, with entries in at least two different weeks, Monday to Sunday. This is the running count for the second-week goal.
- **Projects with three or more contributors.** Live projects by their contributor list, and how many of those have three contributors who have signed in. An owner on their own list is not counted.
- **Owners over the Free limit.** Owners with more than two different contributors across their live projects, open or closed, which is how the plan counts them (`service/worker-seats.ts`).
- **Accounts with Premium on.** The app's own flag. Until charging starts on 1 February 2027 Premium costs nothing, so this is not a count of paying owners.
- **Agent runs.** Runs that started in the window, and the accounts that recorded at least one.
- **Premium and payments** (with `--billing`). Owners whose subscription grants Premium now, by the rule billing itself uses, and how many subscribed more than 15 days ago. Owners with a credited top-up: a deposit that completed. From 1 February 2027 it also prints paying owners, which is a credited top-up together with Premium active, and owners who have been charged.

Premium, contributor lists and subscriptions are always as they are at the moment of the run, also with `--as-of`.

## Who is left out

An account is left out of every number when any of these holds:

1. It has the admin role.
2. Its address or email is in the exclusion file: `scripts/weekly-numbers.exclude`, one wallet address or email a line, `#` for a comment. The file is not in git. Put your own accounts and any test accounts there.
3. It is one of the three wallets the demo seeder creates (`api/src/scripts/seed-demo-data.ts`).
4. Its address or email is at `address.work`, or at a domain reserved for tests: `example.com`, `example.org`, `example.net`, `.test`, `.example`, `.invalid`, `.localhost`.

Leaving an account out also leaves out every project it owns, with the time and runs recorded on them by anyone, and removes it from other owners' contributor lists.

The last lines of the output say how many accounts each rule matched and how many addresses in the file have an account, so a mistyped address shows as a count that is one short. If no admin account and no address from the file is found, it prints a warning.

## Checking it

`api/src/test/scripts/weekly-numbers.test.ts` runs the script against the test database. It is skipped where `psql` is not installed. The billing query has no test here, since those tables are the website's; it was checked by hand on a database made from the website's entities.
