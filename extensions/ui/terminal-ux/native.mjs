import {motionRow} from './motion.mjs';
// Each native image tile occupies exactly one terminal row. This avoids a
// multi-row image being erased or clipped by Pi's fullscreen row-by-row repaint.
export function nativeRowTiles(base64, {columns, maxRows=28, cell={widthPx:9,heightPx:18}}, photon, encode, motion) {
 if (typeof base64 !== 'string' || base64.length > 16_000_000 || !/^[A-Za-z0-9+/]+={0,2}$/.test(base64)) throw new Error('invalid or oversized image');
 const cw=Math.max(1,Math.min(64,Math.round(cell.widthPx)));
 const ch=Math.max(1,Math.min(128,Math.round(cell.heightPx)));
 const limitWidth=Math.max(1,Math.min(160,Math.floor(columns)))*cw;
 const limitHeight=Math.max(1,Math.min(64,Math.floor(maxRows)))*ch;
 let source, scaled;
 try {
  source=photon.PhotonImage.new_from_base64(base64);
  const sw=source.get_width(),sh=source.get_height();
  if(!sw||!sh||sw*sh>16_777_216) throw new Error('image dimensions exceed preview limit');
  const scale=Math.min(1,limitWidth/sw,limitHeight/sh);
  const width=Math.max(1,Math.floor(sw*scale)),height=Math.max(1,Math.floor(sh*scale));
  scaled=photon.resize(source,width,height,photon.SamplingFilter.Lanczos3);
  const pixels=scaled.get_raw_pixels();
  const encodeRow=encode.prepare ? encode.prepare(pixels,width,height) : encode;
  const cols=Math.ceil(width/cw),tileWidth=cols*cw;
  const lines=[];
  for(let y=0;y<height;y+=ch){
   if(motion)motion.push(motionRow(pixels,width,height,cw,ch,cols,y));
   // The indexed encoder already has the entire raster. Don't allocate and
   // fill another RGBA image per row when it only reads the index map.
   if(encodeRow.indexed){lines.push(encodeRow(null,tileWidth,ch,cols,y));continue;}
   const rgba=new Uint8Array(tileWidth*ch*4);
   for(let i=0;i<rgba.length;i+=4)rgba.set([24,24,24,255],i);
   for(let dy=0;dy<ch&&y+dy<height;dy++)rgba.set(pixels.subarray((y+dy)*width*4,(y+dy+1)*width*4),dy*tileWidth*4);
   lines.push(encodeRow(rgba,tileWidth,ch,cols,y));
  }
  return lines;
 } finally {scaled?.free();source?.free();}
}

// One palette and one non-dithered index map for the WHOLE image. The library's
// image2sixel mutates pixels and diffuses errors past row edges; doing that once
// per terminal strip creates visible text noise and inconsistent seam colours.
export function indexedSixelEncoder(sixel, getKDtree, encodeIndexed) {
 const encoder=()=>{throw new Error('prepare the whole image before encoding rows');};
 encoder.prepare=(pixels,width,height)=>{
  const flat=pixels.slice();
  for(let i=0;i<flat.length;i+=4){const a=flat[i+3]/255;for(let c=0;c<3;c++)flat[i+c]=Math.round(flat[i+c]*a+24*(1-a));flat[i+3]=255;}
  const palette=getKDtree(flat.slice(),256)[1].map(leaf=>leaf.est.rgba);
  const bg=sixel.toRGBA8888(24,24,24);
  if(!palette.includes(bg)){if(palette.length<256)palette.push(bg);else palette[palette.length-1]=bg;}
  const rgb=palette.map(sixel.fromRGBA8888);
  const exact=new Map(rgb.map((p,i)=>[(p[0]<<16)|(p[1]<<8)|p[2],i]));
  const cache=new Int16Array(32768).fill(-1);
  const nearest=(r,g,b)=>{
   const known=exact.get((r<<16)|(g<<8)|b);if(known!==undefined)return known;
   const key=((r>>3)<<10)|((g>>3)<<5)|(b>>3);if(cache[key]>=0)return cache[key];
   r=(r&248)+4;g=(g&248)+4;b=(b&248)+4;
   let best=0,distance=Infinity;
   for(let i=0;i<rgb.length;i++){const p=rgb[i],d=(r-p[0])**2+(g-p[1])**2+(b-p[2])**2;if(d<distance){distance=d;best=i;}}
   cache[key]=best;return best;
  };
  const indices=new Uint16Array(width*height);
  for(let i=0,p=0;i<indices.length;i++,p+=4)indices[i]=nearest(flat[p],flat[p+1],flat[p+2]);
  const background=exact.get(0x181818);
  const row=(_rgba,tileWidth,tileHeight,_cols,startY=0)=>{
   const tile=new Uint16Array(tileWidth*tileHeight).fill(background);
   for(let y=0;y<tileHeight&&startY+y<height;y++)tile.set(indices.subarray((startY+y)*width,(startY+y+1)*width),y*tileWidth);
   // Each tmux packet must be self-contained, but only needs the colors
   // actually referenced by this row. Remap indices without re-quantizing.
   const used=[],slots=new Int16Array(palette.length).fill(-1);
   for(let i=0;i<tile.length;i++){
    const id=tile[i];
    if(slots[id]<0){slots[id]=used.length;used.push(palette[id]);}
    tile[i]=slots[id];
   }
   return (sixel.introducer()+encodeIndexed(tile,tileWidth,tileHeight,used)+sixel.FINALIZER).replaceAll('\n','');
  };
  row.indexed=true;
  return row;
 };
 return encoder;
}
