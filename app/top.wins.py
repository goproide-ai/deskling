# 정리하뇽 창이 맨 위 속성을 가졌는지, 보통 창보다 위에 있는지 본다. python app/top.wins.py 프로세스번호
import ctypes, sys, json, time, ctypes.wintypes as W
u = ctypes.windll.user32; pid = int(sys.argv[1]); order = []
u.GetWindowLongW.argtypes = [W.HWND, ctypes.c_int]; u.IsWindowVisible.argtypes = [W.HWND]
def each(h, _):
    t = ctypes.create_unicode_buffer(200); u.GetWindowTextW(W.HWND(h), t, 200); p = W.DWORD(); u.GetWindowThreadProcessId(W.HWND(h), ctypes.byref(p))
    if u.IsWindowVisible(h): order.append((p.value, t.value, bool(u.GetWindowLongW(h, -20) & 8)))
    return 1
if 'desk' in sys.argv: # 바탕화면을 누르면 탐색기가 하는 일. 바탕화면 창을 맨 아래로 다시 보낸다
    u.FindWindowW.restype = W.HWND; u.SetWindowPos.argtypes = [W.HWND, W.HWND] + [ctypes.c_int] * 4 + [W.UINT]
    u.SetWindowPos(u.FindWindowW('Progman', None), 1, 0, 0, 0, 0, 0x13); time.sleep(.4)
u.EnumWindows(ctypes.WINFUNCTYPE(ctypes.c_int, W.HWND, W.LPARAM)(each), 0)
at = next(i for i, w in enumerate(order) if w[0] == pid and w[1] == '정리하뇽'); plain = [i for i, w in enumerate(order) if not w[2] and w[0] != pid and w[1] not in ('', 'Program Manager')]
print(json.dumps({'top': order[at][2], 'above': all(at < i for i in plain), 'below': all(at > i for i in plain), 'plain': len(plain)}))
