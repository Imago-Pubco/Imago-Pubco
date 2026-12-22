// June: the painted logo comes out of 06.webp; the sun breathes, its path on the water shimmers, the stars twinkle.
const b=require('./prepare.cjs');
const P=b.load('06.webp'),mask=new Uint8Array(b.N);
b.logoMask(mask,20,3261,[[[1363,117],[1508,151],[1609,241],[1619,383],[1441,281]],[[1496,329],[1606,390],[1549,423],[1449,361]],[[1454,379],[1538,432],[1507,475]]]);
b.discMask(mask,[[1797,461,24]]);
b.fill(P,mask,[12,36,72],900,.06);
const dots=l=>l.map(([x,y,r])=>b.glow(P,x,y,r,r,1.9,[24,24,26],1));
const [s1,s2]=b.sparkles(P,[[1140,455,1190,660],[1140,455,1190,560]],125,[255,226,160],34,13);
b.write('06',P,[b.glow(P,1163,410,300,150,1.28,[26,14,0]),b.merge(b.glow(P,1163,560,60,110,1.35,[24,12,0]),s1,...dots([[1311,158,16],[1945,214,14],[1454,504,14]])),b.merge(b.glow(P,1240,300,240,120,1.2,[14,7,2]),s2,...dots([[1733,61,16],[1920,298,18]]))]);
