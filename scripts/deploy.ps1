#Requires -Version 5.1
<#
.SYNOPSIS
    Deploy Sui Dhaga on the shop's Windows laptop: pull, migrate, build, restart.

.DESCRIPTION
    This app is not hosted anywhere — it runs on the same machine the
    counter uses and the BC-86AC is plugged into. "Deploy" therefore means
    updating that one machine in place, which is riskier than a cloud
    deploy in one specific way: the shop's live customer and order data is
    on it. So this script is written to be interruptible and reversible.

    Order of operations, and why:

      1. Preflight          — fail before touching anything if the basics
                              are wrong (wrong folder, dirty tree, no DB).
      2. Database backup    — pg_dump BEFORE any migration. Prisma
                              migrations in this project are additive by
                              convention, but "by convention" is not a
                              backup.
      3. git pull           — the old commit is remembered for rollback.
      4. npm ci             — exact lockfile install, never a resolver run.
      5. prisma generate    — the committed client can lag the schema;
                              this is what fixed 40+ type errors once.
      6. prisma migrate deploy — `deploy`, never `dev`: `dev` can reset
                              the database, which on this machine means
                              the shop's real orders.
      7. Stop the server    — BEFORE building. This project's own rule:
                              building while a server shares .next can
                              corrupt the chunk manifest. Learned the hard
                              way more than once.
      8. Build              — the previous .next is kept as .next.prev.
      9. Start + health check — if the app does not answer, roll back.

    On any failure after step 3 the script restores the previous commit,
    the previous build, and restarts — so a failed deploy leaves the shop
    with a working till rather than a broken one. The database is NOT
    auto-restored (an automatic restore over live data is more dangerous
    than the failure it is reacting to); the backup path is printed.

.PARAMETER Port
    Port the app serves on. Default 3000.

.PARAMETER SkipBackup
    Skip the pg_dump. Only for a machine where the database is backed up
    elsewhere — never because pg_dump was inconvenient.

.PARAMETER InstallStartupTask
    Register a Scheduled Task so the app starts at boot, then exit. Run
    once, as Administrator.

.EXAMPLE
    .\scripts\deploy.ps1
    Normal deploy.

.EXAMPLE
    .\scripts\deploy.ps1 -InstallStartupTask
    One-time: make the app start automatically at boot.
#>
[CmdletBinding()]
param(
    [int]$Port = 3000,
    [switch]$SkipBackup,
    [switch]$InstallStartupTask
)

Set-StrictMode -Version Latest
$ErrorActionPreference = 'Stop'

$Root       = Split-Path -Parent $PSScriptRoot
$LogDir     = Join-Path $Root 'logs'
$BackupDir  = Join-Path $Root 'backups'
$Stamp      = Get-Date -Format 'yyyy-MM-dd_HH-mm-ss'
$ServerLog  = Join-Path $LogDir "server.log"
$DeployLog  = Join-Path $LogDir "deploy-$Stamp.log"

function Write-Step { param([string]$Message) Write-Host "`n==> $Message" -ForegroundColor Cyan }
function Write-Ok   { param([string]$Message) Write-Host "    OK  $Message" -ForegroundColor Green }
function Write-Warn { param([string]$Message) Write-Host "    !   $Message" -ForegroundColor Yellow }
function Fail       { param([string]$Message) throw $Message }

function Invoke-Checked {
    <#  Run a command and stop the deploy if it fails. Output is echoed to
        the console AND captured to the deploy log, so a failure three
        weeks later is still diagnosable. #>
    param([string]$Exe, [string[]]$Arguments, [string]$What)
    Write-Host "    $ $Exe $($Arguments -join ' ')" -ForegroundColor DarkGray
    & $Exe @Arguments 2>&1 | Tee-Object -FilePath $DeployLog -Append | Out-Host
    if ($LASTEXITCODE -ne 0) { Fail "$What failed (exit $LASTEXITCODE). See $DeployLog" }
}

