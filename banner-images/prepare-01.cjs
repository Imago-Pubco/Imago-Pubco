// January: takes the painted logo and still snowflakes out of 01.webp, and makes the shimmer layers.
const {execFileSync}=require('child_process');
const W=2000,H=667,N=W*H;
const P=Float32Array.from(execFileSync('ffmpeg',['-v','error','-i',__dirname+'/01.webp','-f','rawvideo','-pix_fmt','rgb24','-'],{maxBuffer:1e9}));
const clamp=(v,a,b)=>Math.max(a,Math.min(b,v)),ss=t=>{t=clamp(t,0,1);return t*t*(3-2*t)};
const lumOf=()=>{const l=new Float32Array(N);for(let i=0;i<N;i++)l[i]=.3*P[3*i]+.59*P[3*i+1]+.11*P[3*i+2];return l};
const mask=new Uint8Array(N);
const poly=(pts,g)=>{const xs=pts.map(p=>p[0]),ys=pts.map(p=>p[1]);for(let y=Math.max(0,Math.min(...ys)-g);y<=Math.min(H-1,Math.max(...ys)+g);y++)for(let x=Math.min(...xs)-g;x<=Math.min(W-1,Math.max(...xs)+g);x++){let ins=false,dm=1e9;for(let i=0,j=pts.length-1;i<pts.length;j=i++){const [xi,yi]=pts[i],[xj,yj]=pts[j];if((yi>y)!==(yj>y)&&x<(xj-xi)*(y-yi)/(yj-yi)+xi)ins=!ins;const dx=xj-xi,dy=yj-yi,t=clamp(((x-xi)*dx+(y-yi)*dy)/(dx*dx+dy*dy),0,1);dm=Math.min(dm,Math.hypot(x-xi-t*dx,y-yi-t*dy))}if(ins||dm<g)mask[y*W+x]=1}};
for(const p of [[[1293,118],[1466,155],[1579,255],[1586,408],[1384,295]],[[1452,349],[1573,418],[1508,457],[1397,384]],[[1397,403],[1496,465],[1461,516]]]){poly(p,13);poly(p.map(([x,y])=>[3200-x,y]),13)}
const lum=lumOf();
const mm=(s,r,f)=>{const t=new Float32Array(N),o=new Float32Array(N);for(let y=0;y<H;y++)for(let x=0;x<W;x++){let m=s[y*W+x];for(let q=Math.max(0,x-r);q<=Math.min(W-1,x+r);q++)m=f(m,s[y*W+q]);t[y*W+x]=m}for(let y=0;y<H;y++)for(let x=0;x<W;x++){let m=t[y*W+x];for(let q=Math.max(0,y-r);q<=Math.min(H-1,y+r);q++)m=f(m,t[q*W+x]);o[y*W+x]=m}return o};
const mn=(a,b)=>a<b?a:b,mx=(a,b)=>a>b?a:b;
const open=mm(mm(lum,28,mn),28,mx);
const spots=[[1236,272,26],[1313,258,12],[1421,58,16],[1602,70,16],[1960,222,34],[1921,352,14],[1905,237,10]];
const speck=new Float32Array(N);
for(let y=0;y<478;y++)for(let x=0;x<W;x++){const i=y*W+x;const ok=x<812||(x<1030&&y>215)||(x<1095&&y>285&&y<440)||spots.some(([a,b,r])=>Math.hypot(x-a,y-b)<r);if(ok&&lum[i]-open[i]>(y>440?9:4.5))speck[i]=1}
const grown=mm(speck,5,mx);for(let i=0;i<N;i++)if(grown[i])mask[i]=1;
const idx=[];for(let i=0;i<N;i++)if(mask[i])idx.push(i);
for(const i of idx){P[3*i]=4;P[3*i+1]=20;P[3*i+2]=46}
for(let it=0;it<700;it++)for(const i of idx){const x=i%W,y=(i/W)|0;const l=x?i-1:i,r=x<W-1?i+1:i,u=y?i-W:i,d=y<H-1?i+W:i;for(let c=0;c<3;c++)P[3*i+c]+=1.92*((P[3*l+c]+P[3*r+c]+P[3*u+c]+P[3*d+c])/4-P[3*i+c])}
for(const i of idx){const n=(Math.random()-.5)*2.2;for(let c=0;c<3;c++)P[3*i+c]+=n}
// --- shimmer: the ice crystal glowing, then two sets of sparkles in the snow
const G=[0,1,2].map(()=>Buffer.alloc(N*4));
const cl=v=>clamp(Math.round(v),0,255);
for(let y=290;y<560;y++)for(let x=1080;x<1380;x++){const w=ss(1.3*(1-Math.hypot((x-1230)/150,(y-430)/135)));if(w<=0)continue;const i=y*W+x,k=1.45;G[0][4*i]=cl(P[3*i]*k+10);G[0][4*i+1]=cl(P[3*i+1]*k+24);G[0][4*i+2]=cl(P[3*i+2]*k+42);G[0][4*i+3]=cl(255*w*.9)}
const L=lumOf();let s=7;const rnd=()=>(s=(s*16807)%2147483647)/2147483647;const picked=[[],[]];
for(let tries=0;tries<60000&&picked[0].length+picked[1].length<130;tries++){const x=12+(rnd()*(W-24)|0),y=492+(rnd()*108|0),v=L[y*W+x];if(v<120)continue;let top=true;for(let b=-3;b<=3&&top;b++)for(let a=-3;a<=3;a++)if(L[(y+b)*W+x+a]>v){top=false;break}if(!top||picked.flat().some(([a,b])=>Math.hypot(a-x,b-y)<26))continue;picked[picked[0].length>picked[1].length?1:0].push([x,y,4+rnd()*4])}
picked.forEach((ps,n)=>ps.forEach(([cx,cy,r])=>{for(let y=cy-9;y<=cy+9;y++)for(let x=cx-9;x<=cx+9;x++){const d=Math.hypot(x-cx,y-cy)/r,arm=Math.max(0,1-Math.abs(x-cx)/1.2)*Math.max(0,1-Math.abs(y-cy)/9)+Math.max(0,1-Math.abs(y-cy)/1.2)*Math.max(0,1-Math.abs(x-cx)/9);const w=Math.min(1,ss(1-d)*.9+arm*.6),i=y*W+x;if(w<=.01)continue;const g=G[n+1];g[4*i]=235;g[4*i+1]=246;g[4*i+2]=255;g[4*i+3]=Math.max(g[4*i+3],cl(255*w))}}));
console.log('sparkles',picked.map(p=>p.length));
// The calm left side continued by reflection: 2700 wide, the picture itself on the right.
const OW=2700,EXT=OW-W;
const widen=(b,ch)=>{const o=Buffer.alloc(OW*H*ch);for(let y=0;y<H;y++)for(let x=0;x<OW;x++){const sx=x<EXT?EXT-x:x-EXT;for(let c=0;c<ch;c++)o[(y*OW+x)*ch+c]=b[(y*W+sx)*ch+c]}return o};
const D=__dirname+'/../src/pages/dashboard/banner/backgrounds/';
const enc=(b,f,o)=>execFileSync('ffmpeg',['-v','error','-y','-f','rawvideo','-pix_fmt',f,'-s',`${OW}x${H}`,'-i','-','-c:v','libwebp','-quality','86','-compression_level','6',D+o],{input:b,maxBuffer:1e9});
enc(widen(Buffer.from(Uint8ClampedArray.from(P)),3),'rgb24','01.webp');G.forEach((g,i)=>enc(widen(g,4),'rgba',`01-light-${i+1}.webp`));
