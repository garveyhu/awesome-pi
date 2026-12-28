// Match the exact grid used by the high-resolution tiles. Each half cell is
// sampled from the already scaled raster, without another decode or resize.
export function motionRow(pixels,width,height,cw,ch,cols,y) {
 const color=(x,dy)=>{
  let r=0,g=0,b=0,n=0;
  for(let i=0;i<3;i++)for(let j=0;j<3;j++){
   const px=x+Math.floor((i+.5)*cw/3),py=y+Math.floor((dy+(j+.5)/3)*ch/2);
   if(px>=width||py>=height)continue;
   const k=(py*width+px)*4,a=pixels[k+3]/255;
   r+=24+(pixels[k]-24)*a;g+=24+(pixels[k+1]-24)*a;b+=24+(pixels[k+2]-24)*a;n++;
  }
  if(!n)return 232;
  r/=n;g/=n;b/=n;
  if(Math.max(r,g,b)-Math.min(r,g,b)<12)return r>=245?231:232+Math.max(0,Math.min(23,Math.round((r-8)/10)));
  const level=v=>v<48?0:Math.max(1,Math.round((v-55)/40));
  return 16+36*level(r)+6*level(g)+level(b);
 };
 let line='',last='';
 for(let col=0;col<cols;col++){
  const top=color(col*cw,0),bottom=color(col*cw,1);
  const style=top===bottom?`\x1b[48;5;${bottom}m`:`\x1b[38;5;${top};48;5;${bottom}m`;
  if(style!==last)line+=style;
  last=style;line+=top===bottom?' ':'▀';
 }
 return line+'\x1b[0m';
}

export class MotionPreview {
 rows=new Map();
 register(tiles,preview){
  for(let i=0;i<tiles.length;i++){
   if(!preview[i])continue;
   this.rows.delete(tiles[i]);this.rows.set(tiles[i],preview[i]);
  }
  while(this.rows.size>512)this.rows.delete(this.rows.keys().next().value);
 }
 attach(tui){
  let timer,painted=false;
  const motion={
   wheel:()=>{
    if(!this.rows.size)return;
    clearTimeout(timer);
    timer=setTimeout(()=>{
     timer=undefined;
     if(painted && tui.sixelMotion===motion) (tui.requestViewRender??tui.requestRender).call(tui);
     painted=false;
    },180);
    timer.unref?.();
   },
   paint:screen=>{
    if(!timer)return screen;
    return screen.map(line=>{
     const start=line.indexOf('\x1bP0;0;q');if(start<0)return line;
     const end=line.indexOf('\x1b\\',start);if(end<0)return line;
     const quick=this.rows.get(line.slice(start,end+2));if(!quick)return line;
     painted=true;
     return line.slice(0,start)+quick+line.slice(end+2);
    });
   },
  };
  tui.sixelMotion=motion;
  return ()=>{clearTimeout(timer);if(tui.sixelMotion===motion)tui.sixelMotion=undefined;};
 }
}
