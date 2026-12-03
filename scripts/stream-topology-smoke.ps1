$checks = @(
  @{ Name='nms1'; Url='http://localhost:8001'; Expect=404 },
  @{ Name='nms2'; Url='http://localhost:8002'; Expect=404 },
  @{ Name='nms3'; Url='http://localhost:8003'; Expect=404 },
  @{ Name='video-lb'; Url='http://localhost:20000'; Expect=404 },
  @{ Name='bridge'; Url='tcp://localhost:3001'; Expect=0 },
  @{ Name='video-lb-stats'; Url='http://127.0.0.1:8405/stats'; Expect=200 }
)
$fail = $false
foreach ($c in $checks) {
  if ($c.Url -like 'tcp://*') {
    $parts=$c.Url.Replace('tcp://','').Split(':'); $client=New-Object System.Net.Sockets.TcpClient
    try { $client.Connect($parts[0],[int]$parts[1]); Write-Output ("{0}: TCP_OK" -f $c.Name); $client.Close() }
    catch { Write-Output ("{0}: FAIL {1}" -f $c.Name, $_.Exception.Message); $fail=$true }
    continue
  }
  try {
    $r = Invoke-WebRequest -UseBasicParsing -Uri $c.Url -TimeoutSec 5
    $code=[int]$r.StatusCode
    if ($code -eq $c.Expect) { Write-Output ("{0}: {1} (expected)" -f $c.Name, $code) } else { Write-Output ("{0}: {1}" -f $c.Name, $code) }
  } catch {
    $code = if ($_.Exception.Response) { [int]$_.Exception.Response.StatusCode } else { 0 }
    if ($code -eq $c.Expect) { Write-Output ("{0}: {1} (expected)" -f $c.Name, $code) } else { Write-Output ("{0}: FAIL code={1}" -f $c.Name, $code); $fail=$true }
  }
}
if ($fail) { Write-Output 'TOPOLOGY_SMOKE_FAIL'; exit 1 }
Write-Output 'TOPOLOGY_SMOKE_OK'
