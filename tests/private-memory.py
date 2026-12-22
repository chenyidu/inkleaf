"""Read Windows x64 PROCESS_MEMORY_COUNTERS_EX2 for the test instance only."""
import ctypes as c
import json
import sys

kernel = c.WinDLL("kernel32", use_last_error=True)
kernel.OpenProcess.restype = c.c_void_p


def counters(pid):
    handle = c.c_void_p(kernel.OpenProcess(0x410, 0, pid))
    if not handle:
        raise c.WinError(c.get_last_error())
    try:
        # cb and PageFaultCount share the first slot, then 11 SIZE_T fields.
        values = (c.c_uint64 * 12)()
        values[0] = c.sizeof(values)
        if not kernel.K32GetProcessMemoryInfo(handle, c.byref(values), c.sizeof(values)):
            raise c.WinError(c.get_last_error())
        if not values[10]:
            raise RuntimeError("PrivateWorkingSetSize unavailable on this Windows build")
        return [values[10], values[9], values[2]]
    finally:
        kernel.CloseHandle(handle)


for line in sys.stdin:
    print(json.dumps([counters(pid) for pid in json.loads(line)]), flush=True)
