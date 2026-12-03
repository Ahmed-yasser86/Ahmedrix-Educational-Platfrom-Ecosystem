param(
  [string]$PublishSecret = $env:NMS_PUBLISH_SECRET,
  [string]$FfmpegPath = $env:FFMPEG_BIN,
  [int]$PublishSeconds = 90,
  [int]$VerifyTimeoutSeconds = 75,
  [switch]$SkipRestart,
  [switch]$SkipUnsignedCheck,
  [switch]$KeepPublishers,
  [string]$HlsBaseUrl = "http://localhost:8088",
  [string]$RunId = ""
)

$ErrorActionPreference = "Stop"
if (Get-Variable -Name PSNativeCommandUseErrorActionPreference -ErrorAction SilentlyContinue) {
  $PSNativeCommandUseErrorActionPreference = $false
}

if ([string]::IsNullOrWhiteSpace($PublishSecret)) { $PublishSecret = "change-me-bridge-secret" }
if ([string]::IsNullOrWhiteSpace($RunId)) { $RunId = [DateTimeOffset]::UtcNow.ToUnixTimeSeconds().ToString().Substring(5) }
$RunId = ($RunId -replace '[^A-Za-z0-9]', '').ToLower()
if ($RunId.Length -lt 2) { $RunId = "run" }

function Resolve-Ffmpeg([string]$candidate) {
  if (-not [string]::IsNullOrWhiteSpace($candidate)) {
    if (Test-Path $candidate) { return (Resolve-Path $candidate).Path }
    $cmd = Get-Command $candidate -ErrorAction SilentlyContinue
    if ($cmd) { return $cmd.Source }
  }
  $cmd = Get-Command ffmpeg -ErrorAction SilentlyContinue
  if ($cmd) { return $cmd.Source }
  $fallback = "C:\ffmpeg\bin\ffmpeg.exe"
  if (Test-Path $fallback) { return $fallback }
  return $null
}

$ff = Resolve-Ffmpeg $FfmpegPath
if (-not $ff) { Write-Output "FFMPEG_MISSING"; exit 2 }

$nodes = @(
  @{ name='nms-server1'; container='nms_server1'; rtmpPort=1936; httpPort=8001; key=("e2n1" + $RunId) },
  @{ name='nms-server2'; container='nms_server2'; rtmpPort=1937; httpPort=8002; key=("e2n2" + $RunId) },
  @{ name='nms-server3'; container='nms_server3'; rtmpPort=1938; httpPort=8003; key=("e2n3" + $RunId) }
)

$script:procs = @()

function Write-Step([string]$msg) { Write-Output "[e2e] $msg" }
function Fail([string]$msg) {
  if (-not $KeepPublishers) { Cleanup-Procs }
  Write-Output "MULTINODE_HLS_E2E_FAIL: $msg"
  exit 1
}

function Invoke-Native([string]$file, [string[]]$cmdArgs, [int[]]$allowedExitCodes = @(0)) {
  $prev = $ErrorActionPreference
  $ErrorActionPreference = 'Continue'
  try {
    $out = & $file @cmdArgs 2>&1 | Out-String
    $code = $LASTEXITCODE
  } finally {
    $ErrorActionPreference = $prev
  }
  if ($allowedExitCodes -notcontains $code) {
    throw "command failed ($code): $file $($cmdArgs -join ' ') :: $($out.Trim())"
  }
  return $out
}

function Get-Md5Hex([string]$s) {
  $md5 = [System.Security.Cryptography.MD5]::Create()
  try { ($md5.ComputeHash([System.Text.Encoding]::UTF8.GetBytes($s)) | ForEach-Object { $_.ToString('x2') }) -join '' } finally { $md5.Dispose() }
}

function Cleanup-Procs() {
  foreach ($p in $script:procs) {
    try { if ($p -and -not $p.HasExited) { $p.Kill($true) } } catch {}
    try { if ($p -and -not $p.HasExited) { Stop-Process -Id $p.Id -Force -ErrorAction SilentlyContinue } } catch {}
  }
}

