// April: the painted logo comes out of 04.webp; the petals on the table become the falling ones, the gold lights twinkle.
const b=require('./prepare.cjs');
const P=b.load('04.webp'),mask=new Uint8Array(b.N);
const petal=r=>(r-150)/60;
// Fresher pink than on the dark table, where they reflect its green.
const pink=P.map((v,i)=>v*[1.2,1.04,1.12][i%3]);
[[823,507,38],[894,532,27],[716,521,32]].forEach(([x,y,h],i)=>b.cutout(pink,x,y,h,petal,`04-petal-${i+1}.webp`));
b.logoMask(mask,15,3260,[[[1363,122],[1513,157],[1612,244],[1616,376],[1440,280]],[[1500,325],[1604,384],[1549,416],[1451,356]],[[1453,372],[1538,426],[1507,470]]]);
b.fill(P,mask,[20,52,42]);
const dots=l=>l.map(([x,y,r])=>b.glow(P,x,y,r,r,1.9,[30,18,4],1));
const [s1,s2]=b.sparkles(P,[[1140,280,1335,525],[1310,385,1435,530],[1035,390,1200,540]],150,[255,240,205],40,34);
b.write('04',P,[b.merge(b.glow(P,1237,405,150,175,1.3,[22,14,2]),b.glow(P,1300,600,110,110,1.3,[18,12,2])),b.merge(s1,...dots([[715,155,22],[801,253,20],[1951,88,22],[1903,288,22]])),b.merge(s2,...dots([[694,258,20],[748,193,34],[1958,238,20],[1371,73,20],[981,213,22]]))]);