function Get-ServerProcess {
    <#  The process listening on $Port, if any. Found by port rather than
        by image name: several node processes may be running (an editor's
        language server, a stray test runner), and killing the wrong one
        is worse than not killing any. #>
    try {
        $conn = Get-NetTCPConnection -LocalPort $Port -State Listen -ErrorAction Stop | Select-Object -First 1
        return Get-Process -Id $conn.OwningProcess -ErrorAction Stop
    } catch {
        return $null
    }
}

function Stop-Server {
    $proc = Get-ServerProcess
    if (-not $proc) { Write-Ok "nothing listening on port $Port"; return }
    Write-Host "    stopping PID $($proc.Id) ($($proc.ProcessName)) on port $Port" -ForegroundColor DarkGray
    # Kill the tree: `npm start` spawns `next start` as a child, and
    # killing only the parent leaves the port held.
    & taskkill.exe /PID $proc.Id /T /F 2>&1 | Out-Null
    for ($i = 0; $i -lt 20; $i++) {
        Start-Sleep -Milliseconds 250
        if (-not (Get-ServerProcess)) { Write-Ok "server stopped"; return }
    }
    Fail "Could not free port $Port. Stop the process manually and re-run."
}

function Start-Server {
    New-Item -ItemType Directory -Force -Path $LogDir | Out-Null
    Write-Host "    starting: npm run start (log: $ServerLog)" -ForegroundColor DarkGray
    Start-Process -FilePath 'cmd.exe' `
        -ArgumentList '/c', "npm run start >> `"$ServerLog`" 2>&1" `
        -WorkingDirectory $Root -WindowStyle Hidden | Out-Null
}

function Wait-Healthy {
    <#  /login is the right probe: it is the one route that renders
        without a session, and it exercises the real server rather than a
        static file. 60s because a cold Next.js start on an i5 laptop with
        a spinning first compile is not instant. #>
    param([int]$TimeoutSeconds = 60)
    $deadline = (Get-Date).AddSeconds($TimeoutSeconds)
    while ((Get-Date) -lt $deadline) {
        try {
            $res = Invoke-WebRequest -Uri "http://localhost:$Port/login" -UseBasicParsing -TimeoutSec 5
            if ($res.StatusCode -eq 200) { return $true }
        } catch {
            Start-Sleep -Seconds 2
        }
    }
    return $false
}

# ---------------------------------------------------------------------
# One-time: register a boot task so the till comes back up after a power
# cut without anyone needing to know what a terminal is.
# ---------------------------------------------------------------------
if ($InstallStartupTask) {
    $identity = [Security.Principal.WindowsIdentity]::GetCurrent()
    if (-not ([Security.Principal.WindowsPrincipal]$identity).IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator)) {
        Fail "-InstallStartupTask must be run from an Administrator PowerShell."
    }
    $action  = New-ScheduledTaskAction -Execute 'cmd.exe' `
                   -Argument "/c npm run start >> `"$ServerLog`" 2>&1" -WorkingDirectory $Root
    $trigger = New-ScheduledTaskTrigger -AtStartup
    # RunLevel Highest so it can bind the port and reach the printer
    # spooler; RestartCount so a crash does not take the shop offline
    # until someone notices.
    $settings = New-ScheduledTaskSettingsSet -RestartCount 3 -RestartInterval (New-TimeSpan -Minutes 1) `
                   -StartWhenAvailable -ExecutionTimeLimit ([TimeSpan]::Zero)
    Register-ScheduledTask -TaskName 'SuiDhaga' -Action $action -Trigger $trigger -Settings $settings `
        -RunLevel Highest -User 'SYSTEM' -Force | Out-Null
    Write-Ok "Scheduled Task 'SuiDhaga' registered — the app will start at boot."
    Write-Host "    Remove it later with: Unregister-ScheduledTask -TaskName SuiDhaga" -ForegroundColor DarkGray
    exit 0
}

# ---------------------------------------------------------------------
New-Item -ItemType Directory -Force -Path $LogDir, $BackupDir | Out-Null
Set-Location $Root
Write-Host "Sui Dhaga deploy — $Stamp" -ForegroundColor White
Write-Host "Root: $Root"

