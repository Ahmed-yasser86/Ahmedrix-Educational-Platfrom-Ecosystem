param(
    [string]$Connection = $env:ConnectionStrings__DefaultConnection,
    [string]$Project = (Join-Path $PSScriptRoot "..\OnlineCoursesPlatform.csproj"),
    [string]$StartupProject = (Join-Path $PSScriptRoot "..\OnlineCoursesPlatform.csproj"),
    [string]$Context = "ApplicationDbContext",
    [string]$Configuration = "Debug"
)

$ErrorActionPreference = "Stop"

$Project = (Resolve-Path $Project).Path
$StartupProject = (Resolve-Path $StartupProject).Path

if (-not (Get-Command dotnet -ErrorAction SilentlyContinue)) {
    throw "dotnet CLI was not found on PATH."
}

$args = @(
    "ef", "database", "update",
    "--project", $Project,
    "--startup-project", $StartupProject,
    "--context", $Context,
    "--configuration", $Configuration
)

if (-not [string]::IsNullOrWhiteSpace($Connection)) {
    $args += @("--connection", $Connection)
}

Write-Host "Applying EF Core migrations..."
Write-Host "dotnet $($args -join ' ')"
& dotnet @args
if ($LASTEXITCODE -ne 0) {
    throw "dotnet ef database update failed with exit code $LASTEXITCODE."
}

Write-Host "Migrations applied successfully."
