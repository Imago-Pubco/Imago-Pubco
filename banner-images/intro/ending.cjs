// Clean ending of the sign-in video: from 7 s on, the hovering specks fall to the floor and go out, everything but the
// logo fades to black, and the camera comes to rest with the logo in the centre. Reads original.mp4.
const {execFileSync}=require('child_process'),path=require('path');
const W=848,H=478,N=W*H,T=168,LAST=239,F0=160,FPS=24,out=process.argv[2];
const ff=(a,input)=>execFileSync('ffmpeg',['-v','error','-y',...a],{input,maxBuffer:2e9});
const raw=ff(['-i',path.join(__dirname,'original.mp4'),'-f','rawvideo','-pix_fmt','rgb24','-']);
const total=raw.length/(N*3);
const fr=k=>raw.subarray(k*N*3,(k+1)*N*3);
const clamp=(v,a,b)=>v<a?a:v>b?b:v,ss=t=>{t=clamp(t,0,1);return t*t*(3-2*t)};
const lum=(f,i)=>.3*f[3*i]+.59*f[3*i+1]+.11*f[3*i+2];
// The logo's pieces at frame T.
const SUM=849,L=[[[245,66],[343,87],[410,146],[416,236],[298,173]],[[334,200],[410,240],[369,263],[301,223]],[[304,233],[362,268],[341,297]]];
const polys=[...L,...L.map(p=>p.map(([x,y])=>[SUM-x,y]))];
// 1. Where the logo is in each frame: scale about its centre line and vertical shift, relative to frame T.
const CX=424.5,CY=220,edge=[];
for(const p of polys)for(let i=0;i<p.length;i++){const [a,b]=[p[i],p[(i+1)%p.length]],n=Math.round(Math.hypot(a[0]-b[0],a[1]-b[1])/3);for(let t=0;t<n;t++)edge.push([a[0]+(b[0]-a[0])*t/n,a[1]+(b[1]-a[1])*t/n])}
const est={};
for(let k=F0;k<=LAST;k++){const f=fr(k),l=new Float32Array(N);for(let i=0;i<N;i++)l[i]=lum(f,i);const at=(x,y)=>{x=Math.round(x);y=Math.round(y);return l[y*W+x]};
 let best=-1,bs=1,bd=0;for(let s=.83;s<1.08;s+=.0025)for(let d=-8;d<=8;d+=1){let v=0;for(const [x,y] of edge){const X=CX+(x-CX)*s,Y=CY+(y-CY)*s+d;v+=Math.min(60,at(X,Y))-.5*Math.min(60,at(X,Y-4))-.5*Math.min(60,at(X,Y+4))}if(v>best){best=v;bs=s;bd=d}}est[k]=[bs,bd]}
