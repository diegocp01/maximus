"""Bake periodic tangent normals, microsurface visibility and roughness on CUDA.

Input is a sequence of four packed RGB swatches. Only the resulting two
linear RGB atlases are needed by the material shaders.
"""
from math import cos, pi, sin
from pathlib import Path
import torch

N = 1024
device = torch.device("cuda")
k = torch.fft.fftfreq(N, device=device)
r2 = k[:, None] ** 2 + k[None, :] ** 2
laplace = 2 * (torch.cos(2*pi*k[:, None]) + torch.cos(2*pi*k[None, :]) - 2)
laplace[0, 0] = 1
out = Path("baked")
out.mkdir(exist_ok=True)
print(torch.cuda.get_device_name(), flush=True)


def periodic(x):
    # Subtract the smooth Poisson solution of the boundary discontinuity.
    jump = torch.zeros_like(x)
    jump[:, 0] = x[:, -1] - x[:, 0]
    jump[:, -1] = -jump[:, 0]
    jump[:, :, 0] += x[:, :, -1] - x[:, :, 0]
    jump[:, :, -1] += x[:, :, 0] - x[:, :, -1]
    correction = torch.fft.fft2(jump) / laplace
    correction[:, 0, 0] = 0
    return x - torch.fft.ifft2(correction).real


def blur(x, sigma):
    return torch.fft.ifft2(torch.fft.fft2(x) * torch.exp((-2*pi*pi*sigma*sigma)*r2)).real


def channel(vals):
    return torch.tensor(vals, device=device)[:, None, None]


def field(name):
    raw = torch.from_file(name+".rgb",dtype=torch.uint8,size=N*N*3)
    return raw.to(device).view(N,N,3).permute(2,0,1).float()/255


with torch.no_grad():
    raw = torch.stack([field(n) for n in ("skin","cloth","leather","bronze")])
    signal = periodic((raw.clamp_min(.04).log()*2.2).reshape(12,N,N)).view(4,3,N,N)
    # Separate dye and large-scale pigmentation from the raised grain.
    luma = (signal * channel([.26, .62, .12])).sum(1)
    pigment = signal - signal.mean((2,3),keepdim=True)
    pigment = pigment * channel([1.12,.55,.44,.40])[:,None]
    macro = blur(luma, 17)
    grain = blur(luma,.54) - macro
    grain = torch.tanh(grain / (2.2*grain.std((1,2),keepdim=True)))
    relief = grain + .35 * blur(grain, 2)
    # The height field is in texel units. Normalize to the RMS slope for
    # each surface, keeping the pores shallower than the crossing yarns.
    def gradient(axis):
        return .5*(relief.roll(1,axis)-relief.roll(-1,axis))
    dx, dy = gradient(2), gradient(1)
    rms = torch.sqrt((dx.square()+dy.square()).mean((1,2),keepdim=True))
    scale = channel([.24,.55,.37,.20])/rms.clamp_min(.001)
    relief *= scale
    dx *= scale
    dy *= scale
    # Integrate cosine-weighted blocked sky over the measured horizon.
    shadow = torch.zeros_like(relief)
    for j in range(64):
        phi = j*pi/32
        horizon = torch.zeros_like(relief)
        for step in [1,2,3,4,5,6,7,8,9,10,12,14,16,19,22,26,31,37,44,52,64,80]:
            x, y = round(step*cos(phi)), round(step*sin(phi))
            slope = (relief.roll((x,y),(2,1))-relief)/(x*x+y*y)**.5
            horizon = torch.maximum(horizon, slope)
        shadow += horizon.square()/(1+horizon.square())/64
    # Lower the diffuse gain in cavities, never tint or recolor the
    # original costume. Preserve a little diffuse fiber and pore contrast.
    diffuse = torch.exp(.51*pigment.clamp(-1.7,1.32))
    diffuse *= (1-shadow*.81)[:,None]
    diffuse = diffuse / (2*diffuse.mean((2,3),keepdim=True))
    norm = torch.sqrt(1 + dx.square()+dy.square())
    roughness = channel([.55,.81,.60,.42]) - grain*channel([.12,.085,.18,.19]) + shadow*.17
    details = torch.stack([.5+.5*dx/norm,.5+.5*dy/norm,roughness],1)
    for name,data in [("albedo",diffuse),("detail",details)]:
        print(name, data.mean((2,3)), data.std((2,3)), flush=True)
        assert torch.isfinite(data).all()
        atlas=data.view(2,2,3,N,N).permute(0,3,1,4,2).reshape(N*2,N*2,3)
        (atlas.clamp(0,1)*255).round().byte().cpu().numpy().tofile(out/(name+".rgb"))
