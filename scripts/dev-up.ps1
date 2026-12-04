# Ensures Docker networks are attached correctly (fixes DB "Name or service not known" after Docker Desktop restart)
$ErrorActionPreference = "Stop"
Set-Location $PSScriptRoot\..
docker compose up -d
# Reattach DB if it lost network (Docker Desktop restart quirk)
docker network connect --alias db ahmedrix-repo_chat_network sql_server_container 2>$null
docker compose up -d
Write-Host "App should be available at http://localhost:5076"
