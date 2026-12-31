Add-Type @'
using System;
using System.Text;
using System.Runtime.InteropServices;
public class WinMove {
  [DllImport("user32.dll")] public static extern bool EnumWindows(EnumWindowsProc cb, IntPtr l);
  public delegate bool EnumWindowsProc(IntPtr h, IntPtr l);
  [DllImport("user32.dll")] public static extern int GetWindowText(IntPtr h, StringBuilder s, int n);
  [DllImport("user32.dll")] public static extern bool SetWindowPos(IntPtr h, IntPtr a, int x, int y, int cx, int cy, uint f);
  [DllImport("user32.dll")] public static extern bool IsWindowVisible(IntPtr h);
  public static string Found = "";
  public static void Move() {
    EnumWindows((h, l) => {
      if (!IsWindowVisible(h)) return true;
      var sb = new StringBuilder(256);
      GetWindowText(h, sb, 256);
      var t = sb.ToString();
      if (t.Contains("Notepad DL")) {
        SetWindowPos(h, IntPtr.Zero, 100, 100, 1400, 900, 0x0040);
        Found += t + "; ";
      }
      return true;
    }, IntPtr.Zero);
  }
}
'@
[WinMove]::Move()
Write-Output ("MOVED: " + [WinMove]::Found)
