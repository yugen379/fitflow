// node key.cjs <in.jpg> <out.png> : magenta key -> clean RGBA (unmix + despill), cwd = repo root
const sharp=require(process.cwd()+'/node_modules/sharp');
(async()=>{const [,,inp,out]=process.argv;const {data:d,info}=await sharp(inp).removeAlpha().raw().toBuffer({resolveWithObject:true});const W=info.width,H=info.height;
 // sample bg from corners
 let br=0,bg=0,bb=0,n=0;for(const [x0,y0] of [[4,4],[W-24,4],[4,H-24],[W-24,H-24]])for(let y=y0;y<y0+20;y++)for(let x=x0;x<x0+20;x++){const i=(y*W+x)*3;br+=d[i];bg+=d[i+1];bb+=d[i+2];n++;}br/=n;bg/=n;bb/=n;console.log('bg',br.toFixed(0),bg.toFixed(0),bb.toFixed(0));
 const M=Math.min(br,bb)-bg;const o=Buffer.alloc(W*H*4);const A=new Float32Array(W*H);
 for(let p=0;p<W*H;p++){const r=d[p*3],g=d[p*3+1],b=d[p*3+2];const m=Math.min(r,b)-g;let a=1-(m-18)/(M-18-22);a=Math.max(0,Math.min(1,a));A[p]=a;}
 // choke: 1px min filter on soft edge to kill jpeg fringe, then light blur
 const A2=new Float32Array(W*H);for(let y=0;y<H;y++)for(let x=0;x<W;x++){let mn=1;for(let dy=-1;dy<=1;dy++)for(let dx=-1;dx<=1;dx++){const xx=Math.min(W-1,Math.max(0,x+dx)),yy=Math.min(H-1,Math.max(0,y+dy));mn=Math.min(mn,A[yy*W+xx]);}A2[y*W+x]=0.5*A[y*W+x]+0.5*mn;}
 for(let p=0;p<W*H;p++){const a0=A[p],a=A2[p];let r=d[p*3],g=d[p*3+1],b=d[p*3+2];
  if(a0>0.02&&a0<1){r=(r-(1-a0)*br)/a0;g=(g-(1-a0)*bg)/a0;b=(b-(1-a0)*bb)/a0;}
  r=Math.max(0,Math.min(255,r));g=Math.max(0,Math.min(255,g));b=Math.max(0,Math.min(255,b));
  // despill: armour is neutral or green, never magenta
  const lim=g+6;if(r>lim&&b>lim){const k=Math.min(r,b)-lim;r-=k;b-=k;if(a<0.999){r=Math.min(r,lim+10);b=Math.min(b,lim+10);}}
  o[p*4]=r;o[p*4+1]=g;o[p*4+2]=b;o[p*4+3]=Math.round(a*255);}
 await sharp(o,{raw:{width:W,height:H,channels:4}}).png().toFile(out);console.log('wrote',out,W,H);})();
