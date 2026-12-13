// Generate a native multi-size 32-bit Windows icon from Luma's wave motif.
const fs = require('node:fs');
const sizes = [16, 24, 32, 48, 64, 128, 256];
const h = Buffer.alloc(6 + sizes.length * 16);
h.writeUInt16LE(1, 2);
h.writeUInt16LE(sizes.length, 4);
let offset = h.length;
const out = [h];
for (const [i, n] of sizes.entries()) {
  const b = Buffer.alloc(40 + n * n * 4 + n * 4 * Math.ceil(n / 32)),
    k = 6 + i * 16;
  h[k] = h[k + 1] = n;
  h.writeUInt16LE(1, k + 4);
  h.writeUInt16LE(32, k + 6);
  h.writeUInt32LE(b.length, k + 8);
  h.writeUInt32LE(offset, k + 12);
  offset += b.length;
  b.writeUInt32LE(40);
  b.writeUInt32LE(n, 4);
  b.writeUInt32LE(n * 2, 8);
  b.writeUInt16LE(1, 12);
  b.writeUInt16LE(32, 14);
  for (let y = 0; y < n; y++)
    for (let x = 0; x < n; x++) {
      let r = 0,
        g = 0,
        bl = 0,
        a = 0;
      for (let v = 0; v < 4; v++)
        for (let u = 0; u < 4; u++) {
          const X = (x + (u + 0.5) / 4) / n,
            Y = (y + (v + 0.5) / 4) / n;
          if (((X - 0.5) / 0.476) ** 6 + ((Y - 0.5) / 0.476) ** 6 > 1) continue;
          let c = [255, 100 + 120 * X, 42 + 100 * X];
          if (Y > 0.19 + 0.4 * X + 0.09 * Math.sin(X * 6)) c = [253, 56 + 60 * X, 75 + 107 * X];
          if (Y > 0.38 + 0.38 * X + 0.11 * Math.sin(X * 5.2)) c = [68 + 113 * X, 29, 181 + 49 * X];
          if (Y > 0.67 - 0.14 * Math.cos(X * 5.6)) c = [21, 89 + 132 * X, 255];
          if (Y > 0.85 - 0.12 * Math.cos(X * 5.6)) c = [5, 23 + 117 * X, 117 + 119 * X];
          r += c[0];
          g += c[1];
          bl += c[2];
          a++;
        }
      const p = 40 + ((n - y - 1) * n + x) * 4;
      b[p] = bl / a;
      b[p + 1] = g / a;
      b[p + 2] = r / a;
      b[p + 3] = (255 * a) / 16;
    }
  out.push(b);
}
fs.writeFileSync('assets/luma.ico', Buffer.concat(out));
