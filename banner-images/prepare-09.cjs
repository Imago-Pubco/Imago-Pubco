// September: the two airborne leaves come out and become the falling ones; the wet stone glints.
const b=require("./prepare.cjs"),logo=require("./logo-spot.cjs");
const P=b.load('09.webp'),mask=new Uint8Array(b.N);
b.cutout(P,1023,92,66,(r,g)=>(Math.max(r,g)-52)/45,'09-maple-1.webp');b.cutout(P,1304,184,42,(r,g)=>(Math.max(r,g)-62)/40,'09-maple-2.webp');
logo(mask);b.discMask(mask,[[1022,92,78,74],[1304,184,50,50]]);b.fill(P,mask,[22,22,10],900,.6);
const dots=l=>l.map(([x,y,r])=>b.glow(P,x,y,r,r,1.9,[26,20,10],1));
const [s1,s2]=b.sparkles(P,[[970,200,1360,530],[1000,500,1450,600],[1500,450,2000,540]],130,[255,226,190],80,24);
b.write('09',P,[b.glow(P,1165,380,240,200,1.35,[22,9,0]),b.merge(b.glow(P,1190,600,230,70,1.5,[18,8,0]),s1,...dots([[1289,127,14],[1880,306,17]])),b.merge(b.glow(P,1830,490,180,60,1.5,[16,8,0]),s2,...dots([[1729,113,14],[1962,203,14]]))]);
