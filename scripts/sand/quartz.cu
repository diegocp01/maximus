// One block per output texel. A tile spans 4.096 m and wraps at all
// octaves. Units for height and horizontal steps are 1/256 millimetre.
// Only the projected moments survive. No vertex or index arrays.
__device__ unsigned bits(unsigned x, unsigned y) {
    unsigned h = x * 0x9e3779b9u ^ y * 0x85ebca6bu;
    h = (h ^ (h >> 16)) * 0x7feb352du;
    return h ^ (h >> 15);
}

constexpr int SIDE = 1 << 20;
__device__ float unit(unsigned h) {
    return (float)(h & 65535u) * (1.f/65536.f);
}

// Coarse ripples and tracks are shared by all microfacets in one footprint.
__device__ float field(int x, int y, int width) {
    int i = x / width, j = y / width, mask = SIDE/width-1;
    float u = (x % width) / (float)width, v = (y % width) / (float)width;
    u = u*u*(3.f-2.f*u);
    v = v*v*(3.f-2.f*v);
    float a = unit(bits(i & mask, j & mask));
    float b = unit(bits((i+1) & mask, j & mask));
    float c = unit(bits(i & mask, (j+1) & mask));
    float d = unit(bits((i+1) & mask, (j+1) & mask));
    return (a+u*(b-a))*(1.f-v)+(c+u*(d-c))*v;
}

__device__ float bed(int x, int y) {
    return 2350.f*field(x,y,16384) + 610.f*field(x,y,4096)
        + 225.f*field(x,y,1024) + 76.f*field(x,y,512);
}

// Irregular domes of chipped quartz, coarse grit, and fine mineral flecks.
// Shear the two lattices in opposite directions to avoid parallel joins.
template<int B>
__device__ float grain(int x, int y) {
    constexpr int mask = (1 << B) - 1;
    unsigned h = bits((x & (SIDE-1)) >> B, (y & (SIDE-1)) >> B);
    float u = ((x & mask) * (2.f/(1<<B))) - .7f - .6f*unit(h);
    float v = ((y & mask) * (2.f/(1<<B))) - .7f - .6f*unit(h>>16);
    float z = fmaxf(0.f, .46f - u*u - v*v);
    return z * (.52f + unit(h>>8));
}

__device__ float relief(int x, int y) {
    return 146.f*grain<9>(x+y,y) + 29.f*grain<6>(x,y-x)
        + 5.f*grain<4>(x+y,y) + .49f*unit(bits(x & (SIDE-1), y & (SIDE-1)));
}

// Triangle edges have unit horizontal projection, so the cross product is
// (-dx, -dy, 1). Accumulate the diffuse response to grazing sun, slope
// variance and the narrow half-vector lobe of polished mica separately.
__device__ void shade(float dx, float dy, float &sun, float &slope, float &mica) {
    float nz = rsqrtf(1.f + dx*dx + dy*dy);
    float lit = fmaxf(0.f, (.664f + .529f*(dx+dy))*nz);
    float spec = fmaxf(0.f, (.861f+.49f*dx-.136f*dy)*nz);
    spec *= spec;
    spec *= spec;
    spec *= spec;
    spec *= spec;
    sun += lit;
    slope += 1.f - nz;
    mica += spec*spec;
}

extern "C" __global__ void quartz(unsigned char *out, int row) {
    int x0 = blockIdx.x*256, y0 = (blockIdx.y + row)*256;
    int lane = threadIdx.x, warp = threadIdx.y;
    int tid = warp*32 + lane;
    __shared__ float bases[4];
    if (tid < 4) bases[tid] = bed(x0+(tid&1)*256, y0+(tid>>1)*256);
    __syncthreads();
    float sun = 0.f, slope = 0.f, mica = 0.f;
    float dx = (bases[1]+bases[3]-bases[0]-bases[2]) * (1.f/512.f);
    float dy = (bases[2]+bases[3]-bases[0]-bases[1]) * (1.f/512.f);
    for (int i=lane; i<256; i+=32) {
        int x=x0+i, y=y0+warp*32;
        float a = relief(x,y), b = relief(x+1,y);
        #pragma unroll 2
        for (int j=1; j<=32; ++j) {
            float c = relief(x,y+j), d = relief(x+1,y+j);
            shade(dx+b-a, dy+c-a, sun, slope, mica);
            shade(dx+d-c, dy+d-b, sun, slope, mica);
            a=c; b=d;
        }
    }
    __shared__ float bins[3][8];
    for (int k=16; k; k>>=1) {
        sun += __shfl_down_sync(0xffffffff, sun, k);
        slope += __shfl_down_sync(0xffffffff, slope, k);
        mica += __shfl_down_sync(0xffffffff, mica, k);
    }
    if (!lane) {
        bins[0][warp]=sun;
        bins[1][warp]=slope;
        bins[2][warp]=mica;
    }
    __syncthreads();
    if (!tid) {
        sun=0; slope=0; mica=0;
        for (int i=0;i<8;++i) {
            sun+=bins[0][i]; slope+=bins[1][i]; mica+=bins[2][i];
        }
        constexpr float inv = 1.f / (2*256*256);
        int at = 3*((blockIdx.y+row)*4096+blockIdx.x);
        out[at]   = (unsigned char)(255.f*__saturatef((sun*inv-.48f)*3.f+.25f));
        out[at+1] = (unsigned char)(255.f*__saturatef((slope*inv-.07f)*4.8f));
        out[at+2] = (unsigned char)(255.f*__saturatef(mica*inv*7.f));
    }
}
