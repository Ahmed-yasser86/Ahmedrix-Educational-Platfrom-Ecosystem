[CmdletBinding(SupportsShouldProcess = $true)]
param(
    [string]$RepoRoot = (Join-Path $PSScriptRoot ".."),
    [string]$BackupRoot,
    [switch]$Remove
)

Set-StrictMode -Version Latest
$ErrorActionPreference = "Stop"

function Resolve-ExistingDirectory([string]$Path) {
    if (-not (Test-Path -LiteralPath $Path -PathType Container)) {
        throw "Directory not found: $Path"
    }
    return (Resolve-Path -LiteralPath $Path).Path
}

function Get-RepoRelativePath([string]$Root, [string]$FullPath) {
    $rootWithSep = $Root.TrimEnd('\', '/') + [System.IO.Path]::DirectorySeparatorChar
    if ($FullPath.StartsWith($rootWithSep, [System.StringComparison]::OrdinalIgnoreCase)) {
        return $FullPath.Substring($rootWithSep.Length).Replace('\', '/')
    }
    return $FullPath
}

$RepoRoot = Resolve-ExistingDirectory $RepoRoot

if (-not (Get-Command git -ErrorAction SilentlyContinue)) {
    throw "git was not found on PATH."
}

if ([string]::IsNullOrWhiteSpace($BackupRoot)) {
    $timestamp = Get-Date -Format "yyyyMMdd-HHmmss"
    $BackupRoot = Join-Path $env:TEMP "ahmedrix-db-backup-$timestamp"
}

# Target patterns specified by C3 retirement workflow.
# Includes App_Data/DB as requested, plus database/ where this repo currently stores local DB binaries.
$patterns = @(
    "App_Data/*.mdf",
    "App_Data/*.ldf",
    "DB/*.mdf",
    "DB/*.ldf",
    "database/*.mdf",
    "database/*.ldf"
)

$candidates = New-Object System.Collections.Generic.List[System.IO.FileInfo]
foreach ($pattern in $patterns) {
    $fullPattern = Join-Path $RepoRoot $pattern
    $found = Get-ChildItem -Path $fullPattern -File -ErrorAction SilentlyContinue
    foreach ($file in $found) {
        $candidates.Add($file)
    }
}

# Deduplicate by full path.
$candidates = $candidates | Sort-Object FullName -Unique

if (-not $candidates -or $candidates.Count -eq 0) {
    Write-Host "No DB binary files found for patterns: $($patterns -join ', ')"
    Write-Host "Nothing to do."
    exit 0
}

Write-Host "Repo root: $RepoRoot"
Write-Host "Backup root: $BackupRoot"
Write-Host "Remove originals: $([bool]$Remove)"
Write-Host ""

$tracked = @()
$untracked = @()

foreach ($file in $candidates) {
    $relative = Get-RepoRelativePath -Root $RepoRoot -FullPath $file.FullName
    Push-Location $RepoRoot
    try {
        $prevEap = $ErrorActionPreference
        $ErrorActionPreference = "Continue"
        try {
            & git ls-files --error-unmatch -- "$relative" 2>$null | Out-Null
            $isTracked = ($LASTEXITCODE -eq 0)
        }
        finally {
            $ErrorActionPreference = $prevEap
        }
    }
    finally {
        Pop-Location
    }

    $entry = [pscustomobject]@{
        RelativePath = $relative
        FullName     = $file.FullName
        Length       = $file.Length
        Tracked      = $isTracked
    }

    if ($isTracked) {
        $tracked += $entry
    }
    else {
        $untracked += $entry
    }
}

if ($tracked.Count -gt 0) {
    Write-Warning "Tracked DB binaries were found. This script will not back up/remove tracked files:"
    $tracked | Format-Table RelativePath, Length, Tracked -AutoSize | Out-String | Write-Host
}

if ($untracked.Count -eq 0) {
    Write-Host "No untracked DB binaries to retire."
    exit 0
}

Write-Host "Untracked DB binaries eligible for retirement:"
$untracked | Format-Table RelativePath, Length, Tracked -AutoSize | Out-String | Write-Host

New-Item -ItemType Directory -Path $BackupRoot -Force | Out-Null
$BackupRoot = (Resolve-Path -LiteralPath $BackupRoot).Path

$backedUp = @()
foreach ($item in $untracked) {
    $destination = Join-Path $BackupRoot $item.RelativePath
    $destinationDir = Split-Path -Parent $destination
    if (-not (Test-Path -LiteralPath $destinationDir -PathType Container)) {
        New-Item -ItemType Directory -Path $destinationDir -Force | Out-Null
    }

    Copy-Item -LiteralPath $item.FullName -Destination $destination -Force
    $srcHash = (Get-FileHash -LiteralPath $item.FullName -Algorithm SHA256).Hash
    $dstHash = (Get-FileHash -LiteralPath $destination -Algorithm SHA256).Hash
    if ($srcHash -ne $dstHash) {
        throw "Backup hash mismatch for $($item.RelativePath)"
    }

    $backedUp += [pscustomobject]@{
        RelativePath = $item.RelativePath
        BackupPath   = $destination
        Length       = $item.Length
        Sha256       = $srcHash
    }
}

Write-Host "Backed up $($backedUp.Count) file(s):"
$backedUp | Format-Table RelativePath, Length, BackupPath -AutoSize | Out-String | Write-Host

if (-not $Remove) {
    Write-Host "Dry-retire complete. Originals were NOT removed. Re-run with -Remove to delete originals after backup."
    exit 0
}

foreach ($item in $backedUp) {
    $source = Join-Path $RepoRoot $item.RelativePath
    if (Test-Path -LiteralPath $source -PathType Leaf) {
        Remove-Item -LiteralPath $source -Force
        Write-Host "Removed original: $($item.RelativePath)"
    }
    else {
        Write-Host "Original already absent (idempotent): $($item.RelativePath)"
    }
}

Write-Host "DB binary retirement completed."
