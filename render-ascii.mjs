/*
  Usage: node render-ascii.mjs input.png output-directory
  Requires Node.js and ImageMagick 7 (magick on PATH).
  Every output cell is a real text glyph. No model or image-generation API.
*/
import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, writeFileSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';

const [input, out = '.'] = process.argv.slice(2);
if (!input) throw new Error('Usage: node render-ascii.mjs input.png output-directory');
mkdirSync(out, { recursive: true });
const cols = 124, cw = 7, ch = 11;
const [srcW, srcH] = execFileSync('magick',['identify','-ping','-format','%w %h',input],{encoding:'utf8'}).trim().split(' ').map(Number);
const rows = Math.round(cols * cw * srcH / srcW / ch);
const w = cols * cw, h = rows * ch;
const rgb = execFileSync('magick',[input,'-background','black','-alpha','remove','-alpha','off','-colorspace','sRGB','-filter','Box','-resize',cols+'x'+rows+'!','-depth','8','rgb:-']);
if (rgb.length !== rows * cols * 3) throw new Error('Unexpected image buffer length');
const palette = ' .,:;~-+*ox%#@';
const glyphs = new Map([...palette.slice(1)].map(g => [g,execFileSync('magick',[
  '-size',cw+'x'+ch,'xc:black','-font',process.env.ASCII_FONT || (process.platform==='linux'?'/usr/share/fonts/truetype/dejavu/DejaVuSansMono.ttf':'DejaVu-Sans-Mono'),'-pointsize','10',
  '-fill','white','-gravity','center','-annotate','+0+0',g==='%'?'%%':g,'-depth','8','gray:-'
])]));

