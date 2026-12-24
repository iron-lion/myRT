(() => {
  const D = DATA, T = THEME, N = D.n;
  const root = document.documentElement.style;
  root.setProperty('--bg', T.background);
  root.setProperty('--fg', T.ui.fg);
  root.setProperty('--panel', T.ui.panel);
  root.setProperty('--border', T.ui.border);
  root.setProperty('--font', T.ui.font);

  const cv = document.getElementById('c'), ctx = cv.getContext('2d');
  const $q = document.getElementById('q'), $res = document.getElementById('results'), $info = document.getElementById('info');
  const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
  const smooth = (k, a, b) => { const t = clamp((k - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };

  // Reverse CSR (cited -> citing), O(N+E), built once.
  const roff = new Int32Array(N + 2), rto = new Int32Array(D.to.length);
  for (const t of D.to) roff[t + 2]++;
  for (let i = 2; i < roff.length; i++) roff[i] += roff[i - 1];
  for (let i = 0; i < N; i++) for (let e = D.off[i]; e < D.off[i + 1]; e++) rto[roff[D.to[e] + 1]++] = i;
  // After the fill, roff[i]..roff[i+1] spans in-neighbors of i.

  const SYM = { circle: '●', diamond: '◆', triangle: '▲', square: '■' };
  const YM = D.ymap;
  const yOf = yr => (YM[0] - Math.max(yr, YM[1])) * YM[2] + (yr < YM[1] ? YM[2] * YM[3] * Math.log(1 + YM[1] - yr) : 0);
  const colors = D.beams.map(b => b.color);
  const view = { x: 0, y: 0, k: 1 }; let k0 = 1;   // k0 = fit zoom; all thresholds are relative to it (zr = k/k0)           // screen = (world - view) * k
  let W = 0, H = 0, dpr = 1, sel = -1, hover = -1, matches = null, dirty = true;

  // Pan limits: the view can't leave the data's bounding box (nodes + beam extents) plus a margin.
  let bounds = [0, 0, 1, 1];
  function clampView() {
    const vw = W / view.k, vh = H / view.k, m = T.view.margin;
    const lo = (a, b, v) => (b - a <= v ? (a + b) / 2 - v / 2 : null);       // bounds smaller than view: center them
    const bx0 = bounds[0] - m, bx1 = bounds[2] + m, by0 = bounds[1] - m, by1 = bounds[3] + m;
    view.x = lo(bx0, bx1, vw) ?? clamp(view.x, bx0, bx1 - vw);
    view.y = lo(by0, by1, vh) ?? clamp(view.y, by0, by1 - vh);
  }

  function resize() {
    dpr = devicePixelRatio || 1; W = innerWidth; H = innerHeight;
    cv.width = W * dpr; cv.height = H * dpr; dirty = true;
  }
  function fit() {
    let x0 = 1e9, y0 = 1e9, x1 = -1e9, y1 = -1e9;
    for (let i = 0; i < N; i++) { x0 = Math.min(x0, D.x[i]); x1 = Math.max(x1, D.x[i]); y0 = Math.min(y0, D.y[i]); y1 = Math.max(y1, D.y[i]); }
    view.k = k0 = Math.min(W / (x1 - x0 + 400), H / (y1 - y0 + 400));
    for (const b of D.beams) if (b.pts.length >= 4) { y0 = Math.min(y0, b.pts[1]); y1 = Math.max(y1, b.pts[3]); x0 = Math.min(x0, b.pts[0]); x1 = Math.max(x1, b.pts[0]); }
    bounds = [x0, y0, x1, y1];
    view.x = (x0 + x1) / 2 - W / 2 / view.k; view.y = (y0 + y1) / 2 - H / 2 / view.k; clampView();
  }
  const sx = x => (x - view.x) * view.k, sy = y => (y - view.y) * view.k;

  // Roles relative to the selected node: 1 = selected, 2 = reference (cited by it), 3 = citer (cites it).
  const roles = new Int8Array(N);
  function setRoles(i) {
    roles.fill(0); if (i < 0) return;
    roles[i] = 1;
    for (let e = D.off[i]; e < D.off[i + 1]; e++) roles[D.to[e]] = 2;
    for (let e = roff[i]; e < roff[i + 1]; e++) roles[rto[e]] = 3;
  }
  const HL = T.highlight, ROLE = [null, HL.selected, HL.refs, HL.citedBy];
  function shape(type, x, y, r) {
    ctx.beginPath();
    if (type === 'diamond') { ctx.moveTo(x, y - r * 1.3); ctx.lineTo(x + r * 1.3, y); ctx.lineTo(x, y + r * 1.3); ctx.lineTo(x - r * 1.3, y); ctx.closePath(); }
    else if (type === 'triangle') { ctx.moveTo(x, y - r * 1.3); ctx.lineTo(x + r * 1.2, y + r); ctx.lineTo(x - r * 1.2, y + r); ctx.closePath(); }
    else if (type === 'square') ctx.rect(x - r, y - r, r * 2, r * 2);
    else ctx.arc(x, y, r, 0, 6.2832);
    ctx.fill();
  }

  // Multi-line, word-wrapped titles (cached per node; font and width come from the theme).
  const wrapCache = [new Array(N), new Array(N)];   // [regular, bold]
  function wrapped(i, bold) {
    const cache = wrapCache[bold ? 1 : 0];
    if (cache[i]) return cache[i];
    const maxW = T.node.labelWidth, maxL = T.node.labelLines, lines = [];
    let cur = '';
    for (const w of D.title[i].split(/\s+/)) {
      const t = cur ? cur + ' ' + w : w;
      if (cur && ctx.measureText(t).width > maxW) { lines.push(cur); cur = w; } else cur = t;
    }
    if (cur) lines.push(cur);
    if (lines.length > maxL) { lines.length = maxL; lines[maxL - 1] = lines[maxL - 1].replace(/\s*\S*$/, '') + '…'; }
    let w = 0; for (const l of lines) w = Math.max(w, ctx.measureText(l).width);
    return (cache[i] = { lines, w });
  }

  // Glitter drifting up along each beam. Deterministic per-particle seeds; positions are a pure function of time.
  const SP = T.sparkle, still = typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;
  const rnd = (a, b) => { const v = Math.sin(a * 127.1 + b * 311.7) * 43758.5453; return v - Math.floor(v); };
  let anim = false;
  // Soft vertical band: horizontal gaussian-ish gradient filled over the whole viewport height.
  const rgbCache = {};
  const rgb = c => rgbCache[c] || (rgbCache[c] = [1, 3, 5].map(i => parseInt(c.slice(i, i + 2), 16)));
  function glowBand(cx, width, color, alpha, white) {
    if (alpha < 0.004 || width < 0.5) return;
    const [r, g, b] = rgb(color).map(v => Math.round(v + (255 - v) * white));
    const gr = ctx.createLinearGradient(cx - width / 2, 0, cx + width / 2, 0);
    for (let i = 0; i <= 10; i++) { const u = (i / 10 - 0.5) * 2, v = Math.exp(-Math.pow(u * T.beam.falloff, 2)); gr.addColorStop(i / 10, `rgba(${r},${g},${b},${Math.min(1, alpha * v).toFixed(4)})`); }
    ctx.globalAlpha = 1; ctx.fillStyle = gr; ctx.fillRect(cx - width / 2, -60, width, H + 120);
  }
  function sparkles(bi, b, w, a, t) {
    const p = b.pts, ytop = -20, ybot = H + 20, len = ybot - ytop;   // screen-space: sparkles run the full viewport height
    const n = Math.min(SP.max, Math.floor(len / SP.spacing * (1 + b.h * 0.5)));
    ctx.shadowColor = b.color; ctx.shadowBlur = SP.blur;
    for (let j = 0; j < n; j++) {
      const sd = rnd(bi + 1, j + 1), ph = (t * SP.speed * (0.6 + 0.8 * rnd(j, bi + 7)) + sd) % 1;   // 0 = bottom (old), 1 = top (new)
      const y = ybot - len * ph;
      if (y < -10 || y > H + 10) continue;
      const x = sx(p[0]) + (rnd(j + 3, bi + 5) * 2 - 1) * w * 0.42 + Math.sin(t * 1.3 + sd * 40) * w * 0.04;
      const tw = 0.5 + 0.5 * Math.sin(t * (2 + 3 * sd) + j * 7);                                    // twinkle
      ctx.globalAlpha = SP.alpha * a * tw * Math.sin(Math.PI * ph);                                  // fade in/out along the beam
      ctx.fillStyle = SP.color;
      ctx.beginPath(); ctx.arc(x, y, SP.size * (0.5 + rnd(j + 9, bi + 2)) * (0.6 + 0.4 * tw), 0, 6.2832); ctx.fill();
    }
    ctx.shadowBlur = 0;
  }

  function draw() {
    dirty = false; anim = false;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.globalCompositeOperation = 'source-over';
    ctx.fillStyle = T.background; ctx.fillRect(0, 0, W, H);
    ctx.globalCompositeOperation = 'lighter';
    const k = view.k, hasSel = sel >= 0;

    // Year axis (newer = up). Years before the pivot are on a log scale (mirrors compile.y_of).
    const zr = k / k0, ypy = D.ypy * k;
    if (T.axis) {
      let step = 1; for (const c of [1, 2, 5, 10, 20]) { step = c; if (ypy * c >= 48) break; }
      ctx.font = `${T.axis.size}px ${T.ui.font}`; ctx.fillStyle = T.ui.fg; ctx.strokeStyle = T.ui.fg; ctx.lineWidth = 1;
      const tick = (yr, text, noLabel) => {
        const y = sy(yOf(yr)); if (y < -10 || y > H + 10) return;
        ctx.globalAlpha = T.axis.alpha * (noLabel ? 2 : 1); ctx.beginPath(); ctx.moveTo(0, y); ctx.lineTo(W, y); ctx.stroke();
        if (noLabel) return;
        ctx.globalAlpha = T.axis.labelAlpha; ctx.textAlign = 'right'; ctx.fillText(text || yr, W - 14, y - 5); ctx.textAlign = 'left';
      };
      for (let yr = YM[0]; yr > Math.max(D.years[0], YM[1]); yr--) if ((YM[0] - yr) % step === 0) tick(yr);   // the pivot year itself gets no mark
      if (D.years[0] < YM[1]) {
        tick(YM[1]);   // the pivot year, where the log scale starts
        let last = sy(yOf(YM[1]));
        for (let yr = YM[1] - 1; yr >= D.years[0]; yr--) {
          if (yr % 10) continue;
          const y = sy(yOf(yr)); if (Math.abs(y - last) < 36) continue;
          tick(yr); last = y;
        }
      }
    }

    // Beams: one per theme; groups cross-fade into their children as zr grows (merge when zooming out).
    const split = d => smooth(zr, T.beam.splitFrom * Math.pow(T.beam.splitStep, d), T.beam.splitTo * Math.pow(T.beam.splitStep, d));
    const fin = 1 - smooth(zr, T.beam.fadeFrom, T.beam.fadeTo);
    if (fin > 0.01) {
      ctx.lineCap = 'round'; ctx.textAlign = 'center';
      const t = performance.now() / 1000;
      for (let bi = 0; bi < D.beams.length; bi++) {
        const b = D.beams[bi], p = b.pts; if (p.length < 4) continue;
        const a = fin * (b.parent < 0 ? 1 : split(D.beams[b.parent].depth)) * (b.h > 0 ? 1 - split(b.depth) : 1);
        if (a < 0.01) continue;
        const w = Math.max(T.beam.minWidth, (T.beam.width + b.span * T.beam.spanFactor) * k);   // never thinner than minWidth px
        const bx = sx(p[0]); if (bx < -w * T.beam.haloScale || bx > W + w * T.beam.haloScale) continue;   // beams are infinite: full viewport height
        const pulse = 1 + T.beam.pulse * Math.sin(t * 0.9 + bi * 1.7);
        glowBand(bx, w * T.beam.haloScale, b.color, T.beam.haloAlpha * a * pulse, 0);       // wide soft halo
        glowBand(bx, w, b.color, T.beam.alpha * a * pulse, 0);                                // body
        glowBand(bx, Math.max(T.beam.coreWidth, w * T.beam.coreFrac), b.color, T.beam.coreAlpha * a, T.beam.coreWhite); // hot core
        // Topic name on a translucent dark plate (normal blending, so it actually darkens what is behind it).
        const fs = T.beam.labelSize * (1 + T.beam.labelGrow * b.h), ly = Math.max(sy(b.ly) - 8, 24 + fs * 0.5);
        ctx.globalCompositeOperation = 'source-over';
        ctx.font = `600 ${fs}px ${T.ui.font}`;
        const tw = ctx.measureText(b.label).width, px = T.beam.labelPad, bh = fs * 1.5, bw = tw + px * 2, bxl = bx - bw / 2, byt = ly - fs * 1.05;
        ctx.globalAlpha = a; ctx.fillStyle = T.beam.labelBg;
        ctx.beginPath(); ctx.moveTo(bxl + 6, byt); ctx.arcTo(bxl + bw, byt, bxl + bw, byt + bh, 6); ctx.arcTo(bxl + bw, byt + bh, bxl, byt + bh, 6);
        ctx.arcTo(bxl, byt + bh, bxl, byt, 6); ctx.arcTo(bxl, byt, bxl + bw, byt, 6); ctx.closePath(); ctx.fill();
        ctx.strokeStyle = b.color; ctx.globalAlpha = a * T.beam.labelBorder; ctx.lineWidth = 1; ctx.stroke();
        ctx.globalAlpha = Math.min(1, 0.95 * a); ctx.fillStyle = b.color;
        ctx.fillText(b.label, bx, ly);
        ctx.globalCompositeOperation = 'lighter';
        if (SP && SP.enabled && !still) { sparkles(bi, b, w, a, t); anim = true; }
      }
      ctx.shadowBlur = 0; ctx.textAlign = 'left';
    }

    // Edges. By default all edges share one neutral color; edges of own papers are brighter than edges between
    // related works. Own->own citations get their special color only for the selected paper (below).
    const ea = smooth(zr, T.edge.fadeFrom, T.edge.fadeTo);
    const edge = (i, j, alpha, color, w) => {
      const ax = sx(D.x[i]), ay = sy(D.y[i]), bx = sx(D.x[j]), by = sy(D.y[j]);
      if ((ax < 0 && bx < 0) || (ax > W && bx > W) || (ay < 0 && by < 0) || (ay > H && by > H)) return;
      ctx.globalAlpha = alpha; ctx.strokeStyle = color; ctx.lineWidth = w;
      const mx = (ax + bx) / 2 - (by - ay) * T.edge.curve, my = (ay + by) / 2 + (bx - ax) * T.edge.curve;
      ctx.beginPath(); ctx.moveTo(ax, ay); ctx.quadraticCurveTo(mx, my, bx, by); ctx.stroke();
    };
    if (ea > 0.01) {
      for (let i = 0; i < N; i++) for (let e = D.off[i]; e < D.off[i + 1]; e++) {
        const j = D.to[e]; if (i === sel || j === sel) continue;
        const own = D.mine[i] || D.mine[j];
        edge(i, j, T.edge.alpha * ea * (hasSel ? T.dim : (own ? 1 : T.edge.relatedFactor)), T.edge.color, T.edge.width);
      }
    }
    if (hasSel) {   // the selection's own citation lines are always shown, whatever the zoom
      const selMine = D.mine[sel] === 1, w = T.edge.width * 1.6;
      for (let e = D.off[sel]; e < D.off[sel + 1]; e++) {
        const j = D.to[e], mm = selMine && D.mine[j];
        edge(sel, j, HL.alpha, mm ? T.edge.mineColor : HL.refs.color, mm ? w * T.edge.mineWidth : w);
      }
      for (let e = roff[sel]; e < roff[sel + 1]; e++) {
        const j = rto[e], mm = selMine && D.mine[j];
        edge(j, sel, HL.alpha, mm ? T.edge.mineColor : HL.citedBy.color, mm ? w * T.edge.mineWidth : w);
      }
    }

    // Nodes. Default: own papers bright, related landmarks muted. Selection: roles get shapes/colors.
    const labs = [];
    for (let i = 0; i < N; i++) {
      const mine = D.mine[i] === 1, role = roles[i], hit = matches && matches.has(i);
      const visible = role > 0 || hit || mine || zr >= T.node.showFrom;
      if (!visible) continue;
      const x = sx(D.x[i]), y = sy(D.y[i]);
      if (x < -20 || x > W + 20 || y < -20 || y > H + 20) continue;
      const c = colors[D.theme[i]];
      let r = mine ? T.node.mineRadius : T.node.radius, fill = c, type = 'circle', a = mine ? 1 : T.node.relatedAlpha;
      if (hasSel) a = role ? 1 : T.dim;
      if (role) { const R = ROLE[role]; fill = R.color; type = R.shape; r *= role === 1 ? 1.5 : 1.25; }
      if (hit) { fill = HL.color; r *= 1.5; a = 1; }
      ctx.globalAlpha = a; ctx.fillStyle = fill; ctx.shadowColor = role ? fill : c; ctx.shadowBlur = T.node.glow * (mine || role ? 1 : 0.4);
      shape(type, x, y, r);
      ctx.shadowBlur = 0;
      const forced = role || hit || i === hover;
      if (forced || (a > 0.5 && zr >= (mine ? T.node.mineLabelFrom : T.node.labelFrom)))
        labs.push({ i, x, r, y, forced, left: x < D.beams[D.theme[i]].pts[0], a: forced ? 0.95 : a * 0.9, fill: role > 1 ? fill : T.ui.fg,
                    prio: forced ? 3 : mine ? 2 : 1, deg: D.off[i + 1] - D.off[i] + roff[i + 1] - roff[i] });
    }

    // Labels: greedy placement, most important first. A label that overlaps an already-placed one is shifted
    // up/down in whole line steps; if no free slot exists it is hidden (unless it is selected/hovered/matched).
    labs.sort((p, q) => q.prio - p.prio || q.deg - p.deg || p.i - q.i);
    ctx.font = `${T.node.labelSize}px ${T.ui.font}`;
    const lh = T.node.labelSize * 1.25, CELL = 96, grid = new Map(), SHIFTS = [0, 1, -1, 2, -2, 3, -3, 4, -4, 5, -5, 6, -6, 7, -7, 8, -8];
    const cells = b => { const o = []; for (let cx = Math.floor(b[0] / CELL); cx <= Math.floor(b[2] / CELL); cx++) for (let cy = Math.floor(b[1] / CELL); cy <= Math.floor(b[3] / CELL); cy++) o.push(cx * 65536 + cy); return o; };
    const free = b => { for (const c of cells(b)) { const l = grid.get(c); if (l) for (const o of l) if (b[0] < o[2] && b[2] > o[0] && b[1] < o[3] && b[3] > o[1]) return false; } return true; };
    // Side: a node left of its beam's center gets a right-aligned label on its left; otherwise on its right.
    // The side is never flipped: if no free slot exists on it, the label is hidden (until zoomed in).
    for (const L of labs) {
      const bold = L.i === hover;   // hovered title is bold (measured bold so the box fits)
      ctx.font = `${bold ? '700 ' : ''}${T.node.labelSize}px ${T.ui.font}`;
      const { lines, w } = wrapped(L.i, bold), h = lines.length * lh;
      let box = null, left = L.left;
      for (const side of [L.left]) {   // strict: never flip to the other side
        const ax = side ? L.x - L.r - 5 : L.x + L.r + 5;           // text anchor x
        for (const sh of SHIFTS) {
          const top = L.y - h / 2 + sh * lh, b = side ? [ax - w - 2, top, ax + 2, top + h] : [ax - 2, top, ax + w + 2, top + h];
          if (free(b)) { box = b; left = side; break; }
        }
        if (box) break;
      }
      if (!box) {
        if (!L.forced) continue;
        const ax = L.left ? L.x - L.r - 5 : L.x + L.r + 5;
        box = L.left ? [ax - w - 2, L.y - h / 2, ax + 2, L.y + h / 2] : [ax - 2, L.y - h / 2, ax + w + 2, L.y + h / 2];
      }
      for (const c of cells(box)) { let l = grid.get(c); if (!l) grid.set(c, l = []); l.push(box); }
      ctx.globalAlpha = L.a; ctx.fillStyle = L.fill; ctx.textAlign = left ? 'right' : 'left';
      const tx = left ? box[2] - 2 : box[0] + 2;
      for (let l = 0; l < lines.length; l++) ctx.fillText(lines[l], tx, box[1] + (l + 0.8) * lh);
    }
    ctx.textAlign = 'left';
    ctx.globalAlpha = 1; ctx.globalCompositeOperation = 'source-over';
    if (hasSel) placeInfo();
  }

  // Info box sits right next to the selected node, on the side opposite its title label, and follows pan/zoom.
  function placeInfo() {
    const x = sx(D.x[sel]), y = sy(D.y[sel]), w = $info.offsetWidth, h = $info.offsetHeight, gap = T.node.mineRadius * 1.6 + 12;
    const labelLeft = D.x[sel] < D.beams[D.theme[sel]].pts[0];
    let px = labelLeft ? x + gap : x - gap - w;
    if (px < 8 || px + w > W - 8) px = labelLeft ? x - gap - w : x + gap;       // flip if it does not fit
    $info.style.left = clamp(px, 8, Math.max(8, W - w - 8)) + 'px';
    $info.style.top = clamp(y - 24, 8, Math.max(8, H - h - 8)) + 'px';
  }

  function loop() { if (dirty || anim) draw(); requestAnimationFrame(loop); }

  function pick(mx, my) {            // linear scan; fine up to tens of thousands of nodes
    let best = -1, bd = 14 * 14;
    for (let i = 0; i < N; i++) {
      const dx = sx(D.x[i]) - mx, dy = sy(D.y[i]) - my, d = dx * dx + dy * dy;
      if (d < bd) { bd = d; best = i; }
    }
    return best;
  }

  function select(i) {
    sel = i; setRoles(i); dirty = true;
    if (i < 0) { $info.style.display = 'none'; return; }
    const esc = s => s.replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
    const nOut = D.off[i + 1] - D.off[i], nIn = roff[i + 1] - roff[i];
    const link = D.url[i] ? ` · <a href="${encodeURI(D.url[i])}" target="_blank" rel="noopener">open</a>` : '';
    const sym = (R, n, label) => `<span style="color:${R.color}">${SYM[R.shape]}</span> ${label} (${n})`;
    $info.innerHTML = `<b>${esc(D.title[i])}</b><br>${esc(D.authors[i])} (${D.year[i]})<br>` +
      `<i>${esc(D.beams[D.theme[i]].label)}</i>${link}<div class="legend">${sym(HL.refs, nOut, 'cited by this')} &nbsp; ${sym(HL.citedBy, nIn, 'cites this')}</div><div id="rel"></div>`;
    const $rel = $info.querySelector('#rel');
    for (const [list, R] of [[Array.from({ length: nOut }, (_, e) => D.to[D.off[i] + e]), HL.refs], [Array.from({ length: nIn }, (_, e) => rto[roff[i] + e]), HL.citedBy]]) {
      for (const j of list) {
        const d = document.createElement('div'); d.textContent = `${D.year[j]} · ${D.title[j]}`; d.style.color = R.color;
        d.onclick = () => flyTo(j); $rel.appendChild(d);
      }
    }
    $info.style.display = 'block';
  }
  function flyTo(i) {
    view.k = clamp(Math.max(view.k, k0 * T.node.labelFrom * 1.2), k0 * T.view.minZoom, k0 * T.view.maxZoom);
    view.x = D.x[i] - W / 2 / view.k; view.y = D.y[i] - H / 2 / view.k; clampView(); select(i);
  }

  // Interaction
  let drag = null, moved = false;
  cv.addEventListener('pointerdown', e => { drag = { x: e.clientX, y: e.clientY }; moved = false; cv.setPointerCapture(e.pointerId); });
  cv.addEventListener('pointermove', e => {
    if (drag) {
      view.x -= (e.clientX - drag.x) / view.k; view.y -= (e.clientY - drag.y) / view.k;
      drag = { x: e.clientX, y: e.clientY }; moved = true; dirty = true; clampView();
    } else { const h = pick(e.clientX, e.clientY); if (h !== hover) { hover = h; dirty = true; } }
  });
  cv.addEventListener('pointerup', e => { if (!moved) select(pick(e.clientX, e.clientY)); drag = null; });
  cv.addEventListener('wheel', e => {
    e.preventDefault();
    const f = Math.exp(-e.deltaY * 0.0015), nk = clamp(view.k * f, k0 * T.view.minZoom, k0 * T.view.maxZoom);
    const wx = view.x + e.clientX / view.k, wy = view.y + e.clientY / view.k;
    view.k = nk; view.x = wx - e.clientX / nk; view.y = wy - e.clientY / nk; clampView(); dirty = true;
  }, { passive: false });
  addEventListener('resize', resize);

  // Search: single linear scan over the precomputed lowercase strings.
  $q.addEventListener('input', () => {
    const q = $q.value.trim().toLowerCase(); $res.textContent = '';
    if (!q) { matches = null; dirty = true; return; }
    const terms = q.split(/\s+/); matches = new Set();
    for (let i = 0; i < N; i++) { const s = D.search[i]; if (terms.every(t => s.includes(t))) matches.add(i); }
    let shown = 0;
    for (const i of matches) {
      if (shown++ >= 8) break;
      const d = document.createElement('div'); d.textContent = `${D.year[i]} · ${D.title[i]}`;
      d.onclick = () => flyTo(i); $res.appendChild(d);
    }
    dirty = true;
  });

  resize(); fit(); loop();
})();
