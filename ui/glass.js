'use strict';

(() => {
  const NS = 'http://www.w3.org/2000/svg';
  const motion = motionPreference;
  const transparency = matchMedia('(prefers-reduced-transparency: reduce)');
  const maps = [];
  let built = false, tracking = false, frame = 0, target, previous, x, y, lastPoint;

  // Encode the inward normal of a rounded rectangle in the red and green
  // channels. The centre stays neutral. These small textures contain geometry
  // only. The compositor supplies the live backdrop for each control.
  function normals(w, h, radius, depth) {
    const canvas = document.createElement('canvas');
    canvas.width = w;
    canvas.height = h;
    const ctx = canvas.getContext('2d');
    const pixels = ctx.createImageData(w, h);
    for (let j = 0, i = 0; j < h; ++j) {
      for (let k = 0; k < w; ++k) {
        const u = k + .5 - w / 2, v = j + .5 - h / 2;
        const a = Math.abs(u) - w / 2 + radius;
        const b = Math.abs(v) - h / 2 + radius;
        const len = Math.hypot(Math.max(a, 0), Math.max(b, 0));
        const d = radius - len - Math.min(Math.max(a, b), 0);
        const t = Math.max(0, Math.min(1, 1 - d / depth));
        const bend = 124 * t * t * (3 - 2 * t);
        const nx = len > 0 ? Math.max(a, 0) / len : Number(a >= b);
        const ny = len > 0 ? Math.max(b, 0) / len : Number(a < b);
        pixels.data[i++] = 128 - Math.sign(u) * nx * bend;
        pixels.data[i++] = 128 - Math.sign(v) * ny * bend;
        pixels.data[i++] = 128;
        pixels.data[i++] = 255;
      }
    }
    ctx.putImageData(pixels, 0, 0);
    return canvas.toDataURL('image/png');
  }

  function prepareLenses() {
    if (built) return;
    built = true;
    if (!CSS.supports('backdrop-filter', 'blur(3px) url("#nm-lens")') ||
        typeof SVGFEDisplacementMapElement === 'undefined') return;
    const node = (name, attrs = {}) => {
      const el = document.createElementNS(NS, name);
      for (const [k,v] of Object.entries(attrs)) el.setAttribute(k, v);
      return el;
    };
    const svg = node('svg', {width:0, height:0, 'aria-hidden':'true', focusable:'false'});
    svg.style.cssText = 'position:absolute;pointer-events:none;overflow:hidden';
    const defs = node('defs');
    svg.append(defs);
    const bounds = {x:'0%', y:'0%', width:'100%', height:'100%'};
    // Keep filters off full-size windows. Share one map among all square
    // widgets and a wider map for the Dock. No animation or per-frame raster.
    const shapes = document.body.classList.contains('strip')
      ? [['dock',640,54,15,10,39]]
      : [['tile',160,160,34,23,55],['popup',246,218,18,16,36],['dock',640,54,15,10,39]];
    try {
      for (const [type,w,h,r,d,max] of shapes) {
        const id = 'nm-lens-' + type;
        const filter = node('filter', {id, ...bounds, 'color-interpolation-filters':'sRGB'});
        const map = node('feImage', {...bounds, preserveAspectRatio:'none',
          href:normals(w,h,r,d), result:'normal'});
        const bend = node('feDisplacementMap', {in:'SourceGraphic', in2:'normal',
          xChannelSelector:'R', yChannelSelector:'G', scale:0});
        filter.append(map, bend);
        defs.append(filter);
        maps.push({type, id, bend, max});
      }
      document.body.append(svg);
      for (const {type,id} of maps)
        document.body.style.setProperty('--lens-' + type, 'url("#' + id + '")');
    } catch {
      // Some WebView2 policies disable 2D canvas. Keep CSS blur and speculars.
      maps.length = 0;
    }
  }

  function shine() {
    frame = 0;
    if (previous !== target) {
      previous?.style.removeProperty('--glint');
      lastPoint = '';
      previous = target;
    }
    if (!target?.isConnected) return;
    const r = target.getBoundingClientRect();
    if (!r.width || !r.height) return;
    // Quantize the reflection, keeping updates local to a single small surface.
    const point = Math.round((x - r.left) / 4) * 4 + 'px ' +
      Math.round((y - r.top) / 4) * 4 + 'px';
    if (point !== lastPoint) target.style.setProperty('--glint', point);
    lastPoint = point;
  }
  function move(e) {
    if (e.buttons || e.pointerType === 'touch') return;
    const surface = e.target.closest?.('#dock, #bar, #popup.control, #popup.notices, #widgets .widget');
    if (!surface && !previous && !target) return;
    target = surface;
    x = e.clientX;
    y = e.clientY;
    if (!frame) frame = requestAnimationFrame(shine);
  }
  function clear() {
    if (frame) cancelAnimationFrame(frame);
    previous?.style.removeProperty('--glint');
    previous = target = null;
    frame = 0;
  }
  function track(on) {
    if (on === tracking) return;
    tracking = on;
    if (on) {
      document.addEventListener('pointermove', move, {passive:true});
      document.addEventListener('pointerleave', clear, {passive:true});
      window.addEventListener('blur', clear);
    } else {
      document.removeEventListener('pointermove', move);
      document.removeEventListener('pointerleave', clear);
      window.removeEventListener('blur', clear);
      clear();
    }
  }

  window.applyGlass = () => {
    document.body.classList.toggle('mac-pointer',!!prefs.macPointer);
    const strength = Number(prefs.glassStrength ?? 65);
    const amount = Math.min(100, Math.max(0, Number.isFinite(strength) ? strength : 65)) / 100;
    const solid = !!prefs.opaque || (prefs.followTransparency && transparency.matches);
    const enabled = amount > 0 && !solid;
    const body = document.body;
    body.classList.toggle('glassSolid', solid);
    body.classList.toggle('liquid', enabled);
    track(enabled && !reducedMotion());
    if (!enabled) return;
    body.style.setProperty('--liquid', amount);
    // Reserve the upper end of the slider for the clearer, more refractive
    // treatment. Avoid stacking opaque tints on top of a blurred surface.
    body.style.setProperty('--lg-clear', (amount*amount).toFixed(3));
    prepareLenses();
    for (const {bend, max} of maps) {
      const value = String(Math.round(max * amount * (.68+.32*amount)));
      if (bend.getAttribute('scale') !== value) bend.setAttribute('scale', value);
    }
  };
  motion.addEventListener('change', window.applyGlass);
  transparency.addEventListener('change', window.applyGlass);
})();
