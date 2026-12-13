// frame strips via the Rive CLI (tests the build; writes no markup)
// node strip.cjs <out.png> <celebrate|idle> <frames comma list> [cols] [scale] [crop x,y,w,h]
const {spawnSync}=require('child_process');const sharp=require(process.cwd()+'/node_modules/sharp');const fs=require('fs');const path=require('path');
const [,, out,mode,fl,cols='8',scale='0.5',crop]=process.argv;const frames=fl.split(',').map(Number);const tmp=path.join(__dirname,'frames');fs.mkdirSync(tmp,{recursive:true});
let cmd='';let cur=0;if(mode==='celebrate'){cmd+='advance 20\ndata celebrate=true\n';}
for(const f of frames){const d=f-cur;if(d>0)cmd+=`advance ${d}\n`;cur=f;cmd+=`screenshot ${tmp.replace(/\\/g,'/')}/f${f}.png\n`;}cmd+='quit\n';
const r=spawnSync(process.env.USERPROFILE+'/.rive/bin/rive.exe',['fitty_rig','--commands'],{cwd:'rive',input:cmd,encoding:'utf8'});
const errs=(r.stdout+r.stderr).split('\n').filter(l=>/^err|error|warning/.test(l));if(errs.length)console.log(errs.join('\n'));
(async()=>{const sc=+scale;let cx=0,cy=0,cw=480,ch=720;if(crop)[cx,cy,cw,ch]=crop.split(',').map(Number);const w=Math.round(cw*sc),h=Math.round(ch*sc);const C=+cols;const rows=Math.ceil(frames.length/C);const comps=[];
 for(let i=0;i<frames.length;i++){const f=frames[i];const img=await sharp(`${tmp}/f${f}.png`).extract({left:cx,top:cy,width:cw,height:ch}).resize(w,h).flatten({background:'#000'}).toBuffer();
  const lab=Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}"><text x="4" y="14" fill="#ff0" font-size="13" font-family="monospace">f${f}</text></svg>`);
  comps.push({input:img,left:(i%C)*w,top:Math.floor(i/C)*h},{input:lab,left:(i%C)*w,top:Math.floor(i/C)*h});}
 await sharp({create:{width:C*w,height:rows*h,channels:3,background:'#000'}}).composite(comps).png().toFile(out);console.log('wrote',out);})();