function Wait-ContainerHealthy([string]$name, [int]$timeoutSec = 150) {
  $deadline = (Get-Date).AddSeconds($timeoutSec)
  while ((Get-Date) -lt $deadline) {
    try {
      $status = (Invoke-Native "docker" @("inspect","--format={{if .State.Health}}{{.State.Health.Status}}{{else}}{{.State.Status}}{{end}}",$name) @(0)).Trim()
      if ($status -eq "healthy" -or $status -eq "running") { return }
    } catch {}
    Start-Sleep -Seconds 2
  }
  Fail "container not healthy: $name"
}

function Get-TranscoderStatus() {
  $raw = Invoke-Native "docker" @("exec","hls_transcoder","node","-e","require('http').get('http://127.0.0.1:8090/status',r=>{let d='';r.on('data',c=>d+=c);r.on('end',()=>process.stdout.write(d))})") @(0)
  try { return $raw | ConvertFrom-Json } catch { Fail "invalid transcoder status json: $($raw.Substring(0,[Math]::Min(200,$raw.Length)))" }
}

function Wait-HttpOk([string]$url, [int]$timeoutSec = 30) {
  $deadline = (Get-Date).AddSeconds($timeoutSec)
  while ((Get-Date) -lt $deadline) {
    try {
      $r = Invoke-WebRequest -UseBasicParsing -Uri $url -TimeoutSec 5
      $content = $r.Content
      if ($content -is [byte[]]) { $content = [System.Text.Encoding]::UTF8.GetString($content) }
      $content = [string]$content
      if ([int]$r.StatusCode -eq 200 -and $content -match '#EXTM3U') { return $content }
    } catch {}
    Start-Sleep -Milliseconds 1000
  }
  return $null
}

function Assert-Flv([string]$url) {
  for ($i=0; $i -lt 10; $i++) {
    try {
      $req = [System.Net.HttpWebRequest]::Create($url)
      $req.Method = "GET"; $req.Timeout = 5000
      $resp = $req.GetResponse()
      $code = [int]([System.Net.HttpWebResponse]$resp).StatusCode
      $stream = $resp.GetResponseStream()
      $buf = New-Object byte[] 256
      $read = $stream.Read($buf,0,$buf.Length)
      $resp.Close()
      if ($code -eq 200 -and $read -gt 0) { return $true }
    } catch {}
    Start-Sleep -Milliseconds 750
  }
  return $false
}

Write-Step "ffmpeg=$ff runId=$RunId skipRestart=$($SkipRestart.IsPresent)"

if (-not $SkipRestart) {
  Write-Step "resetting NMS and hls-transcoder for clean state"
  Invoke-Native "docker" @("compose","restart","nms-server1","nms-server2","nms-server3","hls-transcoder") @(0) | Out-Null
}
foreach ($n in $nodes) { Wait-ContainerHealthy $n.container 150 }
Wait-ContainerHealthy "hls_transcoder" 150
Start-Sleep -Seconds 8

if (-not $SkipUnsignedCheck) {
  Write-Step "verifying unsigned ingest rejection"
  $unsignedKey = "e2enosign$RunId"
  $logBefore = (Invoke-Native "docker" @("logs","nms_server1") @(0) | Select-String "start push /live/$unsignedKey" | Measure-Object).Count
  $prev = $ErrorActionPreference; $ErrorActionPreference = 'Continue'
  & $ff -re -f lavfi -i "testsrc=size=160x120:rate=10" -t 2 -c:v libx264 -preset ultrafast -tune zerolatency -f flv "rtmp://localhost:1936/live/$unsignedKey" 2>&1 | Out-Null
  $ErrorActionPreference = $prev
  Start-Sleep -Seconds 3
  $logAfter = (Invoke-Native "docker" @("logs","nms_server1") @(0) | Select-String "start push /live/$unsignedKey" | Measure-Object).Count
  if ($logAfter -ne $logBefore) { Fail "unsigned ingest was accepted on nms-server1" }
  Write-Output "UNSIGNED_REJECTED_OK"
} else {
  Write-Output "UNSIGNED_REJECTED_SKIPPED"
}

