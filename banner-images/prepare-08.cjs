// August: the light plays in the wave and on the water.
const b=require("./prepare.cjs"),logo=require("./logo-spot.cjs");
const P=b.load('08.webp'),mask=new Uint8Array(b.N);logo(mask);b.fill(P,mask,[4,48,50],900,.3);
const dots=l=>l.map(([x,y,r])=>b.glow(P,x,y,r,r,1.9,[14,28,28],1));
const [s1,s2]=b.sparkles(P,[[820,265,1320,540],[900,470,2000,655],[1040,265,1310,420]],120,[225,255,250],80,26);
b.write('08',P,[b.glow(P,1130,430,330,190,1.4,[4,16,16]),b.merge(b.glow(P,1300,600,420,75,1.5,[2,18,18]),s1,...dots([[1295,124,16],[1920,294,17]])),b.merge(b.glow(P,1720,560,290,110,1.45,[2,16,16]),s2,...dots([[1738,102,14],[1226,421,14]]))]);
