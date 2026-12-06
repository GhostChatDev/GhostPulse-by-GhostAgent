// Render a PNG as ASCII through ImageMagick's PGM output so a picture can be described.
import { execFileSync } from 'node:child_process';
const [file, w = '96', crop = ''] = process.argv.slice(2);
const args = [file];
if (crop) args.push('-crop', crop);
args.push('-resize', `${w}x`, '-colorspace', 'gray', '-depth', '8', 'pgm:-');
const buf = execFileSync('convert', args, { maxBuffer: 1 << 26 });
let p = 0;
const tok = () => { while (buf[p] === 32 || buf[p] === 10 || buf[p] === 13) p++; const s = p; while (p < buf.length && buf[p] > 32) p++; return buf.toString('latin1', s, p); };
tok(); const W = +tok(); const H = +tok(); tok(); p++;
const px = buf.subarray(p);
const glyph = ' .:-=+*#%@';
console.log(`${file} ${W}x${H}`);
for (let y = 0; y < H; y++) {
  let s = '';
  for (let x = 0; x < W; x++) s += glyph[Math.min(9, Math.floor((255 - px[y * W + x]) / 25.6))];
  console.log(s.replace(/\s+$/, ''));
}
