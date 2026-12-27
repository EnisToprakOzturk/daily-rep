# Rolling back a bad release

For the maintainer. Git undoes the code, but four things live outside the repo: the phone-only website, the data on phones, friends' PCs and the website's address. Here is what to do for each.

```
 git revert on main ──► GitHub Actions tests + builds ──► github.io site ──► phones (next open)
          │
          └──────────────► friends' PCs pull main ──────► their phones (next open)
                           (04:00 daily, or setup.cmd now)
```

## The phone-only website (fastest: about 1 minute)

1. On GitHub, open the **Actions** tab → **Publish phone-only app**.
2. Click the last run that published a good version.
3. Click **Re-run all jobs**. That build goes live again in about a minute.
   GitHub only allows this for runs less than 30 days old. For an older run, skip to the next section (revert on `main`).
4. Phones get it the next time they open the app.

This puts the site back while `main` still has the bad change, so also do the next section: the next push to `main` publishes whatever `main` holds.

## The code on `main`

1. `git revert <bad commit>` (one commit per stage was merged, so a single stage can be reverted on its own; the exceptions are the muscle columns commit and the routine weight commit, see the last section).
2. `git push`.
3. The **Publish phone-only app** workflow runs the tests and publishes the reverted build. If the tests fail, nothing is published and the site keeps its current version.

## Friends' PCs

Each PC updates itself from `main` every day at 04:00 (and 10 minutes after sign-in). After step 2 above, they pick up the revert by the next 04:00. To get it straight away, they double-click `setup.cmd`. If an update fails to build or start, a PC goes back to the version it had on its own.

## The data on phones

Nothing to do. Releases never change the phone's database format (it stays at version 5; new things go in the app's settings store), so an older app opens the same data. Backup files carry a format version, and every later app can read older backups.

## Never do these as a rollback

- **Never revert the muscle columns commit** (`feat(sync): muscle columns on exercises`) **or the routine weight commit** (`feat(sync): weight on routine moves`). Older PC code can't open a database that has them, and phones would fail to sync. Everything else released after them can be reverted.
- **Never disable, rename or move the GitHub Pages site**, and never rename the repository. Phones keep their data per website address: a new address opens an empty app, and the data stays stuck under the old one. Re-publish an older build instead (first section).
- Never change the phone's database format in a release; that is what keeps older apps working.
