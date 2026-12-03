[CmdletBinding()]
param(
    [string]$DbName,
    [string]$ConnectionString,
    [string]$Server = "(localdb)\MSSQLLocalDB",
    [string]$Project = (Join-Path $PSScriptRoot "..\OnlineCoursesPlatform.csproj"),
    [string]$StartupProject = (Join-Path $PSScriptRoot "..\OnlineCoursesPlatform.csproj"),
    [string]$Context = "ApplicationDbContext",
    [string]$Configuration = "Debug",
    [switch]$Seed,
    [string]$AdminEmail = $env:Seed__AdminEmail,
    [string]$AdminPassword = $env:Seed__AdminPassword,
    [switch]$NoBuild,
    [int]$SeedStartupTimeoutSeconds = 120,
    [switch]$SkipVerify
)

Set-StrictMode -Version Latest
$ErrorActionPreference = "Stop"

function Resolve-ExistingFile([string]$Path, [string]$Label) {
    if (-not (Test-Path -LiteralPath $Path -PathType Leaf)) {
        throw "${Label} not found: $Path"
    }
    return (Resolve-Path -LiteralPath $Path).Path
}

function Get-EffectiveConnectionString {
    if (-not [string]::IsNullOrWhiteSpace($ConnectionString)) {
        return $ConnectionString
    }
    if ([string]::IsNullOrWhiteSpace($DbName)) {
        throw "Provide -ConnectionString or -DbName."
    }
    return "Server=$Server;Database=$DbName;Trusted_Connection=True;MultipleActiveResultSets=True;TrustServerCertificate=True;"
}

function Invoke-DotNetEfUpdate([string]$EffectiveConnectionString) {
    $efArgs = @(
        "ef", "database", "update",
        "--project", $Project,
        "--startup-project", $StartupProject,
        "--context", $Context,
        "--configuration", $Configuration,
        "--connection", $EffectiveConnectionString
    )

    Write-Host "Applying EF Core migrations..."
    Write-Host "dotnet $($efArgs -join ' ')"
    & dotnet @efArgs
    if ($LASTEXITCODE -ne 0) {
        throw "dotnet ef database update failed with exit code $LASTEXITCODE."
    }
}

function Invoke-SeedByStartup([string]$EffectiveConnectionString) {
    if ([string]::IsNullOrWhiteSpace($AdminEmail) -or [string]::IsNullOrWhiteSpace($AdminPassword)) {
        throw "Seed mode requires -AdminEmail and -AdminPassword (or Seed__AdminEmail/Seed__AdminPassword env vars)."
    }

    $runArgs = @("run", "--project", $Project, "--configuration", $Configuration, "--no-launch-profile")
    if ($NoBuild) {
        $runArgs += "--no-build"
    }

    $prev = @{
        "ConnectionStrings__DefaultConnection" = $env:ConnectionStrings__DefaultConnection
        "Database__ApplyMigrationsOnStartup"   = $env:Database__ApplyMigrationsOnStartup
        "Seed__AdminEmail"                     = $env:Seed__AdminEmail
        "Seed__AdminPassword"                  = $env:Seed__AdminPassword
        "ASPNETCORE_ENVIRONMENT"               = $env:ASPNETCORE_ENVIRONMENT
        "ASPNETCORE_URLS"                      = $env:ASPNETCORE_URLS
    }

    $stdout = [System.IO.Path]::GetTempFileName()
    $stderr = [System.IO.Path]::GetTempFileName()
    $proc = $null
    try {
        $env:ConnectionStrings__DefaultConnection = $EffectiveConnectionString
        $env:Database__ApplyMigrationsOnStartup = "true"
        $env:Seed__AdminEmail = $AdminEmail
        $env:Seed__AdminPassword = $AdminPassword
        if ([string]::IsNullOrWhiteSpace($env:ASPNETCORE_ENVIRONMENT)) {
            $env:ASPNETCORE_ENVIRONMENT = "Development"
        }
        # Use an ephemeral port to avoid collisions during bootstrap verification.
        $env:ASPNETCORE_URLS = "http://127.0.0.1:0"

        Write-Host "Starting app for seed/bootstrap (will stop after startup or timeout)..."
        Write-Host "dotnet $($runArgs -join ' ')"
        $proc = Start-Process -FilePath "dotnet" -ArgumentList $runArgs -PassThru -NoNewWindow -RedirectStandardOutput $stdout -RedirectStandardError $stderr

        $deadline = (Get-Date).AddSeconds($SeedStartupTimeoutSeconds)
        $started = $false
        while ((Get-Date) -lt $deadline) {
            if ($proc.HasExited) { break }
            $out = ""
            if (Test-Path -LiteralPath $stdout) { $out += (Get-Content -LiteralPath $stdout -Raw -ErrorAction SilentlyContinue) }
            if (Test-Path -LiteralPath $stderr) { $out += "`n" + (Get-Content -LiteralPath $stderr -Raw -ErrorAction SilentlyContinue) }
            if ($out -match "Now listening on:" -or $out -match "Application started\. Press Ctrl\+C to shut down\.") {
                $started = $true
                break
            }
            Start-Sleep -Milliseconds 500
            $proc.Refresh()
        }

        if (-not $proc.HasExited) {
            Write-Host "Stopping bootstrap app process (Id=$($proc.Id))..."
            Stop-Process -Id $proc.Id -Force -ErrorAction SilentlyContinue
            try { $proc.WaitForExit(10000) | Out-Null } catch {}
        }

        $proc.Refresh()
        $exitCode = $null
        try { $exitCode = $proc.ExitCode } catch {}

        $combined = ""
        if (Test-Path -LiteralPath $stdout) { $combined += (Get-Content -LiteralPath $stdout -Raw -ErrorAction SilentlyContinue) }
        if (Test-Path -LiteralPath $stderr) { $combined += "`n" + (Get-Content -LiteralPath $stderr -Raw -ErrorAction SilentlyContinue) }

        if ($started) {
            Write-Host "Seed/bootstrap startup observed; process stopped."
            return
        }

        # If it exited quickly, it may have failed before listening. Surface logs.
        if ($exitCode -ne 0 -and $null -ne $exitCode) {
            Write-Host $combined
            throw "dotnet run failed during seed/bootstrap with exit code $exitCode."
        }

        if ($combined -match "Now listening on:" -or $combined -match "Application started") {
            Write-Host "Seed/bootstrap startup observed in logs."
            return
        }

        Write-Host $combined
        throw "Seed/bootstrap did not reach startup within $SeedStartupTimeoutSeconds seconds."
    }
    finally {
        foreach ($k in $prev.Keys) {
            if ($null -eq $prev[$k]) {
                Remove-Item -Path "Env:$k" -ErrorAction SilentlyContinue
            }
            else {
                Set-Item -Path "Env:$k" -Value $prev[$k]
            }
        }
        if ($proc -and -not $proc.HasExited) {
            Stop-Process -Id $proc.Id -Force -ErrorAction SilentlyContinue
        }
        Remove-Item -LiteralPath $stdout -Force -ErrorAction SilentlyContinue
        Remove-Item -LiteralPath $stderr -Force -ErrorAction SilentlyContinue
    }
}

