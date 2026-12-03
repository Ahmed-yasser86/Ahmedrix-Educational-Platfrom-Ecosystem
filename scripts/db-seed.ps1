param(
    [string]$Connection = $env:ConnectionStrings__DefaultConnection,
    [string]$AdminEmail = $env:Seed__AdminEmail,
    [string]$AdminPassword = $env:Seed__AdminPassword,
    [string]$Project = (Join-Path $PSScriptRoot "..\OnlineCoursesPlatform.csproj"),
    [string]$Configuration = "Debug",
    [switch]$NoBuild
)

$ErrorActionPreference = "Stop"

$Project = (Resolve-Path $Project).Path

if (-not (Get-Command dotnet -ErrorAction SilentlyContinue)) {
    throw "dotnet CLI was not found on PATH."
}

if ([string]::IsNullOrWhiteSpace($AdminEmail) -or [string]::IsNullOrWhiteSpace($AdminPassword)) {
    throw "Seed requires AdminEmail and AdminPassword. Pass -AdminEmail/-AdminPassword or set Seed__AdminEmail/Seed__AdminPassword."
}

# DbSeeder runs on application startup when Database:ApplyMigrationsOnStartup is true.
# This script sets the required environment variables and starts the app so the seeder
# can apply migrations and create/update the configured admin user.
$env:Database__ApplyMigrationsOnStartup = "true"
$env:Seed__AdminEmail = $AdminEmail
$env:Seed__AdminPassword = $AdminPassword
if (-not [string]::IsNullOrWhiteSpace($Connection)) {
    $env:ConnectionStrings__DefaultConnection = $Connection
}

$dotnetArgs = @("run", "--project", $Project, "--configuration", $Configuration)
if ($NoBuild) {
    $dotnetArgs += "--no-build"
}

Write-Host "Starting application for database migration + seed..."
Write-Host "The app will continue running after seed; stop it with Ctrl+C when ready."
Write-Host "dotnet $($dotnetArgs -join ' ')"
& dotnet @dotnetArgs
if ($LASTEXITCODE -ne 0) {
    throw "dotnet run failed with exit code $LASTEXITCODE."
}
