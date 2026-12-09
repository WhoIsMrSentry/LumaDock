#!/usr/bin/env bash
set -euo pipefail

ISO_PATH="${1:-}"
VM_NAME="${2:-lumadock-linux}"
VM_DIR="$HOME/lumadock-vms"
DISK_IMG="$VM_DIR/${VM_NAME}.qcow2"
mkdir -p "$VM_DIR"

if ! command -v qemu-system-x86_64 >/dev/null 2>&1; then
  echo "[LumaDock VM] qemu-system-x86_64 not installed in WSL2. Run: powershell -File scripts/vm/setup-vm-env.ps1" >&2
  exit 1
fi

if [ ! -f "$DISK_IMG" ]; then
  echo "[LumaDock VM] Creating 40G qcow2 disk: $DISK_IMG"
  qemu-img create -f qcow2 "$DISK_IMG" 40G
fi

OVMF_CODE=""
for cand in \
  /usr/share/OVMF/OVMF_CODE_4M.fd \
  /usr/share/OVMF/OVMF_CODE.fd \
  /usr/share/ovmf/OVMF.fd; do
  if [ -f "$cand" ]; then
    OVMF_CODE="$cand"
    break
  fi
done

ACCEL_ARGS=(-accel tcg,thread=multi -cpu max)
if [ -r /dev/kvm ] && [ -w /dev/kvm ]; then
  ACCEL_ARGS=(-enable-kvm -cpu host)
  echo "[LumaDock VM] Hardware nested VT-x KVM active (/dev/kvm)"
else
  echo "[LumaDock VM] /dev/kvm not writable yet — falling back to multi-threaded TCG (tip: add user to kvm group and restart WSL)"
fi

ROOT_DIR="$(cd "$(dirname "$0")/../.." && pwd)"
ARGS=(
  -name "$VM_NAME"
  -machine q35
  "${ACCEL_ARGS[@]}"
  -smp 4
  -m 6144
  -drive "file=$DISK_IMG,if=virtio,format=qcow2"
  -netdev user,id=net0,hostfwd=tcp::2222-:22
  -device virtio-net-pci,netdev=net0
  -device virtio-vga-gl
  -display "gtk,gl=on"
  -usb -device usb-tablet
  -virtfs "local,path=$ROOT_DIR,mount_tag=lumadock,security_model=mapped-xattr,id=fsdev0"
)

if [ -n "$OVMF_CODE" ]; then
  ARGS+=(-drive "if=pflash,format=raw,readonly=on,file=$OVMF_CODE")
fi

if [ -n "$ISO_PATH" ]; then
  if [ ! -f "$ISO_PATH" ]; then
    echo "[LumaDock VM] ISO not found: $ISO_PATH" >&2
    exit 1
  fi
  ARGS+=(-cdrom "$ISO_PATH" -boot d)
fi

export DISPLAY="${DISPLAY:-:0}"
exec qemu-system-x86_64 "${ARGS[@]}"
