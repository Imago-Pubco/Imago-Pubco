// November: the still flakes come out (live ones replace them); the frost glints.
const b=require("./prepare.cjs"),logo=require("./logo-spot.cjs");
const P=b.load('11.webp'),mask=new Uint8Array(b.N);logo(mask);
b.discMask(mask,[[1182,33,24],[1127,70,13],[1125,329,13],[1257,431,17],[1345,445,14],[1416,388,13],[1378,243,18],[1375,222,14],[1400,80,17],[1497,43,14],[882,289,13],[898,459,13],[800,330,14],[810,491,17],[1303,416,12],[1175,376,12],[1160,433,12]]);
b.fill(P,mask,[34,42,48],900,.8);
const [s1,s2]=b.sparkles(P,[[850,20,1280,440],[830,480,1700,590],[920,0,1200,160]],115,[240,248,255],90,20);
b.write('11',P,[b.glow(P,1100,250,260,230,1.3,[9,10,12]),b.merge(b.glow(P,1330,610,300,55,1.4,[8,10,12]),s1),b.merge(b.glow(P,1190,525,190,70,1.35,[10,9,8]),s2)]);
