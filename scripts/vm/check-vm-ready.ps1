param(
  [switch]$Json
)
$ErrorActionPreference = 'SilentlyContinue'

$cs = Get-CimInstance Win32_ComputerSystem
$cpu = Get-CimInstance Win32_Processor
$dg = Get-CimInstance -ClassName Win32_DeviceGuard -Namespace root\Microsoft\Windows\DeviceGuard -ErrorAction SilentlyContinue
$os = Get-CimInstance Win32_OperatingSystem

$qemuWin = Get-Command qemu-system-x86_64 -ErrorAction SilentlyContinue
if (-not $qemuWin -and (Test-Path 'C:\Program Files\qemu\qemu-system-x86_64.exe')) {
  $qemuWin = @{ Source = 'C:\Program Files\qemu\qemu-system-x86_64.exe' }
}
$vboxWin = Get-Command VBoxManage -ErrorAction SilentlyContinue
if (-not $vboxWin -and (Test-Path 'C:\Program Files\Oracle\VirtualBox\VBoxManage.exe')) {
  $vboxWin = @{ Source = 'C:\Program Files\Oracle\VirtualBox\VBoxManage.exe' }
}

$wslScript = @'
test -e /dev/kvm && echo KVM=1 || echo KVM=0
grep -q -m1 vmx /proc/cpuinfo && echo VMX=1 || echo VMX=0
command -v qemu-system-x86_64 >/dev/null && echo QEMU=1 || echo QEMU=0
([ -f /usr/share/OVMF/OVMF_CODE.fd ] || [ -f /usr/share/OVMF/OVMF_CODE_4M.fd ] || [ -f /usr/share/ovmf/OVMF.fd ]) && echo OVMF=1 || echo OVMF=0
test -d /mnt/wslg/.X11-unix && echo WSLG=1 || echo WSLG=0
'@
$wslB64 = [Convert]::ToBase64String([Text.Encoding]::UTF8.GetBytes(($wslScript -replace "`r`n", "`n")))
$wslRaw = (wsl -e bash -lc "echo $wslB64 | base64 -d | bash" 2>&1) -join "`n"
$wslMap = @{}
foreach ($part in ($wslRaw -split '[\r\n;]+')) {
  if ($part -match '^(KVM|VMX|QEMU|OVMF|WSLG)=(0|1)$') {
    $wslMap[$matches[1]] = ($matches[2] -eq '1')
  }
}

$report = [ordered]@{
  os = $os.Caption
  cpu = $cpu.Name
  hypervisorPresent = [bool]$cs.HypervisorPresent
  vbsRunning = ($dg.VirtualizationBasedSecurityStatus -eq 2)
  hvciRunning = ($dg.SecurityServicesRunning -contains 2)
  windows = [ordered]@{
    qemuInstalled = [bool]$qemuWin
    qemuPath = $qemuWin.Source
    virtualBoxInstalled = [bool]$vboxWin
    virtualBoxPath = $vboxWin.Source
  }
  wsl2 = [ordered]@{
    kvmDevicePresent = [bool]$wslMap['KVM']
    vmxNestedEnabled = [bool]$wslMap['VMX']
    qemuInstalled = [bool]$wslMap['QEMU']
    ovmfInstalled = [bool]$wslMap['OVMF']
    wslgDisplayReady = [bool]$wslMap['WSLG']
  }
  recommendation = if ($wslMap['KVM'] -and $wslMap['VMX']) {
    'WSL2 nested /dev/kvm (VT-x) is active without changing BIOS or Hyper-V settings.'
  } else {
    'Use QEMU or enable WSL2 KVM.'
  }
}

if ($Json) {
  $report | ConvertTo-Json -Depth 4
  exit 0
}

Write-Host "=== LumaDock VM Preflight ===" -ForegroundColor Cyan
Write-Host ("OS                 : {0}" -f $report.os)
Write-Host ("CPU                : {0}" -f $report.cpu)
Write-Host ("Windows Hypervisor : {0} (VBS={1}, HVCI={2})" -f $report.hypervisorPresent, $report.vbsRunning, $report.hvciRunning)
Write-Host ("Windows QEMU       : {0}" -f $(if ($report.windows.qemuInstalled) { $report.windows.qemuPath } else { 'Not installed' }))
Write-Host ("Windows VirtualBox : {0}" -f $(if ($report.windows.virtualBoxInstalled) { $report.windows.virtualBoxPath } else { 'Not installed' }))
Write-Host ("WSL2 /dev/kvm      : {0} (vmx={1}, WSLg={2})" -f $report.wsl2.kvmDevicePresent, $report.wsl2.vmxNestedEnabled, $report.wsl2.wslgDisplayReady)
Write-Host ("WSL2 QEMU / OVMF   : qemu={0}, ovmf={1}" -f $report.wsl2.qemuInstalled, $report.wsl2.ovmfInstalled)
Write-Host ""
Write-Host $report.recommendation -ForegroundColor Green
if (-not $report.wsl2.qemuInstalled) {
  Write-Host "Next: run .\scripts\vm\setup-vm-env.ps1 to install WSL2 QEMU/KVM (or add -InstallWindowsQemu)." -ForegroundColor Yellow
}