foreach ($n in $nodes) {
  $key = $n.key
  $rtmpBase = "rtmp://localhost:$($n.rtmpPort)/live/$key"
  $exp = [int][double]::Parse((Get-Date -UFormat %s)) + 3600
  $hash = Get-Md5Hex "/live/$key-$exp-$PublishSecret"
  $rtmpUrl = $rtmpBase + "?sign=$exp-$hash"

  Write-Step "publishing $key to $($n.name):$($n.rtmpPort)"
  $logBefore = (Invoke-Native "docker" @("logs",$n.container) @(0) | Select-String "start push /live/$key" | Measure-Object).Count
  $ffArgs = @('-re','-f','lavfi','-i','testsrc=size=320x240:rate=15','-f','lavfi','-i','sine=frequency=440:sample_rate=44100','-t',"$PublishSeconds","-c:v","libx264","-preset","ultrafast","-tune","zerolatency","-c:a","aac","-f","flv",$rtmpUrl)
  $p = Start-Process -FilePath $ff -ArgumentList $ffArgs -WindowStyle Hidden -PassThru
  $script:procs += $p

  $deadline = (Get-Date).AddSeconds(30)
  $started = $false
  while ((Get-Date) -lt $deadline) {
    Start-Sleep -Milliseconds 500
    $count = (Invoke-Native "docker" @("logs",$n.container) @(0) | Select-String "start push /live/$key" | Measure-Object).Count
    if ($count -gt $logBefore) { $started = $true; break }
    if ($p.HasExited) { Start-Sleep -Milliseconds 700; $count = (Invoke-Native "docker" @("logs",$n.container) @(0) | Select-String "start push /live/$key" | Measure-Object).Count; if ($count -gt $logBefore) { $started = $true }; break }
  }
  if (-not $started) { Fail "ingest not observed on $($n.name) for $key" }

  $flvOk = Assert-Flv "http://localhost:$($n.httpPort)/live/$key.flv"
  if (-not $flvOk) { Fail "FLV not readable on $($n.name) for $key" }

  $expectedSource = "http://$($n.name):$($n.httpPort)"
  $expectedRtmpPrefix = "rtmp://$($n.name):$($n.rtmpPort)/live/$key"
  $hlsOk = $false; $srcOk = $false; $lastStatus = $null
  $deadline = (Get-Date).AddSeconds($VerifyTimeoutSeconds)
  while ((Get-Date) -lt $deadline -and (-not $hlsOk -or -not $srcOk)) {
    try {
      $st = Get-TranscoderStatus
      $t = $st.transcodes | Where-Object { $_.key -eq $key } | Select-Object -First 1
      $lastStatus = $t
      if ($t -and $t.sourceNode -eq $expectedSource -and $t.rtmpUrl -like "$expectedRtmpPrefix*") { $srcOk = $true }
      $content = Wait-HttpOk "$HlsBaseUrl/hls/$key/index.m3u8" 1
      if ($content) {
        $seg = ($content -split "`n" | ForEach-Object { $_.Trim() } | Where-Object { $_ -and -not $_.StartsWith('#') } | Select-Object -First 1)
        if ($seg) {
          $segUrl = if ($seg -match '^https?://') { $seg } else { "$HlsBaseUrl/hls/$key/$seg" }
          $req = [System.Net.HttpWebRequest]::Create($segUrl); $req.Method='GET'; $req.Timeout=5000
          $resp = $req.GetResponse(); $scode=[int]([System.Net.HttpWebResponse]$resp).StatusCode
          $sstream=$resp.GetResponseStream(); $sbuf=New-Object byte[] 512; $sread=$sstream.Read($sbuf,0,$sbuf.Length); $resp.Close()
          if ($scode -eq 200 -and $sread -gt 0) { $hlsOk = $true }
        }
      }
    } catch {}
    if (-not $hlsOk -or -not $srcOk) { Start-Sleep -Milliseconds 1000 }
  }

  if (-not $srcOk) {
    $diag = if ($lastStatus) { ($lastStatus | ConvertTo-Json -Compress -Depth 6) } else { "no-status" }
    Fail "transcoder source mismatch for $key on $($n.name); status=$diag"
  }
  if (-not $hlsOk) { Fail "HLS not available for $key on $($n.name)" }

  Write-Output "NODE_OK $($n.name) key=$key src=$($n.name):$($n.rtmpPort) flv=ok hls=ok"
}

if (-not $KeepPublishers) { Cleanup-Procs }
Write-Output "MULTINODE_HLS_E2E_OK"