const fit=(c)=>{const n=4,A=Array.from({length:n},()=>Array(n+1).fill(0));let w={};for(let it=0;it<4;it++){for(const r of A)r.fill(0);for(let k=F0;k<=LAST;k++){const t=(k-200)/40,p=[1,t,t*t,t*t*t],q=w[k]??1;for(let i=0;i<n;i++){for(let j=0;j<n;j++)A[i][j]+=q*p[i]*p[j];A[i][n]+=q*p[i]*est[k][c]}}const M=A.map(r=>[...r]);for(let i=0;i<n;i++){const d=M[i][i];for(let j=i;j<=n;j++)M[i][j]/=d;for(let r=0;r<n;r++)if(r!==i){const m=M[r][i];for(let j=i;j<=n;j++)M[r][j]-=m*M[i][j]}}var g=k=>{const t=(k-200)/40;return M[0][n]+t*(M[1][n]+t*(M[2][n]+t*M[3][n]))};const tol=c?1:.004;for(let k=F0;k<=LAST;k++)w[k]=1/(1+((est[k][c]-g(k))/tol)**2)}return g};
const LO=40;
const S=fit(0),D=fit(1);
console.log('scale',[160,168,180,200,220,239].map(k=>`${k}: ${est[k][0].toFixed(3)}/${S(k).toFixed(3)} dy ${est[k][1]}/${D(k).toFixed(1)}`).join('  '));
// Frame-T coordinates → frame k.
const px=(f,x,y,o)=>{x=clamp(x,0,W-1.001);y=clamp(y,0,H-1.001);const x0=x|0,y0=y|0,u=x-x0,v=y-y0,i=(y0*W+x0)*3,j=i+W*3;for(let c=0;c<3;c++)o[c]=(f[i+c]*(1-u)+f[i+3+c]*u)*(1-v)+(f[j+c]*(1-u)+f[j+3+c]*u)*v};
const s0=S(T),d0=D(T),map=(k,x,y)=>{const s=S(k)/s0;return [CX+(x-CX)*s,CY+(y-CY-d0)*s+D(k)]};
const med=(a,n)=>{for(let i=1;i<n;i++){const v=a[i];let j=i-1;while(j>=0&&a[j]>v){a[j+1]=a[j];j--}a[j+1]=v}return a[n>>1]};
// 2. The scene without its specks (they move, the rest does not once the camera is taken out).
const plate=new Float32Array(N*3),tmp=[0,0,0];
{const ks=[162,165,168,171,174,177,180,183,186],ms=ks.map(k=>[S(k)/s0,D(k)]),a=[[],[],[]];for(let y=0;y<H;y++)for(let x=0;x<W;x++){ks.forEach((k,n)=>{const [s,d]=ms[n];px(fr(k),CX+(x-CX)*s,CY+(y-CY-d0)*s+d,tmp);for(let c=0;c<3;c++)a[c][n]=tmp[c]});for(let c=0;c<3;c++)plate[(y*W+x)*3+c]=med(a[c],9)}}
// 3. The specks of frame T, each with its own pixels.
const f0=fr(T),dif=new Float32Array(N),lab=new Uint8Array(N),specks=[];
for(let i=0;i<N;i++)dif[i]=lum(f0,i)-(.3*plate[3*i]+.59*plate[3*i+1]+.11*plate[3*i+2]);
let seed=11;const rnd=()=>(seed=(seed*16807)%2147483647)/2147483647;
for(let i=0;i<N;i++){if(lab[i]||dif[i]<9)continue;const st=[i],p=[];lab[i]=1;let mx=0;while(st.length){const j=st.pop();p.push(j);mx=Math.max(mx,dif[j]);for(const q of [j-1,j+1,j-W,j+W,j-W-1,j-W+1,j+W-1,j+W+1])if(q>=0&&q<N&&!lab[q]&&dif[q]>=9){lab[q]=1;st.push(q)}}
 const xs=p.map(j=>j%W),ys=p.map(j=>(j/W)|0),bw=Math.max(...xs)-Math.min(...xs)+1,bh=Math.max(...ys)-Math.min(...ys)+1,onLogo=Math.min(...xs)>228&&Math.max(...xs)<646&&Math.min(...ys)>56&&Math.max(...ys)<388;if(mx<26||p.length>260||bw>28||bh>16||(onLogo&&(mx<60||bw>8||bh>8||p.length<4)))continue;let sx=0,sy=0;for(const j of p){sx+=j%W;sy+=(j/W)|0}const cx=sx/p.length,cy=sy/p.length,near=.75+rnd()*.5;
 specks.push({cx,cy,pix:p.map(j=>[j%W-cx,((j/W)|0)-cy,[0,1,2].map(c=>Math.max(0,f0[3*j+c]-plate[3*j+c])*1.15)]),g:430*near,wait:rnd()*.4,vx:(rnd()-.5)*26,floor:Math.max(cy+8,392+rnd()*62),bounce:.2+rnd()*.12})}
