param([string]$DbName="aspnet-OnlineCoursesPlatform")
$ErrorActionPreference="Stop"
$ts = Get-Date -Format "yyyyMMdd-HHmmss"
$backup = "/var/opt/mssql/backup/$DbName-$ts.bak"
$sa = (docker exec sql_server_container printenv MSSQL_SA_PASSWORD).Trim()
Write-Output "Backing up $DbName to $backup"
docker exec sql_server_container /opt/mssql-tools18/bin/sqlcmd -S localhost -U sa -P $sa -C -Q "BACKUP DATABASE [$DbName] TO DISK=N'$backup' WITH INIT, COMPRESSION, STATS=10" 2>&1 | Select-Object -Last 5
Write-Output "Verifying backup"
docker exec sql_server_container /opt/mssql-tools18/bin/sqlcmd -S localhost -U sa -P $sa -C -Q "RESTORE VERIFYONLY FROM DISK=N'$backup'" 2>&1 | Select-Object -Last 5
Write-Output "BACKUP_DRILL_OK $backup"
