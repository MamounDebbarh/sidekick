// GPL-3.0-only with an additional permission: see LICENSE-EXCEPTION.
// The few Windows calls Electron does not expose.
const koffi = require('koffi');
const u = koffi.load('user32.dll');
const GetForegroundWindow = u.func('intptr_t __stdcall GetForegroundWindow()');
const SetForegroundWindow = u.func('bool __stdcall SetForegroundWindow(intptr_t)');
const GetWindowDisplayAffinity = u.func('bool __stdcall GetWindowDisplayAffinity(intptr_t, _Out_ uint32_t*)');
const hwnd = (win) => win.getNativeWindowHandle().readBigInt64LE(0);
module.exports = {
  foreground: () => GetForegroundWindow(),
  focus: (h) => { if (h) SetForegroundWindow(h); },
  isExcludedFromCapture: (win) => { const o = [0]; return GetWindowDisplayAffinity(hwnd(win), o) && o[0] === 0x11; },
};
