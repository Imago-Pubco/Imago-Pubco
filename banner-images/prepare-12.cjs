const {execFileSync}=require('child_process');const fs=require('fs');
const W=2000,H=667,N=W*H;
const raw=execFileSync('ffmpeg',['-v','error','-i',__dirname+'/12.webp','-f','rawvideo','-pix_fmt','rgb24','-'],{maxBuffer:1e9});
const P=Float32Array.from(raw);
const clamp=(v,a,b)=>Math.max(a,Math.min(b,v)), ss=t=>{t=clamp(t,0,1);return t*t*(3-2*t)};
// --- masks
const mask=new Uint8Array(N);
const poly=(pts,grow)=>{for(let y=0;y<H;y++)for(let x=0;x<W;x++){let ins=false,dm=1e9;for(let i=0,j=pts.length-1;i<pts.length;j=i++){const [xi,yi]=pts[i],[xj,yj]=pts[j];if((yi>y)!==(yj>y)&&x<(xj-xi)*(y-yi)/(yj-yi)+xi)ins=!ins;const dx=xj-xi,dy=yj-yi,t=clamp(((x-xi)*dx+(y-yi)*dy)/(dx*dx+dy*dy),0,1);dm=Math.min(dm,Math.hypot(x-xi-t*dx,y-yi-t*dy))}if(ins||dm<grow)mask[y*W+x]=1}};
const L=[[[1293,122],[1462,157],[1575,255],[1582,405],[1383,296]],[[1447,350],[1569,416],[1503,452],[1395,384]],[[1395,402],[1492,464],[1455,510]]];
for(const p of L){poly(p,12);poly(p.map(([x,y])=>[3189-x,y]),12)}
const lum=new Float32Array(N);for(let i=0;i<N;i++)lum[i]=.3*P[3*i]+.59*P[3*i+1]+.11*P[3*i+2];
const mm=(src,r,f)=>{const t=new Float32Array(N),o=new Float32Array(N);for(let y=0;y<H;y++)for(let x=0;x<W;x++){let m=src[y*W+x];for(let k=-r;k<=r;k++){const q=x+k;if(q>=0&&q<W)m=f(m,src[y*W+q])}t[y*W+x]=m}for(let y=0;y<H;y++)for(let x=0;x<W;x++){let m=t[y*W+x];for(let k=-r;k<=r;k++){const q=y+k;if(q>=0&&q<H)m=f(m,t[q*W+x])}o[y*W+x]=m}return o};
const open=mm(mm(lum,13,Math.min),13,Math.max);
const spots=[[855,35,18],[982,38,18],[943,295,20],[766,12,14],[1735,17,14],[1776,30,12],[1918,45,16],[1908,115,14]];
const speck=new Float32Array(N);
for(let y=0;y<508;y++)for(let x=0;x<W;x++){const i=y*W+x;const ok=x<800||spots.some(([a,b,r])=>Math.hypot(x-a,y-b)<r);if(ok&&lum[i]-open[i]>4&&P[3*i]<P[3*i+2]*1.2+4)speck[i]=1}
const grown=mm(speck,5,Math.max);for(let i=0;i<N;i++)if(grown[i])mask[i]=1;
// --- fill from the surroundings (membrane), a hint of grain against banding
const idx=[];for(let i=0;i<N;i++)if(mask[i])idx.push(i);
for(const i of idx){for(let c=0;c<3;c++)P[3*i+c]=[8,14,26][c]}
for(let it=0;it<1500;it++)for(const i of idx){const x=i%W,y=(i/W)|0;const l=x?i-1:i,r=x<W-1?i+1:i,u=y?i-W:i,d=y<H-1?i+W:i;for(let c=0;c<3;c++){const v=(P[3*l+c]+P[3*r+c]+P[3*u+c]+P[3*d+c])/4;P[3*i+c]+=1.93*(v-P[3*i+c])}}
for(const i of idx){const n=(Math.random()-.5)*2.2;for(let c=0;c<3;c++)P[3*i+c]+=n}
// --- canvas: the whole picture as it is (y0, OH, OW, GAP can crop, extend or widen it)
const y0=0,OH=667,OW=2700,A=1400,B=1750,GAP=0,EXT=OW-W-GAP,R=470;
const toSrc=u=>{if(u<=A)return u;if(u>=B+GAP)return u-GAP;const t=(u-A)/(B-A+GAP);return A+(B-A)*t};
const O=new Float32Array(OW*OH*3);
for(let y=0;y<OH;y++)for(let x=0;x<OW;x++){let sx=x-EXT;if(sx<0){let m=(-sx)%(2*R);sx=m<R?m:2*R-m}else sx=toSrc(sx);const s0=Math.min(W-1,Math.floor(sx)),s1=Math.min(W-1,s0+1),t=sx-s0,o=(y*OW+x)*3;for(let c=0;c<3;c++)O[o+c]=P[((y+y0)*W+s0)*3+c]*(1-t)+P[((y+y0)*W+s1)*3+c]*t}
// --- lights: [x, y, glow radius]
const LIGHTS=[[1358,60,58],[1043,148,62],[1147,240,62],[1271,280,40],[1246,374,62],[1334,463,58],[1409,536,42],[1754,530,56],[1870,345,44],[1929,297,50],[1942,180,34],[1030,525,40],[777,518,44],[903,460,34],[817,445,34],[740,469,28],[613,459,28],[558,484,28],[691,500,28],[560,382,28],[708,371,28],[872,403,24]];
const base=Float32Array.from(O),G=[0,1,2].map(()=>Buffer.alloc(OW*OH*4));
LIGHTS.forEach(([lx,ly,r],n)=>{const cx=lx+EXT+(lx>=B?GAP:0),cy=ly-y0,g=G[n%3];for(let y=Math.max(0,cy-r|0);y<Math.min(OH,cy+r+1);y++)for(let x=cx-r|0;x<Math.min(OW,cx+r+1);x++){const w=ss(1.25*(1-Math.hypot(x-cx,y-cy)/r));if(w<=0)continue;const o=y*OW+x;const k=1-.8*w;for(let c=0;c<3;c++){base[3*o+c]*=c===0?k*(1+.12*w):k;g[4*o+c]=clamp(O[3*o+c],0,255)}g[4*o+3]=Math.max(g[4*o+3],Math.round(255*Math.min(1,w*1.7)))}});
const enc=(buf,fmt,out,q)=>execFileSync('ffmpeg',['-v','error','-y','-f','rawvideo','-pix_fmt',fmt,'-s',`${OW}x${OH}`,'-i','-','-c:v','libwebp','-quality',String(q),'-compression_level','6',out],{input:buf,maxBuffer:1e9});
const to8=f=>Buffer.from(Uint8ClampedArray.from(f));
const D='C:/GitHub/IMAGO/src/pages/dashboard/banner/backgrounds/';
enc(to8(base),'rgb24',D+'12.webp',86);G.forEach((g,i)=>enc(g,'rgba',D+`12-light-${i+1}.webp`,84));
for(const f of fs.readdirSync(D))console.log(f,(fs.statSync(D+f).size/1024|0)+' KB');
