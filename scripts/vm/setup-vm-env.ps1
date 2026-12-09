param(
  [switch]$InstallWindowsQemu
)
$ErrorActionPreference = 'Stop'

Write-Host "[LumaDock VM Setup] Checking virtualization without modifying BIOS or Hyper-V settings..." -ForegroundColor Cyan
$checkScript = Join-Path $PSScriptRoot 'check-vm-ready.ps1'
& $checkScript

if ($InstallWindowsQemu) {
  Write-Host ""
  Write-Host "[LumaDock VM Setup] Installing QEMU on Windows via winget (User/UAC prompt may appear)..." -ForegroundColor Cyan
  winget install --id SoftwareFreedomConservancy.QEMU -e --accept-package-agreements --accept-source-agreements
}

Write-Host ""
Write-Host "[LumaDock VM Setup] Installing QEMU + KVM + OVMF inside WSL2 Ubuntu (prompts for your Ubuntu sudo password)..." -ForegroundColor Cyan
$cmd = 'sudo apt-get update && sudo apt-get install -y qemu-system-x86 qemu-utils ovmf spice-vdagent mesa-utils && sudo usermod -aG kvm "$USER" && mkdir -p "$HOME/lumadock-vms" && echo "[OK] WSL2 KVM environment ready."'
wsl -e bash -lc $cmd
if ($LASTEXITCODE -ne 0) {
  Write-Warning "WSL2 setup was cancelled or returned exit code $LASTEXITCODE."
  exit $LASTEXITCODE
}

Write-Host ""
Write-Host "[LumaDock VM Setup] Done! Run 'wsl --shutdown' once so kvm group membership takes effect, then launch with:" -ForegroundColor Green
Write-Host "  wsl -e bash scripts/vm/launch-linux-vm.sh <path-to-iso-or-empty> [disk-name]" -ForegroundColor Gray