console.log('specks',specks.length);
const fall=(p,t)=>{const dr=Math.min(t,p.wait)*8;t-=p.wait;let y=p.cy+dr,x=p.cx+p.vx*Math.max(0,Math.min(t,2)) ,a=1,vy=0;if(t>0){const h=p.floor-p.cy-p.wait*8,v0=8,g=p.g,t1=(-v0+Math.sqrt(v0*v0+2*g*Math.max(1,h)))/g;if(t<t1){y+=v0*t+g*t*t/2;vy=v0+g*t}else{x=p.cx+p.vx*t1;const vb=(v0+g*t1)*p.bounce,t2=2*vb/g,u=t-t1;if(u<t2){y=p.floor-(vb*u-g*u*u/2);x+=p.vx*.5*u}else{y=p.floor;x+=p.vx*.5*t2}a=1-ss(u/.75)}}return {x,y,a,vy}};
// 4. What stays: the wings, and the lettering by its lit edges.
const wing=new Float32Array(N),near=new Float32Array(N),letters=new Float32Array(N);
for(let y=40;y<400;y++)for(let x=205;x<645;x++){let d=1e9;for(const p of polys){let ins=false,m=1e9;for(let i=0,j=p.length-1;i<p.length;j=i++){const [xi,yi]=p[i],[xj,yj]=p[j];if((yi>y)!==(yj>y)&&x<(xj-xi)*(y-yi)/(yj-yi)+xi)ins=!ins;const dx=xj-xi,dy=yj-yi,t=clamp(((x-xi)*dx+(y-yi)*dy)/(dx*dx+dy*dy),0,1);m=Math.min(m,Math.hypot(x-xi-t*dx,y-yi-t*dy))}d=Math.min(d,ins?-m:m)}const i=y*W+x;wing[i]=1-ss((d-1.6)/2.2);near[i]=(()=>{let m=1e9;for(const [a,b] of [[[318,184],[412,234]],[[SUM-318,184],[SUM-412,234]]]){const dx=b[0]-a[0],dy=b[1]-a[1],t=clamp(((x-a[0])*dx+(y-a[1])*dy)/(dx*dx+dy*dy),0,1);m=Math.min(m,Math.hypot(x-a[0]-t*dx,y-a[1]-t*dy))}return 1-ss((m-6)/20)})();letters[i]=ss((x-228)/8)*ss((646-x)/8)*ss((y-316)/6)*ss((386-y)/6)}
// The letters: a sheen crosses them one by one, so their shape is what lights up for a few frames.
const letter=new Float32Array(N);{const ks=[];for(let k=172;k<=228;k++)ks.push(k);const ms=ks.map(k=>[fr(k),S(k)/s0,D(k)]),v=new Float32Array(ks.length);const top=new Float32Array(N);for(let y=312;y<388;y++)for(let x=232;x<642;x++){ms.forEach(([g,s,d],n)=>{px(g,CX+(x-CX)*s,CY+(y-CY-d0)*s+d,tmp);v[n]=.3*tmp[0]+.59*tmp[1]+.11*tmp[2]});v.sort();top[y*W+x]=v[ks.length-5]}for(let y=316;y<384;y++)for(let x=236;x<638;x++){let a=0;for(let q=-1;q<=1;q++)for(let p=-1;p<=1;p++)a+=top[(y+q)*W+x+p]*(p&&q?.5:p||q?1:2)/8;letter[y*W+x]=ss((a-LO)/9)*(1-ss((y-374.2)/2))*(x>527.5&&x<549&&y>350?0:1)}{const seen=new Uint8Array(N);for(let i=0;i<N;i++){if(seen[i]||letter[i]<=0)continue;const st=[i],p=[];seen[i]=1;while(st.length){const j=st.pop();p.push(j);for(const q of [j-1,j+1,j-W,j+W])if(!seen[q]&&letter[q]>0){seen[q]=1;st.push(q)}}if(p.length<400&&!(p[0]%W>606&&p[0]<345*W))for(const j of p)letter[j]=0}}const im=Buffer.alloc(N);for(let i=0;i<N;i++)im[i]=clamp(top[i]*2,0,255);ff(["-f","rawvideo","-pix_fmt","gray","-s",W+"x"+H,"-i","-","-vf","crop=430:80:222:310,scale=iw*2:-1",out+"-letters.png"],im)}
// 5. Film.
const film=Buffer.from(raw),hold=T+20,R=3,buf=[[],[],[]];
const camS=k=>{let s=1;for(let j=T+1;j<=k;j++)s+=(S(j)-S(j-1))/s0*(1-ss((j-T)/(hold-T)));return s},camD=k=>17*ss((k-T)/44);
for(let k=T;k<=LAST;k++){const t=(k-T)/FPS,f=1-ss((t-.45)/1.25),cs=camS(k),cd=camD(k)+(cs-1)*0,o=new Float32Array(N*3),js=[];for(let j=k-R;j<=k+R;j++)js.push(clamp(j,F0,LAST));const ms=js.map(j=>[fr(j),S(j)/s0,D(j)]),gain=1+.55*(1-f),blend=ss((k-T)/5);
 for(let y=0;y<H;y++)for(let x=0;x<W;x++){const X=CX+(x-CX)/cs,Y=CY+(y-CY-cd)/cs,i=(y*W+x)*3,q=(clamp(Math.round(Y),0,H-1)*W+clamp(Math.round(X),0,W-1)),mine=wing[q]>0||near[q]>0||letters[q]>0;
  if(f>0){px(plate,X,Y,tmp);if(blend<1&&dif[q]<6){const a=[...tmp];px(f0,X,Y,tmp);for(let c=0;c<3;c++)tmp[c]=a[c]*blend+tmp[c]*(1-blend)}for(let c=0;c<3;c++)o[i+c]=tmp[c]*(mine?1:f)}
  if(!mine)continue;const base=[o[i],o[i+1],o[i+2]];
  for(let n=0;n<js.length;n++){const [g,s,d]=ms[n];px(g,CX+(X-CX)*s,CY+(Y-CY-d0)*s+d,tmp);for(let c=0;c<3;c++)buf[c][n]=tmp[c]}
  for(let c=0;c<3;c++){const m=med(buf[c],js.length),pl=plate[3*q+c],w=wing[q],glow=Math.max(0,m-pl-5)*near[q],let_=letter[q]*(Math.max(0,m-8)*1.1+[17,20,22][c]),clean=w*Math.max(0,m-3)*gain+(1-w)*Math.max(glow,let_*gain);const scene=blend*m+(1-blend)*base[c];o[i+c]=f*(f>0?scene:0)+(1-f)*clean}}
 for(const p of specks){const {x,y,a,vy}=fall(p,t);if(a<=0)continue;const X=CX+(x-CX)*cs,Y=CY+(y-CY)*cs+cd,n=1+Math.min(5,Math.floor(vy/FPS/2.2));for(let m=0;m<n;m++){const yy=Y-m*vy/FPS*.5/n;for(const [dx,dy,col] of p.pix){const u=X+dx,v=yy+dy,x0=Math.floor(u),y0=Math.floor(v),fx=u-x0,fy=v-y0;for(const [ax,ay,w] of [[0,0,(1-fx)*(1-fy)],[1,0,fx*(1-fy)],[0,1,(1-fx)*fy],[1,1,fx*fy]]){const xx=x0+ax,yz=y0+ay;if(xx<0||yz<0||xx>=W||yz>=H)continue;const j=(yz*W+xx)*3;for(let c=0;c<3;c++)o[j+c]+=col[c]*w*a*1.25/n*(n>1?1.5:.8)}}}}
 const dst=film.subarray(k*N*3,(k+1)*N*3);for(let i=0;i<N*3;i++)dst[i]=clamp(Math.round(o[i]+(o[i]>.6&&o[i]<40?rnd()-.5:0)),0,255)}
ff(['-f','rawvideo','-pix_fmt','rgb24','-s',`${W}x${H}`,'-r','24','-i','-','-an','-c:v','libx264','-preset','slow','-crf','17','-pix_fmt','yuv420p','-movflags','+faststart',out+'.mp4'],film);
ff(['-f','rawvideo','-pix_fmt','rgb24','-s',`${W}x${H}`,'-i','-','-q:v','2',out+'-end.jpg'],film.subarray(LAST*N*3,(LAST+1)*N*3));
console.log('frames',total);
