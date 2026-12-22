// February: the painted logo and airborne petals come out of 02.webp; four of the petals become the falling ones.
const b=require('./prepare.cjs');
const P=b.load('02.webp');
const petal=r=>(r-80)/90;
[[690,145,68],[938,323,56],[403,231,42],[195,358,54]].forEach(([x,y,h],i)=>b.cutout(P,x,y,h,petal,`02-petal-${i+1}.webp`));
const mask=new Uint8Array(b.N);
b.logoMask(mask);
b.discMask(mask,[[390,45,62],[210,180,62],[403,231,54],[517,303,32],[195,358,68,46],[690,145,82],[838,138,50],[818,267,48],[720,382,50],[938,323,66],[1200,207,46],[1956,250,42],[1906,402,78,72]]);
b.fill(P,mask,[34,2,10]);
b.write('02',P,[b.glow(P,1192,415,230,190,1.4,[26,4,10]),...b.sparkles(P,[[0,505,2000,610],[1010,280,1380,540],[770,450,1450,590]],78,[255,214,222])]);
