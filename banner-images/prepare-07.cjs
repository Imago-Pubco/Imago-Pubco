// July: the sun breathes, its path on the water shimmers, the stars twinkle.
const b=require("./prepare.cjs"),logo=require("./logo-spot.cjs");
const P=b.load('07.webp'),mask=new Uint8Array(b.N);logo(mask);b.fill(P,mask,[60,20,8],900,.06);
const dots=l=>l.map(([x,y,r])=>b.glow(P,x,y,r,r,1.9,[26,18,8],1));
const [s1,s2]=b.sparkles(P,[[1020,478,1110,660],[1150,490,1230,640],[800,480,1700,660]],105,[255,214,140],60,16);
b.write('07',P,[b.glow(P,1064,400,330,170,1.28,[26,9,0]),b.merge(b.glow(P,1064,570,95,115,1.35,[24,10,0]),s1,...dots([[1298,135,16],[1941,218,14],[1430,507,14]])),b.merge(b.glow(P,1080,200,330,130,1.25,[14,4,0]),s2,...dots([[1340,300,15],[1889,285,17],[1769,55,14]]))]);