const clamp = (v, max=1) => Math.min(max,Math.max(0,v));
const smooth = (a,b,v) => {const t=clamp((v-a)/(b-a));return t*t*(3-2*t)};
const wrap = v => ((v%1)+1)%1;
const TAU=Math.PI*2;
const n=(x,y)=>{const a=Math.sin(x*127.1+y*311.7)*43758.5453;return a-Math.floor(a)};
const at=(x,y,k)=>rgb[(Math.min(rows-1,Math.max(0,y))*cols+Math.min(cols-1,Math.max(0,x)))*3+k];
const red=(r,g,b)=>clamp((r-Math.max(g,b)-16)/50);
// Soft framing guide for this source portrait; the glyphs still come from the PNG.
const figure=[[.29,.34,.68],[.35,.31,.72],[.48,.29,.75],[.56,.25,.78],[.69,.19,.84],[.8,.22,.85],[.94,.26,.84],[1,.28,.8]];
function subject(u,v,r,g,b){
  if(v<.2) return Math.max(clamp((r-g-8)/28)*smooth(.28,.34,u)*(1-smooth(.70,.76,u)),clamp((b-r-24)/35)*smooth(.12,.19,v));
  const k=figure.findIndex(row=>row[0]>=v);
  if(k<=0)return smooth(.36,.43,u)*(1-smooth(.65,.72,u));
  const [av,al,ar]=figure[k-1], [bv,bl,br]=figure[k], f=(v-av)/(bv-av);
  const l=al+(bl-al)*f, rr=ar+(br-ar)*f;
  return smooth(l-.016,l+.014,u)*(1-smooth(rr-.014,rr+.016,u));
}
const flame=Array.from({length:37},(_,i)=>[n(i,3),n(i,5),n(i,7)]);
function frame(t, raster) {
  const groups = new Map();
  const yaw = Math.sin(TAU*t)*.92 + Math.sin(2*TAU*t)*.08;
  const tilt = Math.sin(TAU*t-.28)*.13;
  if(raster) for(let j=0;j<raster.length;j+=3){raster[j]=6;raster[j+1]=3;raster[j+2]=9;}
  function mark(x,y,s,c) {
    if(raster) {
      const px=Math.floor(x), py=Math.floor(y)-9;
      const color=c.match(/\d+/g).map(Number), glyph=glyphs.get(s);
      for(let j=0;j<ch;j++)for(let i=0;i<cw;i++){
        if(px+i<0||px+i>=w||py+j<0||py+j>=h) continue;
        const alpha=glyph[j*cw+i]/255;
        const idx=((py+j)*w+px+i)*3;
        for(let k=0;k<3;k++)raster[idx+k]=Math.round(raster[idx+k]*(1-alpha)+color[k]*alpha);
      }
      return;
    }
    if(!groups.has(c)) groups.set(c,[]);
    groups.get(c).push('<text x="'+x+'" y="'+y+'">'+s+'</text>');
  }
  for(let y=0;y<rows;y++) for(let x=0;x<cols;x++){
    const u=(x+.5)/cols, v=(y+.5)/rows;
    const r0=at(x,y,0), g0=at(x,y,1), b0=at(x,y,2);
    // Cloth motion is a small inverse warp masked by the original red fabric.
    const cloth=red(r0,g0,b0)*smooth(.46,.79,v);
    const clothX=cloth*(1.15*Math.sin(TAU*t+v*13)+.38*Math.sin(2*TAU*t-v*21));
    // Pivot around the neck. Shift and compress the two sides of the head
    // asymmetrically to suggest yaw while the horns follow the head tilt.
    const dx=u-.535;
    const dy=(v-.33)*h/w;
    const head=(1-smooth(.16,.27,Math.abs(dx)))*(1-smooth(.27,.40,v));
    const face=smooth(.08,.18,v)*(1-smooth(.30,.38,v));
    const width=1-.12*yaw*yaw-.19*yaw*clamp(dx/.145+1,2)+.19*yaw;
    const xWarp=dx/width-dx+tilt*dy-yaw*(.027+.024*face);
    const yWarp=(-tilt*dx+.009*yaw*face)*(w/h);
    const sx=x+clothX+head*xWarp*cols;
    const sy=y+head*yWarp*rows;
    const a=Math.floor(sx), d=Math.floor(sy), f=sx-a, gWeight=sy-d;
    const [r,g,b]=[0,1,2].map(k=>{
      const top=at(a,d,k)*(1-f)+at(a+1,d,k)*f;
      const bottom=at(a,d+1,k)*(1-f)+at(a+1,d+1,k)*f;
      return top*(1-gWeight)+bottom*gWeight;
    });
    const gray=(.2126*r+.7152*g+.0722*b)/255;
    const crimson=red(r,g,b);
    // Frame the subject: leave the peripheral ruins visible at low contrast.
    const vignette=.46+.54*(1-smooth(.22,.49,Math.abs(u-.52)));
    const cool=clamp((g-r-11)/38)*clamp((b-r-13)/42);
    const fg=subject(u,v,r,g,b);
    const tone=clamp((Math.max(0,gray-.09)*1.38+crimson*.26+cool*.32+fg*.17)*(.56+.44*fg));
    const level=Math.floor(clamp(tone + (n(x,y)-.5)*.11)*(palette.length-1)+.38);
    if(level<1) continue;
    const gain=(.56+tone*.53)*(.65+.53*fg)*vignette;
    const q=v=>Math.min(255,Math.round(v/12)*12);
    const c=crimson>.15
      ? [q((r*1.54+25)*gain),q(g*.58*gain),q(b*.72*gain)]
      : [q((r+14)*gain*(1-.5*cool)),q((g+12+46*cool)*gain),q((b+19+55*cool)*gain)];
    mark(x*cw,y*ch+9,palette[level],'rgb('+c.join(',')+')');
  }
  for (const [seed,offset,drift] of flame) {
    const pos=wrap(offset-t*(seed>.6?2:1));
    const x=seed*w+Math.sin(pos*7+drift*7)*24;
    if(x>w*.36&&x<w*.72&&pos>.1&&pos<.7)continue;
    const pulse=Math.sin(Math.PI*pos)**2;
    if(pulse>.22) mark(x.toFixed(1),(pos*h).toFixed(1),drift>.7?'*':'.','rgb('+Math.round(58+72*pulse)+',26,48)');
  }
  return '<svg xmlns="http://www.w3.org/2000/svg" width="'+w+'" height="'+h+'" viewBox="0 0 '+w+' '+h+'"><rect width="100%" height="100%" fill="#060309"/><g font-family="DejaVu Sans Mono,monospace" font-size="10">'+
    [...groups].map(([color,cells])=>'<g fill="'+color+'">'+cells.join('')+'</g>').join('')+'</g></svg>';
}
const temp=mkdtempSync(join(tmpdir(),'ascii-render-'));
try {
  const frames=[];
  const total=36;
  for(let i=0;i<total;i++){
    const base=join(temp,String(i).padStart(3,'0'));
    const png=base+'.png';
    const raster=Buffer.alloc(w*h*3);
    frame(i/total,raster);
    execFileSync('magick',['-size',w+'x'+h,'-depth','8','rgb:-',png],{input:raster});
    if(i===0) {
      writeFileSync(join(out,'elf-ascii.svg'),frame(0));
      execFileSync('magick',[png,join(out,'elf-ascii.png')]);
    }
    frames.push(png);
  }
  execFileSync('magick',['-limit','memory','384MiB','-delay','9','-loop','0',...frames,'-layers','Optimize',join(out,'elf-ascii.gif')]);
} finally { rmSync(temp,{recursive:true,force:true}); }
