// October: a candle-like glow on the pumpkins, golden dust that glints on the floor.
const b=require("./prepare.cjs"),logo=require("./logo-spot.cjs");
const P=b.load('10.webp'),mask=new Uint8Array(b.N);logo(mask);b.fill(P,mask,[34,18,40],900,.5);
const dots=l=>l.map(([x,y,r])=>b.glow(P,x,y,r,r,1.9,[28,18,10],1));
const [s1,s2]=b.sparkles(P,[[900,520,1700,550],[1000,515,1500,555]],62,[255,205,120],60,15);
b.write('10',P,[b.glow(P,1130,390,230,190,1.4,[26,9,0]),b.merge(b.glow(P,1200,600,130,75,1.5,[20,9,0]),s1,...dots([[1279,139,16],[1939,204,14]])),b.merge(b.glow(P,1300,230,260,170,1.4,[12,4,16]),s2,...dots([[1729,75,15],[1889,255,17],[1329,301,14]]))]);
