"""Integrate the sand on a CUDA machine with PyTorch, NVRTC and Pillow.

From scripts/sand run python3 bake.py. The resulting RGB data is linear.
The live Three.js shader interprets R as diffuse sun response, G as slope
variance and B as the fine specular lobe.
"""
import ctypes as c
import glob
import json
from pathlib import Path
import sys
import time

from PIL import Image
import torch


def check(code):
    if code:
        raise RuntimeError(f"CUDA returned {code}")


def compile_kernel(device, filename="quartz.cu"):
    candidates = [lib for path in sys.path
                  for lib in glob.glob(f"{path}/nvidia/cuda_nvrtc/lib/libnvrtc.so*")]
    for name in candidates + ["libnvrtc.so.12", "libnvrtc.so.13", "libnvrtc.so"]:
        try:
            nv = c.CDLL(name)
            break
        except OSError:
            continue
    else:
        raise RuntimeError("CUDA toolkit with NVRTC required")
    source = Path(__file__).with_name(filename).read_bytes()
    program = c.c_void_p()
    check(nv.nvrtcCreateProgram(c.byref(program), source, filename.encode(), 0, None, None))
    arch = f"--gpu-architecture=compute_{device.major}{device.minor}".encode()
    opts = (c.c_char_p*3)(arch, b"--use_fast_math", b"--std=c++17")
    status = nv.nvrtcCompileProgram(program, len(opts), opts)
    size = c.c_size_t()
    if status:
        check(nv.nvrtcGetProgramLogSize(program, c.byref(size)))
        buf = c.create_string_buffer(size.value)
        check(nv.nvrtcGetProgramLog(program, buf))
        raise RuntimeError(buf.value.decode())
    check(nv.nvrtcGetPTXSize(program, c.byref(size)))
    ptx = c.create_string_buffer(size.value)
    check(nv.nvrtcGetPTX(program, ptx))
    check(nv.nvrtcDestroyProgram(c.byref(program)))
    return ptx


def bake():
    target = Path("baked")
    target.mkdir(exist_ok=True)
    device = torch.cuda.get_device_properties(0)
    print(device.name, flush=True)
    data = torch.empty((4096, 4096, 3), dtype=torch.uint8, device="cuda")
    cu = c.CDLL("libcuda.so.1")
    module, kernel = c.c_void_p(), c.c_void_p()
    check(cu.cuModuleLoadData(c.byref(module), compile_kernel(device)))
    check(cu.cuModuleGetFunction(c.byref(kernel), module, b"quartz"))
    pointer, row = c.c_void_p(data.data_ptr()), c.c_int()
    params = (c.c_void_p*2)(c.addressof(pointer), c.addressof(row))
    start = time.monotonic()
    stream = c.c_void_p(torch.cuda.current_stream().cuda_stream)
    for offset in range(0, 4096, 32):
        row.value = offset
        check(cu.cuLaunchKernel(kernel, 4096, 32, 1, 32, 8, 1, 0, stream, params, None))
        torch.cuda.synchronize()
        if not offset % 512:
            print(offset+32, "rows in", round(time.monotonic()-start, 2), "s", flush=True)
    elapsed = time.monotonic()-start
    rgb = data.cpu().numpy()
    result = dict(gpu=device.name, seconds=round(elapsed, 3), width=4096, rows=4096,
                  triangles=2*4096**2*256**2, mean=rgb.mean((0, 1)).tolist(),
                  std=rgb.std((0, 1)).tolist())
    print(result, flush=True)
    (target/"quartz.json").write_text(json.dumps(result, indent=2)+"\n")
    assert min(result["std"]) > 1
    Image.fromarray(rgb).save(target/"quartz.webp", quality=86, method=4)


if __name__ == "__main__":
    bake()
