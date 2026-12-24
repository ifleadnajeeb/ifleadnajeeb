# Data backup and restore

## What is backed up
- **Database (all leads, customers, payments, expenses, targets, users, reports):**
  `.github/workflows/db-backup.yml` runs every night at 02:00 India time. It saves an
  encrypted file for 90 days under GitHub → **Actions → Database backup**.
- **Uploaded documents** (`backend/uploads/`) are on the Render server's disk and are
  NOT in this backup. Attach a Render Persistent Disk to keep them across deploys.

## One-time setup
1. Render → your Postgres database → **Connections** → copy the **External Database URL**.
2. GitHub → repository → **Settings → Secrets and variables → Actions → New repository secret**:
   - `BACKUP_DATABASE_URL` = the URL from step 1
   - `BACKUP_PASSPHRASE` = a long password you make up. Write it down somewhere safe:
     without it the backups cannot be opened.
3. GitHub → **Actions → Database backup → Run workflow** once, and check it turns green.

Keep a copy outside GitHub too: once a month download the newest backup file and
put it in Google Drive or on a USB drive.

## Restore (only if data is lost)
On the WSL Ubuntu computer, with Docker installed, in the folder holding the downloaded file
(unzip the artifact first; it contains the `.sql.gz.gpg` file):

```bash
gpg -d ifleads-db-YYYY-MM-DD_HHMM.sql.gz.gpg | gunzip > restore.sql
docker run --rm -i postgres:18 psql "NEW_DATABASE_URL?sslmode=require" < restore.sql
```

`NEW_DATABASE_URL` is the External Database URL of the database to restore into
(a fresh Render database, or the existing one). The dump drops and recreates each
table, so restoring into the existing database replaces its current data.
After restoring into a new database, set the backend's `DATABASE_URL` on Render to it.
