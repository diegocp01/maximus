// Short-range visibility on the undeformed part. A 64^3 grid bins triangle
// bounds. Each ray traverses voxels but tests the actual surface for hits.
constexpr int side=64, cap=1<<22;
struct V { float x,y,z; };
__device__ V operator+(V a,V b){return {a.x+b.x,a.y+b.y,a.z+b.z};}
__device__ V operator-(V a,V b){return {a.x-b.x,a.y-b.y,a.z-b.z};}
__device__ V operator*(V a,float f){return {a.x*f,a.y*f,a.z*f};}
__device__ float dot(V a,V b){return a.x*b.x+a.y*b.y+a.z*b.z;}
__device__ V cross(V a,V b){return {a.y*b.z-a.z*b.y,a.z*b.x-a.x*b.z,a.x*b.y-a.y*b.x};}
struct Face {int a,b,c;};
struct Link {int tri,next;};
__device__ int cell(int x,int y,int z){return (z*side+y)*side+x;}
__device__ int low(float a,float b,float c){return (int)fminf(a,fminf(b,c));}
__device__ int high(float a,float b,float c){return (int)fmaxf(a,fmaxf(b,c));}
extern "C" __global__ void index_faces(int count,const V* p,const Face* faces,int* grid,Link* nodes,int* size){
    int i=blockIdx.x*blockDim.x+threadIdx.x;
    if(i>=count)return;
    Face t=faces[i];
    V a=p[t.a],b=p[t.b],c=p[t.c];
    for(int z=low(a.z,b.z,c.z);z<=high(a.z,b.z,c.z);z++)
    for(int y=low(a.y,b.y,c.y);y<=high(a.y,b.y,c.y);y++)
    for(int x=low(a.x,b.x,c.x);x<=high(a.x,b.x,c.x);x++){
        int id=atomicAdd(size,1);
        if(id<cap) nodes[id]={i,atomicExch(grid+cell(x,y,z),id)};
    }
}
__device__ float cast(V o,V d,const V* p,const Face* faces,const int* grid,const Link* nodes,float reach){
    int x=int(o.x),y=int(o.y),z=int(o.z);
    int sx=d.x<0?-1:1,sy=d.y<0?-1:1,sz=d.z<0?-1:1;
    float dx=1.f/(fabsf(d.x)+1.e-12f), dy=1.f/(fabsf(d.y)+1.e-12f),dz=1.f/(fabsf(d.z)+1.e-12f);
    float X=fabsf(x+(sx>0)-o.x)*dx,Y=fabsf(y+(sy>0)-o.y)*dy,Z=fabsf(z+(sz>0)-o.z)*dz;
    float hit=reach;
    while(unsigned(x|y|z)<side){
        for(int j=grid[cell(x,y,z)];j!=-1;j=nodes[j].next){
            Face f=faces[nodes[j].tri];
            V a=p[f.a],b=p[f.b]-a,c=p[f.c]-a,r=cross(d,c),s=o-a;
            float det=dot(b,r);
            if(fabsf(det)<1.e-7f)continue;
            float u=dot(s,r)/det;
            if(u<0||u>1)continue;
            V q=cross(s,b);
            float v=dot(d,q)/det;
            if(v<0||u+v>1)continue;
            float t=dot(c,q)/det;
            if(t>.002f)hit=fminf(t,hit);
        }
        if(hit<=fminf(X,fminf(Y,Z)))break;
        if(X<=Y&&X<=Z){x+=sx;X+=dx;}
        else if(Y<=Z){y+=sy;Y+=dy;}
        else{z+=sz;Z+=dz;}
    }
    return fminf(1.f,hit/reach);
}
// Body lathe sections and hand-sewn trims can have opposite winding.
// Compare both hemispheres before selecting the one exposed to the sky.
extern "C" __global__ void gather(const V* p,const V* normal,const Face* faces,const int* grid,const Link* nodes,
                                  float reach,float bias,float* result){
    int i=blockIdx.x,k=threadIdx.x;
    V n=normal[i];
    float top=0,bottom=0;
    constexpr int samples=1024;
    for(int j=k;j<samples;j+=128){
        float z=2.f*(j+.5f)/samples-1.f,a=2.39996323f*j,r=sqrtf(1.f-z*z);
        V d={cosf(a)*r,sinf(a)*r,z};
        float w=dot(n,d);
        float distance=cast(p[i]+n*copysignf(bias,w),d,p,faces,grid,nodes,reach);
        float occlusion=(1.f-distance)*(1.f-distance);
        if(w>0)top+=w*occlusion;else bottom-=w*occlusion;
    }
    __shared__ float sides[2][128];
    sides[0][k]=top;sides[1][k]=bottom;
    __syncthreads();
    for(int s=64;s>0;s>>=1){
        if(k<s){sides[0][k]+=sides[0][k+s];sides[1][k]+=sides[1][k+s];}
        __syncthreads();
    }
    if(k==0) result[i]=4.f/samples*fminf(sides[0][0],sides[1][0]);
}
