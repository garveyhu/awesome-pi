// Pure rendering and history helpers. No network, clipboard access or terminal writes.
export const clean = value => String(value ?? '').replace(/\x1b(?:\[[0-?]*[ -/]*[@-~]|\][^\x07]*(?:\x07|$))/g, '').replace(/[\x00-\x1f\x7f-\x9f]/g, '');

export function buildFooter({code, percent, model, cwd = '', home = ''}, style) {
 const dim = text => style('dim', text);
 const sep = dim(' | ');
 let dir = clean(cwd);
 if (home && (dir === home || dir.startsWith(home + '/'))) dir = '~' + dir.slice(home.length);
 const slash = dir.lastIndexOf('/');
 const path = slash >= 0 && slash < dir.length - 1 ? dim(dir.slice(0, slash + 1)) + dir.slice(slash + 1) : dir;
 const known = typeof percent === 'number' && Number.isFinite(percent);
 const color = known && percent >= 85 ? 'error' : known && percent >= 70 ? 'warning' : 'dim';
 const context = dim('ctx: ') + style(color, known ? `${Math.round(percent)}%` : '--');
 return [code ? dim(clean(code)) : '', context, model ? dim(clean(model)) : '', path].filter(Boolean).join(sep);
}

const placeholders = text => [...new Set((text.match(/\[#image \d+\]/g) ?? []))];
export class PreviewIndex {
 previews = new Map();
 pending = [];
 waiting = new Map();
 latest = [];
 seenUsers = new Set();
 version = 0;
 clear() { this.previews.clear(); this.waiting.clear(); this.pending = []; this.latest = []; this.seenUsers.clear(); this.version++; }
 rebuild(entries) {
  this.clear();
  for (const entry of entries) {
   if (entry.type === 'message') this.observe(entry.message);
   else if (entry.type === 'custom_message') this.observe({...entry, role:'custom', timestamp:Date.parse(entry.timestamp)});
  }
 }
 observe(message) {
  if (message.role === 'user' && Array.isArray(message.content)) {
   const key = message.timestamp ?? message;
   if (this.seenUsers.has(key)) return;
   this.seenUsers.add(key);
   const images = message.content.filter(part => part.type === 'image');
   if (!images.length) return;
   this.latest = images;
   const tags = placeholders(message.content.filter(part => part.type === 'text').map(part => part.text).join('\n'));
   if (!tags.length || images.length<tags.length) return;
   const tagKey=JSON.stringify(tags);
   const attachments=images.slice(-tags.length);
   // Queued input emits the preview BEFORE the user message. Match one
   // occurrence at a time, even when the same tags recur after /reload.
   for (const [timestamp,wanted] of this.waiting) {
    if (wanted!==tagKey) continue;
    this.waiting.delete(timestamp);
    this.previews.set(timestamp,attachments);
    this.version++;
    return;
   }
   this.pending.push({tagKey,images:attachments});
   if (this.pending.length > 64) this.pending.shift();
  } else if (message.role === 'custom' && message.customType === 'image-paste-preview') {
   const {timestamp}=message;
   if (this.previews.has(timestamp) || this.waiting.has(timestamp)) return;
   const tags=message.details?.placeholders;
   if (!Array.isArray(tags) || !tags.length) return;
   const tagKey=JSON.stringify(tags);
   const at=this.pending.findIndex(item=>item.tagKey===tagKey);
   if (at>=0) {this.previews.set(timestamp,this.pending.splice(at,1)[0].images);this.version++;}
   else {
    this.waiting.set(timestamp,tagKey);
    if (this.waiting.size>64) this.waiting.delete(this.waiting.keys().next().value);
   }
  }
 }
 get(message) { return this.previews.get(message.timestamp) ?? []; }
}

export function renderThumbnail(base64, {columns, maxRows = 16, cell = {widthPx:9,heightPx:18}}, photon) {
 // Limit both encoded and decoded sizes before allocation in WASM.
 if (typeof base64 !== 'string' || base64.length > 16_000_000 || !/^[A-Za-z0-9+/]+={0,2}$/.test(base64)) throw new Error('invalid or oversized image');
 // The caller checks encoded-image dimensions with Pi's metadata parser before this function.
 let source, scaled;
 try {
  source = photon.PhotonImage.new_from_base64(base64);
  const width = source.get_width(), height = source.get_height();
  if (!width || !height || width * height > 16_777_216) throw new Error('image dimensions exceed preview limit');
  const rows = Math.max(1, Math.min(32, Math.floor(maxRows)));
  const cols = Math.max(1, Math.min(120, Math.floor(columns)));
  const ratio = Math.max(0.1, Math.min(10, cell.widthPx * 2 / cell.heightPx));
  const scale = Math.min(1, cols / width, rows * 2 / (height * ratio));
  const targetWidth = Math.max(1, Math.floor(width * scale));
  const targetHeight = Math.max(1, Math.floor(height * scale * ratio));
  scaled = photon.resize(source, targetWidth, targetHeight, photon.SamplingFilter.Triangle);
  const pixels = scaled.get_raw_pixels();
  const rgb = offset => {
   const alpha = pixels[offset+3] / 255;
   return [0,1,2].map(c => Math.round(pixels[offset+c] * alpha + 24 * (1-alpha))).join(';');
  };
  const lines = [];
  for (let y = 0; y < targetHeight; y += 2) {
   let line = '';
   for (let x = 0; x < targetWidth; x++) {
    const top = (y * targetWidth + x) * 4;
    const bottom = (Math.min(y+1,targetHeight-1) * targetWidth + x) * 4;
    line += `\x1b[38;2;${rgb(top)}m\x1b[48;2;${rgb(bottom)}m▀`;
   }
   lines.push(line + '\x1b[0m');
  }
  return lines;
 } finally { scaled?.free(); source?.free(); }
}