$previousCommit = $null
$nextBackedUp   = $false
$backupFile     = $null

try {
    # --- 1. Preflight -------------------------------------------------
    Write-Step "Preflight"

    if (-not (Test-Path (Join-Path $Root 'package.json'))) { Fail "No package.json in $Root — wrong folder?" }
    if (-not (Test-Path (Join-Path $Root '.env')))         { Fail "No .env in $Root. Copy .env.example and fill it in." }

    foreach ($tool in 'git', 'node', 'npm') {
        if (-not (Get-Command $tool -ErrorAction SilentlyContinue)) { Fail "$tool is not on PATH." }
    }
    Write-Ok "git / node $(node -v) / npm $(npm -v)"

    # A dirty tree means someone edited files on the shop machine. Pulling
    # over that either fails or silently discards their work — stop and
    # let a human decide.
    $dirty = & git status --porcelain
    if ($dirty) {
        Write-Host $dirty -ForegroundColor Yellow
        Fail "Working tree has local changes. Commit, stash or discard them before deploying."
    }
    Write-Ok "working tree clean"

    $branch = (& git rev-parse --abbrev-ref HEAD).Trim()
    if ($branch -ne 'main') { Write-Warn "on branch '$branch', not 'main'" }
    $previousCommit = (& git rev-parse HEAD).Trim()
    Write-Ok "current commit $($previousCommit.Substring(0,8)) on $branch"

    # --- 2. Database backup -------------------------------------------
    Write-Step "Backing up the database"
    if ($SkipBackup) {
        Write-Warn "skipped by -SkipBackup"
    } elseif (-not (Get-Command pg_dump -ErrorAction SilentlyContinue)) {
        Fail "pg_dump is not on PATH. Add PostgreSQL's bin folder, or re-run with -SkipBackup if the database is backed up elsewhere."
    } else {
        # Read DATABASE_URL straight from .env rather than the process
        # environment: that is the single value the app itself uses, so a
        # backup taken from it cannot be of the wrong database.
        $envLine = Select-String -Path (Join-Path $Root '.env') -Pattern '^\s*DATABASE_URL\s*=' | Select-Object -First 1
        if (-not $envLine) { Fail "DATABASE_URL not found in .env" }
        $dbUrl = ($envLine.Line -replace '^\s*DATABASE_URL\s*=\s*', '').Trim().Trim('"').Trim("'")

        if ($dbUrl -match '_test(\?|$)') { Fail "DATABASE_URL in .env points at a TEST database. Refusing to deploy against it." }

        $backupFile = Join-Path $BackupDir "sui_dhaga-$Stamp.dump"
        # Custom format (-Fc): compressed, and restorable selectively with
        # pg_restore rather than all-or-nothing.
        Invoke-Checked 'pg_dump' @('--format=custom', '--file', $backupFile, $dbUrl) 'Database backup'
        $sizeMb = [math]::Round((Get-Item $backupFile).Length / 1MB, 2)
        Write-Ok "backup written: $backupFile ($sizeMb MB)"
    }

    # --- 3. Pull ------------------------------------------------------
    Write-Step "Fetching latest code"
    Invoke-Checked 'git' @('pull', '--ff-only', 'origin', $branch) 'git pull'
    $newCommit = (& git rev-parse HEAD).Trim()
    if ($newCommit -eq $previousCommit) {
        Write-Ok "already up to date ($($newCommit.Substring(0,8))) — continuing anyway to rebuild"
    } else {
        Write-Ok "updated $($previousCommit.Substring(0,8)) -> $($newCommit.Substring(0,8))"
        & git log --oneline "$previousCommit..$newCommit" | ForEach-Object { Write-Host "      $_" -ForegroundColor DarkGray }
    }

    # --- 4-6. Dependencies, client, migrations ------------------------
    Write-Step "Installing dependencies (npm ci)"
    Invoke-Checked 'npm' @('ci') 'npm ci'

    Write-Step "Regenerating the Prisma client"
    Invoke-Checked 'npx' @('prisma', 'generate') 'prisma generate'

    Write-Step "Applying database migrations"
    # `migrate deploy`, never `migrate dev`: dev can prompt, and can reset
    # the database. On this machine that is the shop's real orders.
    Invoke-Checked 'npx' @('prisma', 'migrate', 'deploy') 'prisma migrate deploy'

    # --- 7. Stop the server BEFORE building ---------------------------
    Write-Step "Stopping the running app"
    Stop-Server

    # --- 8. Build -----------------------------------------------------
    Write-Step "Building"
    $nextDir = Join-Path $Root '.next'
    $prevDir = Join-Path $Root '.next.prev'
    if (Test-Path $nextDir) {
        if (Test-Path $prevDir) { Remove-Item $prevDir -Recurse -Force }
        Move-Item $nextDir $prevDir
        $nextBackedUp = $true
        Write-Ok "previous build kept as .next.prev"
    }
    Invoke-Checked 'npm' @('run', 'build') 'next build'
    Write-Ok "build complete"

    # --- 9. Start and verify ------------------------------------------
    Write-Step "Starting the app"
    Start-Server
    if (-not (Wait-Healthy)) { Fail "App did not respond on http://localhost:$Port/login within 60s. See $ServerLog" }
    Write-Ok "app is responding on http://localhost:$Port"

    # Keep the last 10 backups and the last 20 deploy logs. A shop laptop
    # fills its disk eventually, and a full disk takes the till down.
    Get-ChildItem $BackupDir -Filter '*.dump' | Sort-Object LastWriteTime -Descending |
        Select-Object -Skip 10 | Remove-Item -Force -ErrorAction SilentlyContinue
    Get-ChildItem $LogDir -Filter 'deploy-*.log' | Sort-Object LastWriteTime -Descending |
        Select-Object -Skip 20 | Remove-Item -Force -ErrorAction SilentlyContinue

    if ($nextBackedUp -and (Test-Path $prevDir)) { Remove-Item $prevDir -Recurse -Force }

    Write-Host "`nDeploy succeeded." -ForegroundColor Green
    Write-Host "  Commit:  $((& git rev-parse --short HEAD).Trim())"
    if ($backupFile) { Write-Host "  Backup:  $backupFile" }
    Write-Host "  Logs:    $DeployLog / $ServerLog"
    exit 0

} catch {
    Write-Host "`nDEPLOY FAILED: $_" -ForegroundColor Red

    if ($previousCommit) {
        Write-Step "Rolling back"
        try {
            Stop-Server
            Invoke-Checked 'git' @('reset', '--hard', $previousCommit) 'rollback checkout'

            $nextDir = Join-Path $Root '.next'
            $prevDir = Join-Path $Root '.next.prev'
            if ($nextBackedUp -and (Test-Path $prevDir)) {
                if (Test-Path $nextDir) { Remove-Item $nextDir -Recurse -Force }
                Move-Item $prevDir $nextDir
                Write-Ok "previous build restored"
            }

            # Dependencies may have been changed by the failed npm ci.
            & npm ci 2>&1 | Out-File -FilePath $DeployLog -Append
            & npx prisma generate 2>&1 | Out-File -FilePath $DeployLog -Append

            Start-Server
            if (Wait-Healthy) {
                Write-Host "`nRolled back to $($previousCommit.Substring(0,8)) — the app is running again." -ForegroundColor Yellow
            } else {
                Write-Host "`nRolled back, but the app is NOT responding. Check $ServerLog" -ForegroundColor Red
            }
        } catch {
            Write-Host "Rollback itself failed: $_" -ForegroundColor Red
        }
    }

    # The database is deliberately NOT auto-restored: an automatic restore
    # over live shop data is more dangerous than the failure that
    # triggered it. If a migration is the suspect, restore by hand.
    if ($backupFile) {
        Write-Host "`nIf the database needs restoring, do it deliberately:" -ForegroundColor Yellow
        Write-Host "  pg_restore --clean --if-exists --dbname `"<DATABASE_URL>`" `"$backupFile`"" -ForegroundColor DarkGray
    }
    Write-Host "Deploy log: $DeployLog" -ForegroundColor DarkGray
    exit 1
}
