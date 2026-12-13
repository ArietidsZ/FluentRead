"""Windows GPU Engine counters for the test Chrome GPU process only. No global power attribution."""
import ctypes as c
import json
import sys

pdh = c.WinDLL('pdh')
handle = c.c_void_p
query = handle()
counter = handle()

class Value(c.Structure):
    _fields_ = [('status', c.c_uint32), ('timestamp', c.c_uint64), ('first', c.c_int64),
                ('second', c.c_int64), ('multi', c.c_uint32)]

class Row(c.Structure):
    _fields_ = [('name', c.c_wchar_p), ('value', Value)]

def check(status):
    if status:
        raise OSError(hex(status & 0xffffffff))

check(pdh.PdhOpenQueryW(None, 0, c.byref(query)))
check(pdh.PdhAddEnglishCounterW(query, r'\GPU Engine(*)\Running Time', 0, c.byref(counter)))
try:
    for line in sys.stdin:
        pid = int(line)
        check(pdh.PdhCollectQueryData(query))
        size, count = c.c_uint32(), c.c_uint32()
        args = (counter, c.byref(size), c.byref(count))
        pdh.PdhGetRawCounterArrayW(*args, None)
        buf = c.create_string_buffer(size.value)
        check(pdh.PdhGetRawCounterArrayW(*args, buf))
        data = c.cast(buf, c.POINTER(Row))
        times = {}
        for item in data[:count.value]:
            if item.name.startswith(f'pid_{pid}_') and item.value.status in (0, 1):
                times[item.name.split('_eng_')[-1]] = item.value.first / 10000
        print(json.dumps(times), flush=True)
finally:
    pdh.PdhCloseQuery(query)
