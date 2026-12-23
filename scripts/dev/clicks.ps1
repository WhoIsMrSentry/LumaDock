# For the UI tests (Windows): does a window get your clicks? Before a click Windows asks the window under the mouse
# (WM_MOUSEACTIVATE), and the answers 2 and 4 mean: throw the click away. Asks the way Windows would, without a mouse.
param([long]$Window)
Add-Type @"
using System; using System.Text; using System.Runtime.InteropServices;
public class Clicks {
  public delegate bool Each(IntPtr h, IntPtr l);
  [DllImport("user32.dll")] static extern bool EnumChildWindows(IntPtr p, Each f, IntPtr l);
  [DllImport("user32.dll", CharSet = CharSet.Unicode)] static extern int GetClassName(IntPtr h, StringBuilder s, int n);
  [DllImport("user32.dll")] static extern int GetWindowLong(IntPtr h, int i);
  [DllImport("user32.dll")] static extern IntPtr SendMessage(IntPtr h, uint m, IntPtr w, IntPtr l);
  public static long Ask(IntPtr window) {
    IntPtr under = window; // the inner window of the page takes the mouse; when it is hidden, the outer one is asked
    EnumChildWindows(window, (h, l) => { var name = new StringBuilder(80); GetClassName(h, name, 80);
      if (name.ToString() == "Chrome_RenderWidgetHostHWND" && (GetWindowLong(h, -16) & 0x10000000) != 0) under = h; return true; }, IntPtr.Zero);
    return (long)SendMessage(under, 0x21, window, (IntPtr)0x02010001);
  }
}
"@
[Clicks]::Ask([IntPtr]$Window)
