$ErrorActionPreference="Stop"
# Verify coturn STUN binding response (basic TURN/STUN liveness)
$udp = New-Object System.Net.Sockets.UdpClient
try {
  $udp.Client.ReceiveTimeout = 3000
  $server = [System.Net.Dns]::GetHostAddresses("localhost") | Where-Object { $_.AddressFamily -eq 'InterNetwork' } | Select-Object -First 1
  $endpoint = New-Object System.Net.IPEndPoint($server, 3478)
  # STUN binding request: type 0x0001, length 0, magic cookie 0x2112A442, 12 random tx id bytes
  $msg = New-Object byte[] 20
  $msg[0]=0x00; $msg[1]=0x01; $msg[2]=0x00; $msg[3]=0x00
  $msg[4]=0x21; $msg[5]=0x12; $msg[6]=0xA4; $msg[7]=0x42
  $rng=[System.Security.Cryptography.RandomNumberGenerator]::Create(); $tx=New-Object byte[] 12; $rng.GetBytes($tx); [Array]::Copy($tx,0,$msg,8,12); $rng.Dispose()
  [void]$udp.Send($msg,$msg.Length,$endpoint)
  $remote = New-Object System.Net.IPEndPoint([System.Net.IPAddress]::Any,0)
  $resp = $udp.Receive([ref]$remote)
  if ($resp.Length -ge 20 -and $resp[0] -eq 0x01 -and $resp[1] -eq 0x01) { Write-Output "TURN_STUN_OK bytes=$($resp.Length)" } else { Write-Output "TURN_STUN_UNEXPECTED bytes=$($resp.Length)"; exit 1 }
} finally { $udp.Close() }
