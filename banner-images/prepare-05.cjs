// May: the painted logo and airborne petals come out of 05.webp; four of the petals become the falling ones, the ribbon glows.
const b=require('./prepare.cjs');
const P=b.load('05.webp'),mask=new Uint8Array(b.N);
[[1205,391,56],[1091,289,40],[970,167,36],[1272,240,30]].forEach(([x,y,h],i)=>b.cutout(P,x,y,h,r=>(r-90)/90,`05-petal-${i+1}.webp`));
b.logoMask(mask,11,3218,[[[1330,121],[1490,162],[1596,254],[1600,397],[1415,291]],[[1478,341],[1590,405],[1530,440],[1426,373]],[[1429,391],[1520,449],[1486,501]]]);
b.discMask(mask,[[1205,391,60,58],[1091,289,46,36],[970,167,42,36],[1272,240,36,30],[1742,71,38,32],[1350,598,54,28],[525,583,98,62]]);
b.fill(P,mask,[36,26,32]);
// The blurred blossoms melt into the dark at the left edge, so that the extension has nothing to mirror.
const ss=t=>{t=Math.max(0,Math.min(1,t));return t*t*(3-2*t)},dark=[15,12,18];
for(let y=0;y<b.H;y++)for(let x=0;x<175;x++){const k=1-(1-ss((x-35)/140))*ss((y-365)/45);for(let c=0;c<3;c++){const i=3*(y*b.W+x)+c;P[i]=dark[c]+(P[i]-dark[c])*k}}
const dots=l=>l.map(([x,y,r])=>b.glow(P,x,y,r,r,1.8,[34,14,14],1));
const [s1,s2]=b.sparkles(P,[[1170,0,1330,130],[1880,365,1999,515]],170,[255,232,236],26,30);
b.write('05',P,[b.glow(P,1000,470,400,115,1.7,[14,5,4]),b.merge(s1,...dots([[843,114,20],[656,164,20],[1820,404,20],[1310,465,20]])),b.merge(b.glow(P,1610,560,330,100,1.35,[14,5,6]),s2,...dots([[782,111,44],[860,263,16],[836,202,18]]))],30,.35);
