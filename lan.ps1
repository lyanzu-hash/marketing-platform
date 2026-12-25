param([switch]$Stop)
$ErrorActionPreference='Stop'
$folder=Join-Path $PSScriptRoot '本地商家素材制作\商家营销助手'
$python=Join-Path $folder '.merchant-py312\Scripts\python.exe'
Set-Location -LiteralPath $folder
$ruleName='MerchantPilot-LAN-18770'
$baseName='TCP Query User{A40CAA74-E5D4-4C1A-AE57-397E14F880CD}C:\users\administrator\appdata\local\programs\python\python312\python.exe'
$base=Get-NetFirewallRule -Name $baseName
$ports=@('1-18769','18771-65535')
function Restore-MerchantLanFirewall {
    $existing=Get-NetFirewallRule -Name $ruleName -ErrorAction SilentlyContinue
    if($existing){
        if((($base | Get-NetFirewallPortFilter).LocalPort -join ',') -eq ($ports -join ',')){
            $base | Set-NetFirewallRule -LocalPort Any
        }
        $existing | Remove-NetFirewallRule
    }
}
if($Stop){
    Restore-MerchantLanFirewall
    if(Test-Path 'lan-data\accounts.sqlite3'){& $python -X utf8 -B trial_server.py stop --data-dir lan-data}
    return
}
$ip='192.168.91.205'
$addr=Get-NetIPAddress -IPAddress $ip -AddressFamily IPv4
if($addr.PrefixLength -ne 22){throw '局域网已变化，请重新确认共享范围'}
if(!(Get-NetTCPConnection -LocalPort 18771 -State Listen -ErrorAction SilentlyContinue)){
    $instance=Start-Process -WindowStyle Hidden -FilePath $python -ArgumentList "-X utf8 -B lan_server.py $ip/22" -WorkingDirectory $folder -PassThru
    for($i=0;$i -lt 20;$i++){
        Start-Sleep -Milliseconds 500
        if($instance.HasExited){throw '启动失败，请检查端口或数据目录'}
        if(Get-NetTCPConnection -LocalAddress $ip -LocalPort 18770 -State Listen -ErrorAction SilentlyContinue){break}
    }
}
$lan=Get-NetTCPConnection -LocalAddress $ip -LocalPort 18770 -State Listen
$local=Get-NetTCPConnection -LocalAddress 127.0.0.1 -LocalPort 18771 -State Listen
$proc=Get-CimInstance Win32_Process -Filter "ProcessId=$($lan.OwningProcess)"
if($local.OwningProcess -ne $lan.OwningProcess -or $proc.CommandLine -notlike "*lan_server.py $ip/22*"){throw '端口已占用'}
if($base.Action -ne 'Block' -or $base.Profile -ne 'Public' -or ($base | Get-NetFirewallApplicationFilter).Program -ne $proc.ExecutablePath){throw '防火墙配置已变更'}
if(!(Get-NetFirewallRule -Name $ruleName -ErrorAction SilentlyContinue)){
    if(($base | Get-NetFirewallPortFilter).LocalPort -ne 'Any'){throw '原端口范围已变更'}
    New-NetFirewallRule -Name $ruleName -DisplayName '商家助手 局域网 18770' -Direction Inbound -Action Allow -Protocol TCP -LocalPort 18770 -LocalAddress $ip -RemoteAddress '192.168.88.0/22' -InterfaceAlias $addr.InterfaceAlias -Program $proc.ExecutablePath -Profile Public -EdgeTraversalPolicy Block | Out-Null
    try {
        $base | Set-NetFirewallRule -LocalPort $ports
    } catch {
        Restore-MerchantLanFirewall
        throw
    }
}
Write-Output '管理员 http://127.0.0.1:18771/'
Write-Output '局域网 http://192.168.91.205:18770/'