function Invoke-Verify([string]$EffectiveConnectionString) {
    $sqlcmd = Get-Command sqlcmd -ErrorAction SilentlyContinue
    $query = @"
SET NOCOUNT ON;
SELECT TABLE_SCHEMA, TABLE_NAME
FROM INFORMATION_SCHEMA.TABLES
WHERE TABLE_TYPE = 'BASE TABLE'
ORDER BY TABLE_SCHEMA, TABLE_NAME;
SELECT COUNT(*) AS MigrationHistoryCount FROM [__EFMigrationsHistory];
"@

    if ($sqlcmd) {
        Write-Host "Verifying schema with sqlcmd..."
        $output = & $sqlcmd.Source -b -S $Server -d $DbName -Q $query 2>&1
        if ($LASTEXITCODE -ne 0) {
            # If DbName not explicitly provided, try parsing from connection string for verification.
            if ([string]::IsNullOrWhiteSpace($DbName)) {
                Write-Host $output
                throw "sqlcmd verification failed. Provide -DbName for sqlcmd verification or use -SkipVerify."
            }
            Write-Host $output
            throw "sqlcmd verification failed with exit code $LASTEXITCODE."
        }
        Write-Host $output
        return
    }

    $invokeSql = Get-Command Invoke-Sqlcmd -ErrorAction SilentlyContinue
    if ($invokeSql) {
        if ([string]::IsNullOrWhiteSpace($DbName)) {
            throw "Invoke-Sqlcmd verification requires -DbName."
        }
        Write-Host "Verifying schema with Invoke-Sqlcmd..."
        Invoke-Sqlcmd -ServerInstance $Server -Database $DbName -Query $query -TrustServerCertificate | Format-Table -AutoSize | Out-String | Write-Host
        return
    }

    throw "No sqlcmd or Invoke-Sqlcmd found for schema verification. Install SQL tools or re-run with -SkipVerify."
}

if (-not (Get-Command dotnet -ErrorAction SilentlyContinue)) {
    throw "dotnet CLI was not found on PATH."
}

$Project = Resolve-ExistingFile $Project "Project"
$StartupProject = Resolve-ExistingFile $StartupProject "Startup project"

$effectiveConnectionString = Get-EffectiveConnectionString
if ([string]::IsNullOrWhiteSpace($DbName)) {
    # Try to extract Database/Initial Catalog for verification/reporting.
    $builder = New-Object System.Data.Common.DbConnectionStringBuilder
    $builder.ConnectionString = $effectiveConnectionString
    foreach ($key in @("Database", "Initial Catalog")) {
        if ($builder.ContainsKey($key) -and -not [string]::IsNullOrWhiteSpace([string]$builder[$key])) {
            $DbName = [string]$builder[$key]
            break
        }
    }
}

Write-Host "Bootstrap target database: $DbName"
Write-Host "Server: $Server"
Write-Host "Project: $Project"
Write-Host "Context: $Context"

Invoke-DotNetEfUpdate -EffectiveConnectionString $effectiveConnectionString

if ($Seed) {
    Invoke-SeedByStartup -EffectiveConnectionString $effectiveConnectionString
}

if (-not $SkipVerify) {
    Invoke-Verify -EffectiveConnectionString $effectiveConnectionString
}

Write-Host "Clean bootstrap completed successfully."
