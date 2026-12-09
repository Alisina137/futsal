[CmdletBinding()]
param(
  [Parameter(Mandatory = $true)]
  [string]$BackupFile,

  [Parameter(Mandatory = $true)]
  [string]$ExpectedRestoreDatabase,

  [switch]$ConfirmRestore
)

$ErrorActionPreference = "Stop"

if (-not $ConfirmRestore) {
  throw "Restore is destructive. Re-run with -ConfirmRestore after verifying the target is a restore/test database."
}
if (-not (Test-Path -LiteralPath $BackupFile -PathType Leaf)) {
  throw "Backup file not found: $BackupFile"
}
if (-not $env:RESTORE_DATABASE_URL) {
  throw "Set RESTORE_DATABASE_URL explicitly. This script never falls back to DATABASE_URL."
}

$RestoreUrl = $env:RESTORE_DATABASE_URL
if (($env:DATABASE_URL -and $RestoreUrl -eq $env:DATABASE_URL) -or
    ($env:DATABASE_DIRECT_URL -and $RestoreUrl -eq $env:DATABASE_DIRECT_URL)) {
  throw "RESTORE_DATABASE_URL matches a configured application database. Use an isolated restore/test database."
}

if ($ExpectedRestoreDatabase -notmatch '^(futsal_restore|phase69_restore)(_[a-zA-Z0-9]+)* -ErrorAction SilentlyContinue
if (-not $PgRestore) {
  throw "pg_restore is required. Install PostgreSQL client tools and ensure pg_restore is on PATH."
}

Write-Host "Restoring into the explicitly configured RESTORE_DATABASE_URL target..."
& $PgRestore.Source "--dbname=$RestoreUrl" "--single-transaction" "--no-owner" "--no-acl" "--exit-on-error" $BackupFile
if ($LASTEXITCODE -ne 0) {
  throw "pg_restore failed with exit code $LASTEXITCODE."
}

Write-Host "Restore completed. Run application smoke tests against the restored database before considering the backup validated."
) {
  throw "Restore database name must have a dedicated futsal_restore or phase69_restore prefix."
}
$TargetUri = [System.Uri]$RestoreUrl
if ($TargetUri.AbsolutePath.TrimStart('/') -ne $ExpectedRestoreDatabase) {
  throw "Restore URL database does not match the explicit isolated database."
}
$ChecksumFile = "$BackupFile.sha256"
if (-not (Test-Path -LiteralPath $ChecksumFile -PathType Leaf)) { throw "Backup checksum is required." }
$ExpectedHash = (Get-Content -LiteralPath $ChecksumFile -Raw).Trim()
if ((Get-FileHash -LiteralPath $BackupFile -Algorithm SHA256).Hash -ne $ExpectedHash) { throw "Backup checksum mismatch." }
$Psql = Get-Command psql -ErrorAction SilentlyContinue
if (-not $Psql) { throw "psql is required to verify the restore target." }
$TargetCheck = & $Psql.Source "--dbname=$RestoreUrl" "-X" "-A" "-t" "-q" "-v" "ON_ERROR_STOP=1" "-c" "select current_database() || ':' || count(*) from pg_class c join pg_namespace n on n.oid=c.relnamespace where n.nspname not in ('pg_catalog','information_schema') and n.nspname not like 'pg_toast%' and c.relkind in ('r','p','v','m','S','f')"
if ($LASTEXITCODE -ne 0 -or "$TargetCheck".Trim() -ne "${ExpectedRestoreDatabase}:0") {
  throw "Restore target is not the explicitly named empty isolated database."
}
$PgRestore = Get-Command pg_restore -ErrorAction SilentlyContinue
if (-not $PgRestore) {
  throw "pg_restore is required. Install PostgreSQL client tools and ensure pg_restore is on PATH."
}

Write-Host "Restoring into the explicitly configured RESTORE_DATABASE_URL target..."
& $PgRestore.Source "--dbname=$RestoreUrl" "--clean" "--if-exists" "--no-owner" "--no-acl" "--exit-on-error" $BackupFile
if ($LASTEXITCODE -ne 0) {
  throw "pg_restore failed with exit code $LASTEXITCODE."
}

Write-Host "Restore completed. Run application smoke tests against the restored database before considering the backup validated."
