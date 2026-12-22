// March: the painted logo and still flakes come out of 03.webp; windows, sun, smoke and syrup get their own light.
const b=require('./prepare.cjs');
const P=b.load('03.webp'),mask=new Uint8Array(b.N);
b.logoMask(mask,16,3257,[[[1362,143],[1523,180],[1616,258],[1616,383],[1455,297]],[[1500,338],[1609,396],[1565,431],[1451,369]],[[1460,389],[1553,440],[1512,478]]]);
b.speckMask(P,mask,(x,y)=>(x>1115&&y<142)||(x>1265&&y<216)||(x>1338&&y<330)||(x>1366&&y<(x>1840?445:496)));
b.fill(P,mask,[34,31,34]);
const win=[[773,329],[808,327],[876,325],[963,322],[1010,322]].map(([x,y])=>b.glow(P,x,y,44,44,1.35,[34,14,0]));
const [s1,s2]=b.sparkles(P,[[200,470,2000,655],[1060,300,1345,580]],150,[255,240,224]);
b.write('03',P,[b.merge(...win,s1),b.merge(b.glow(P,1205,440,175,175,1.4,[26,8,0]),s2),b.merge(b.glow(P,418,132,190,170,1.2,[22,10,0]),b.glow(P,960,130,170,95,1.22,[8,6,6]))],95,.8);
