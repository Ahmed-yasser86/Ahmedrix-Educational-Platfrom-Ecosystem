param(
  [string]$RtmpBase = "rtmp://localhost:1936/live/e2etest",
  [string]$PublishSecret = "change-me-bridge-secret",
  [int]$Seconds = 8,
  [int]$StartupTimeoutSeconds = 15
)
$ErrorActionPreference = "Stop"
if (-not $RtmpBase) { $RtmpBase = "rtmp://localhost:1936/live/e2etest" }
if (-not $PublishSecret) { $PublishSecret = "change-me-bridge-secret" }
$ff = "C:\ffmpeg\bin\ffmpeg.exe"
if (!(Test-Path $ff)) { Write-Output "FFMPEG_MISSING"; exit 2 }

function Get-Md5Hex([string]$s) {
  $md5 = [System.Security.Cryptography.MD5]::Create()
  try { ($md5.ComputeHash([System.Text.Encoding]::UTF8.GetBytes($s)) | ForEach-Object { $_.ToString('x2') }) -join '' } finally { $md5.Dispose() }
}
function Get-LogCount { (docker logs nms_server1 2>&1 | Select-String "start push /live/e2etest" | Measure-Object).Count }
function Fail($msg) { Write-Output "STREAM_E2E_FAIL: $msg"; exit 1 }

$exp = [int][double]::Parse((Get-Date -UFormat %s)) + 3600
$hash = Get-Md5Hex "/live/e2etest-$exp-$PublishSecret"
$RtmpUrl = ($RtmpBase.TrimEnd("/")) + "?sign=$exp-$hash"

$logBefore = Get-LogCount
$ffArgs = @('-re','-f','lavfi','-i','testsrc=size=320x240:rate=15','-f','lavfi','-i','sine=frequency=440:sample_rate=44100','-t',"$Seconds",'-c:v','libx264','-preset','ultrafast','-tune','zerolatency','-c:a','aac','-f','flv',$RtmpUrl)
$p = Start-Process -FilePath $ff -ArgumentList $ffArgs -WindowStyle Hidden -PassThru

$deadline = (Get-Date).AddSeconds($StartupTimeoutSeconds)
$started = $false
while ((Get-Date) -lt $deadline) {
  Start-Sleep -Milliseconds 500
  if ((Get-LogCount) -gt $logBefore) { $started = $true; break }
  if ($p.HasExited) { Start-Sleep -Milliseconds 500; if ((Get-LogCount) -gt $logBefore) { $started = $true }; break }
}
if (-not $started -and (Get-LogCount) -gt $logBefore) { $started = $true }

if (-not $started) {
  $tail = (docker logs nms_server1 --tail 30 2>&1 | Out-String)
  if (!$p.HasExited) { try { $p.Kill() } catch {} }
  Fail "ingest not observed in nms_server1 logs. tail=$tail"
}

$flvOk = $false
for ($i=0; $i -lt 4 -and -not $flvOk; $i++) {
  try {
    $req = [System.Net.HttpWebRequest]::Create("http://localhost:8001/live/e2etest.flv")
    $req.Method = "GET"; $req.Timeout = 5000
    $resp = $req.GetResponse(); $code = [int]([System.Net.HttpWebResponse]$resp).StatusCode
    $stream = $resp.GetResponseStream(); $buf = New-Object byte[] 256; $read = $stream.Read($buf,0,$buf.Length); $resp.Close()
    if ($code -eq 200 -and $read -gt 0) { $flvOk = $true }
  } catch { Start-Sleep -Milliseconds 500 }
}

# Assert HLS playlist/segment (hls-transcoder + nginx)
$hlsOk = $false
$hlsDeadline = (Get-Date).AddSeconds(60)
$playlistUrl = "http://localhost:8088/hls/e2etest/index.m3u8"
while ((Get-Date) -lt $hlsDeadline -and -not $hlsOk) {
  try {
    $pr = Invoke-WebRequest -UseBasicParsing -Uri $playlistUrl -TimeoutSec 5
    $content = $pr.Content
    if ($content -is [byte[]]) { $content = [System.Text.Encoding]::UTF8.GetString($content) }
    $content = [string]$content
    if ([int]$pr.StatusCode -eq 200 -and $content -match "#EXTM3U") {
      $seg = ($content -split "`n" | ForEach-Object { $_.Trim() } | Where-Object { $_ -and -not $_.StartsWith("#") } | Select-Object -First 1)
      if ($seg) {
        $segUrl = if ($seg -match '^https?://') { $seg } else { "http://localhost:8088/hls/e2etest/$seg" }
        $sr = [System.Net.HttpWebRequest]::Create($segUrl)
        $sr.Method = "GET"; $sr.Timeout = 5000
        $sresp = $sr.GetResponse(); $scode=[int]([System.Net.HttpWebResponse]$sresp).StatusCode
        $sstream=$sresp.GetResponseStream(); $sbuf=New-Object byte[] 512; $sread=$sstream.Read($sbuf,0,$sbuf.Length); $sresp.Close()
        if ($scode -eq 200 -and $sread -gt 0) { $hlsOk = $true }
      }
    }
  } catch { }
  if (-not $hlsOk) { Start-Sleep -Milliseconds 1000 }
}

if (!$p.HasExited) { $p.WaitForExit() }
Start-Sleep -Seconds 1
if (-not $flvOk) { Fail "ingest observed but FLV endpoint did not return readable bytes at http://localhost:8001/live/e2etest.flv" }
if (-not $hlsOk) { Fail "HLS playlist/segment not available at $playlistUrl" }
Write-Output "STREAM_E2E_OK"
