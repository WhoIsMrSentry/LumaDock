# Puts the computer to sleep. With -Check it only says which kind of sleep this computer has ("modern", "classic" or "none").
param([switch]$Check)
$ErrorActionPreference = 'Stop'
Add-Type -TypeDefinition @'
using System;
using System.Runtime.InteropServices;
namespace LumaDock {
  public static class Sleep {
    [DllImport("powrprof.dll", SetLastError = true)] [return: MarshalAs(UnmanagedType.U1)] static extern bool GetPwrCapabilities([Out] byte[] capabilities);
    [DllImport("powrprof.dll", SetLastError = true)] [return: MarshalAs(UnmanagedType.U1)] static extern bool SetSuspendState([MarshalAs(UnmanagedType.U1)] bool hibernate, [MarshalAs(UnmanagedType.U1)] bool force, [MarshalAs(UnmanagedType.U1)] bool noWakeEvents);
    [DllImport("user32.dll")] static extern IntPtr SendMessageTimeout(IntPtr window, uint message, IntPtr w, IntPtr l, uint flags, uint milliseconds, out IntPtr result);
    // SYSTEM_POWER_CAPABILITIES: byte 3-5 = S1-S3, byte 20 = AoAc ("modern standby")
    public static string Kind() {
      var c = new byte[76];
      if (!GetPwrCapabilities(c)) return "none";
      return c[20] != 0 ? "modern" : c[3] != 0 || c[4] != 0 || c[5] != 0 ? "classic" : "none";
    }
    public static string Now() {
      string kind = Kind();
      if (kind != "modern" && SetSuspendState(false, false, false)) return "asleep";
      // Modern standby begins when the screen goes dark (there is no other call for it).
      IntPtr result; SendMessageTimeout(new IntPtr(0xffff), 0x0112, new IntPtr(0xF170), new IntPtr(2), 2, 1000, out result);
      return "dark";
    }
  }
}
'@
if ($Check) { [LumaDock.Sleep]::Kind() } else { [LumaDock.Sleep]::Now() }
