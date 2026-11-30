/*
 * Loops renderer: draws a model as a stock-and-flow / causal-loop figure,
 * a behaviour-over-time chart and a loop-dominance ribbon, in the
 * william-teo.com figure style. Needs loops-engine.js first.
 */
(function () {
  'use strict';
  const L = (window.Loops = window.Loops || {});
  const E = L.engine;
  const NS = 'http://www.w3.org/2000/svg';
  const script = document.currentScript;
  L.base = script ? script.src.replace(/[^/]*$/, '') : '/loops/';

  // ------------------------------------------------------------ tokens
  const C = {
    ink: '#3a3a3a', soft: '#6b6b6b', grey: '#9a9a96', rule: '#e6e6e1', paper: '#ffffff',
    stock: '#f3f4f1', R: '#b7791f', B: '#0085a1', U: '#7a6a8f',
  };
  const SERIES = ['#2f3437', '#0085a1', '#b7791f', '#6c8a5b', '#8a6688', '#5b7a90'];
  const SERIF = "'Loops Lora', Lora, Georgia, serif";
  const SANS = "'Loops Sans', 'Open Sans', 'Helvetica Neue', Arial, sans-serif";
  const loopColor = (t) => (t === 'R' ? C.R : t === 'B' ? C.B : C.U);
  const nice = E.niceName;

  // ------------------------------------------------------------ helpers
  function el(tag, attrs, parent) {
    const e = document.createElementNS(NS, tag);
    for (const k in attrs) if (attrs[k] !== undefined && attrs[k] !== null) e.setAttribute(k, attrs[k]);
    if (parent) parent.appendChild(e);
    return e;
  }
  function h(tag, attrs, parent, text) {
    const e = document.createElement(tag);
    for (const k in attrs || {}) {
      if (k === 'class') e.className = attrs[k];
      else e.setAttribute(k, attrs[k]);
    }
    if (text !== undefined) e.textContent = text;
    if (parent) parent.appendChild(e);
    return e;
  }
  const ctx2d = document.createElement('canvas').getContext('2d');
  function textWidth(s, font) { ctx2d.font = font; return ctx2d.measureText(s).width; }
  const F = {
    node: 'italic 15px ' + SERIF,
    stock: 'italic 15.5px ' + SERIF,
    konst: 'italic 13px ' + SERIF,
    flow: 'italic 13.5px ' + SERIF,
  };
  const sub = (a, b) => ({ x: a.x - b.x, y: a.y - b.y });
  const add = (a, b) => ({ x: a.x + b.x, y: a.y + b.y });
  const mul = (a, k) => ({ x: a.x * k, y: a.y * k });
  const len = (a) => Math.hypot(a.x, a.y);
  const norm = (a) => { const l = len(a) || 1; return { x: a.x / l, y: a.y / l }; };
  const perp = (a) => ({ x: -a.y, y: a.x });
  const qpt = (p0, p1, p2, t) => ({
    x: (1 - t) * (1 - t) * p0.x + 2 * (1 - t) * t * p1.x + t * t * p2.x,
    y: (1 - t) * (1 - t) * p0.y + 2 * (1 - t) * t * p1.y + t * t * p2.y,
  });
  // control point of the sub-curve [u, v] of a quadratic (blossom)
  const qctl = (p0, p1, p2, u, v) => ({
    x: (1 - u) * (1 - v) * p0.x + ((1 - u) * v + u * (1 - v)) * p1.x + u * v * p2.x,
    y: (1 - u) * (1 - v) * p0.y + ((1 - u) * v + u * (1 - v)) * p1.y + u * v * p2.y,
  });
  const inBox = (p, b, pad) => Math.abs(p.x - b.x) <= b.w / 2 + pad && Math.abs(p.y - b.y) <= b.h / 2 + pad;
  function fmt(x) {
    const a = Math.abs(x);
    if (a < 5e-4) return '0';
    if (a >= 1e6) return x.toExponential(1);
    if (a >= 100) return x.toFixed(0);
    if (a >= 10) return x.toFixed(1);
    return x.toFixed(2);
  }
  function tickFmt(v) {
    const a = Math.abs(v);
    if (a >= 1e6 || (a > 0 && a < 1e-3)) return v.toExponential(0);
    return String(+v.toPrecision(6));
  }
  function niceTicks(lo, hi, n) {
    const span = hi - lo || 1;
    const raw = span / n;
    const mag = Math.pow(10, Math.floor(Math.log10(raw)));
    const step = [1, 2, 2.5, 5, 10].map((s) => s * mag).find((s) => span / s <= n) || 10 * mag;
    const out = [];
    for (let v = Math.ceil(lo / step) * step; v <= hi + step * 1e-9; v += step) out.push(+v.toFixed(10));
    return out;
  }

  // ------------------------------------------------------------ layout
  function autoLayout(nodes, kinds, links, flows, fixed) {
    const P = {};
    const free = nodes.filter((n) => !fixed[n]);
    const stocks = nodes.filter((n) => kinds[n] === 'stock');
    stocks.forEach((s, i) => { P[s] = fixed[s] || { x: 140 + i * 280, y: 140 + (i % 2) * 150 }; });
    nodes.forEach((n, i) => {
      if (P[n]) return;
      if (fixed[n]) { P[n] = fixed[n]; return; }
      const a = (i / nodes.length) * Math.PI * 2;
      P[n] = { x: 300 + 240 * Math.cos(a), y: 220 + 150 * Math.sin(a) };
    });
    const springs = links.map((l) => [l.from, l.to, 150]);
    for (const f of flows) {
      if (f.from) springs.push([f.name, f.from, 110]);
      if (f.to) springs.push([f.name, f.to, 110]);
    }
    for (let it = 0; it < 400; it++) {
      const D = {};
      nodes.forEach((n) => { D[n] = { x: 0, y: 0 }; });
      for (let i = 0; i < nodes.length; i++) {
        for (let j = i + 1; j < nodes.length; j++) {
          const a = nodes[i], b = nodes[j];
          const d = sub(P[a], P[b]);
          const l2 = Math.max(400, d.x * d.x + d.y * d.y);
          const f = 9000 / l2;
          const u = norm(d.x === 0 && d.y === 0 ? { x: 1, y: 0.3 } : d);
          D[a] = add(D[a], mul(u, f)); D[b] = sub(D[b], mul(u, f));
        }
      }
      for (const [a, b, rest] of springs) {
        if (!P[a] || !P[b]) continue;
        const d = sub(P[b], P[a]);
        const f = (len(d) - rest) * 0.04;
        const u = norm(d);
        D[a] = add(D[a], mul(u, f)); D[b] = sub(D[b], mul(u, f));
      }
      const cool = 1 - it / 400;
      for (const n of free) {
        const step = D[n];
        const l = len(step);
        const cap = 18 * cool + 1;
        P[n] = add(P[n], l > cap ? mul(step, cap / l) : step);
      }
    }
    // shift into positive space and snap
    let mx = Infinity, my = Infinity;
    nodes.forEach((n) => { mx = Math.min(mx, P[n].x); my = Math.min(my, P[n].y); });
    const out = {};
    nodes.forEach((n) => {
      out[n] = fixed[n] ? fixed[n] : { x: Math.round((P[n].x - mx + 90) / 5) * 5, y: Math.round((P[n].y - my + 60) / 5) * 5 };
    });
    return out;
  }

  // ------------------------------------------------------------ figure
  function Figure(host, text, opts) {
    this.host = host;
    this.opts = Object.assign({ controls: true, editable: false, animate: false, chart: true }, opts || {});
    this.overrides = {};
    this.drag = null;
    this.k = null;
    host.classList.add('lp-figure');
    this.diagramWrap = h('div', { class: 'lp-diagram-wrap' }, host);
    this.svg = el('svg', { class: 'lp-diagram', role: 'img' }, this.diagramWrap);
    this.chartWrap = h('div', { class: 'lp-chart-wrap' }, host);
    this.readout = h('p', { class: 'lp-readout', 'aria-live': 'polite' }, host);
    this.controls = h('div', { class: 'lp-controls' }, host);
    this.errorBox = h('div', { class: 'lp-errors', role: 'alert' }, host);
    this.setText(text);
    const ready = document.fonts && document.fonts.ready;
    if (ready) ready.then(() => this.render());
    this._ro = new ResizeObserver(() => { if (this.result && !this.result.errors.length) this.renderChart(); });
    this._ro.observe(this.chartWrap);
  }

  Figure.prototype.setText = function (text, keepOverrides) {
    this.text = text;
    if (!keepOverrides) this.overrides = {};
    this.compute();
    this.buildControls();
    this.render();
  };

  Figure.prototype.compute = function () {
    let r;
    try { r = E.run(this.text, this.overrides); } catch (e) { r = { errors: [{ line: 0, msg: e.message }] }; }
    this.result = r;
    if (r.sim && (this.k === null || this.k > r.sim.N)) this.k = r.sim.N;
    if (this.opts.onResult) this.opts.onResult(r);
  };

  Figure.prototype.render = function () {
    const r = this.result;
    this.errorBox.textContent = '';
    if (!r || r.errors.length) {
      if (r && r.errors.length && r.model) {
        r.errors.slice(0, 4).forEach((e) => h('p', {}, this.errorBox, (e.line ? 'Line ' + e.line + ': ' : '') + e.msg));
      }
      this.host.classList.add('lp-has-errors');
      return;
    }
    this.host.classList.remove('lp-has-errors');
    this.renderDiagram();
    if (this.opts.chart) this.renderChart();
    this.renderReadout();
  };

  // ---------------------------------------------------------- diagram
  Figure.prototype.geometry = function () {
    const r = this.result, m = r.model, V = m.vars;
    const hideConsts = m.hide.has('constants');
    const usedConsts = new Set(r.links.map((l) => l.from));
    const nodes = m.order.filter((n) => {
      const v = V[n];
      if (v.hidden || m.hide.has(n)) return false;
      if (v.kind === 'const') return !hideConsts && usedConsts.has(n);
      return true;
    });
    const kinds = {};
    nodes.forEach((n) => { kinds[n] = V[n].kind; });
    const fixed = Object.assign({}, m.layout, this.layoutOverride || {});
    const links = r.links.filter((l) => kinds[l.from] && kinds[l.to]);
    const flows = nodes.filter((n) => kinds[n] === 'flow').map((n) => V[n]);
    let pos;
    const missing = nodes.filter((n) => !fixed[n]);
    if (missing.length) {
      const key = this.text;
      if (this._autoKey !== key) {
        this._auto = autoLayout(nodes, kinds, links, flows.map((f) => ({ name: f.name, from: f.from, to: f.to })), fixed);
        this._autoKey = key;
      }
      pos = Object.assign({}, this._auto, fixed);
    } else pos = fixed;
    this.positions = pos;

    const box = {};
    for (const n of nodes) {
      const p = pos[n] || { x: 0, y: 0 };
      const k = kinds[n];
      const label = nice(n);
      if (k === 'stock') box[n] = { x: p.x, y: p.y, w: textWidth(label, F.stock) + 30, h: 38 };
      else if (k === 'flow') box[n] = { x: p.x, y: p.y, w: 20, h: 20, label: { x: p.x, y: p.y + 24, w: textWidth(label, F.flow) } };
      else if (k === 'const') box[n] = { x: p.x, y: p.y, w: textWidth(label, F.konst) + 6, h: 18 };
      else box[n] = { x: p.x, y: p.y, w: textWidth(label, F.node) + 8, h: 22 };
    }
    return { nodes, kinds, links, flows, box };
  };

  Figure.prototype.renderDiagram = function () {
    const r = this.result, m = r.model;
    const svg = this.svg;
    while (svg.firstChild) svg.removeChild(svg.firstChild);
    const geo = this.geometry();
    this.geo = geo;
    const { nodes, kinds, links, flows, box } = geo;
    const k = this.k;
    const domIdx = r.dominant ? r.dominant[k] : -1;
    const dom = domIdx >= 0 ? r.loops[domIdx] : null;
    const domPairs = new Set();
    if (dom) {
      const d = dom.display;
      d.forEach((n, i) => domPairs.add(n + '>' + d[(i + 1) % d.length]));
    }

    const gPipes = el('g', { class: 'lp-pipes' }, svg);
    const gLinks = el('g', { class: 'lp-links' }, svg);
    const gNodes = el('g', { class: 'lp-nodes' }, svg);
    const gLoops = el('g', { class: 'lp-loopmarks' }, svg);
    const ctrl = {}; // link key -> control point, for loop orientation

    // which loop to bend each link away from: the shortest displayed loop using it
    const shown = this.shownLoops();
    const loopOf = {};
    for (const L of r.loops.filter((x) => !x.internal).sort((a, b) => a.display.length - b.display.length)) {
      const d = L.display;
      d.forEach((n, i) => { const key = n + '>' + d[(i + 1) % d.length]; if (!loopOf[key]) loopOf[key] = L; });
    }
    const centroid = (L) => {
      let x = 0, y = 0, c = 0;
      for (const n of L.display) if (box[n]) { x += box[n].x; y += box[n].y; c++; }
      return c ? { x: x / c, y: y / c } : null;
    };

    // pipes
    for (const f of flows) {
      const b = box[f.name];
      const V0 = { x: b.x, y: b.y };
      const ends = {};
      for (const side of ['from', 'to']) {
        const s = f[side];
        if (s && box[s]) ends[side] = { p: rectEdge(box[s], V0), cloud: false };
      }
      for (const side of ['from', 'to']) {
        if (ends[side]) continue;
        const other = ends[side === 'from' ? 'to' : 'from'];
        const dir = other ? norm(sub(V0, other.p)) : { x: side === 'from' ? -1 : 1, y: 0 };
        const cp = add(V0, mul(dir, 64));
        ends[side] = { p: add(cp, mul(dir, -15)), cloud: cp };
      }
      const hot = (f.to && domPairs.has(f.name + '>' + f.to)) || (f.from && domPairs.has(f.name + '>' + f.from));
      const col = hot ? loopColor(dom.type) : C.ink;
      const a = ends.from.p, z = ends.to.p;
      this.pipeDir = this.pipeDir || {};
      this.pipeDir[f.name] = sub(z, a);
      const d = 'M' + a.x + ',' + a.y + ' L' + V0.x + ',' + V0.y + ' L' + z.x + ',' + z.y;
      el('path', { d, fill: 'none', stroke: col, 'stroke-width': 8, 'stroke-linejoin': 'round' }, gPipes);
      el('path', { d, fill: 'none', stroke: C.paper, 'stroke-width': 4.6, 'stroke-linejoin': 'round' }, gPipes);
      // arrowhead into the target
      const dir = norm(sub(z, V0));
      const tip = z, base = sub(z, mul(dir, 11)), n = perp(dir);
      el('path', { d: 'M' + tip.x + ',' + tip.y + ' L' + (base.x + n.x * 7) + ',' + (base.y + n.y * 7) + ' L' + (base.x - n.x * 7) + ',' + (base.y - n.y * 7) + 'Z', fill: col }, gPipes);
      for (const side of ['from', 'to']) if (ends[side].cloud) drawCloud(gPipes, ends[side].cloud);
      // valve
      const u = norm(sub(z, a)), w = perp(u);
      const p1 = add(V0, add(mul(u, -7), mul(w, 8))), p2 = add(V0, add(mul(u, 7), mul(w, -8)));
      const p3 = add(V0, add(mul(u, 7), mul(w, 8))), p4 = add(V0, add(mul(u, -7), mul(w, -8)));
      el('path', { d: 'M' + p1.x + ',' + p1.y + ' L' + p2.x + ',' + p2.y + ' L' + p3.x + ',' + p3.y + ' L' + p4.x + ',' + p4.y + 'Z', fill: C.paper, stroke: col, 'stroke-width': 1.3, 'stroke-linejoin': 'round' }, gPipes);
    }

    // links
    for (const l of links) {
      const a = box[l.from], b = box[l.to];
      const key = l.from + '>' + l.to;
      const P0 = { x: a.x, y: a.y }, P2 = { x: b.x, y: b.y };
      const chord = sub(P2, P0);
      const L0 = len(chord) || 1;
      let bend = m.curves[key];
      const owner = loopOf[key];
      if (bend === undefined) {
        bend = 0.18;
        if (owner) {
          const c = centroid(owner);
          const mid = mul(add(P0, P2), 0.5);
          const pr = perp(norm(chord));
          if (c) { const side = (mid.x - c.x) * pr.x + (mid.y - c.y) * pr.y; bend = side >= 0 ? 0.26 : -0.26; }
          if (owner.display.length === 2) bend = Math.sign(bend) * 0.32;
        }
      }
      const P1 = add(mul(add(P0, P2), 0.5), mul(perp(norm(chord)), bend * L0));
      ctrl[key] = P1;
      // clip to boxes
      let t0 = 0, t1 = 1;
      for (let i = 0; i <= 60; i++) { const t = i / 60; if (!inBox(qpt(P0, P1, P2, t), a, 4)) { t0 = t; break; } }
      for (let i = 60; i >= 0; i--) { const t = i / 60; if (!inBox(qpt(P0, P1, P2, t), b, 6)) { t1 = t; break; } }
      if (t1 <= t0) continue;
      const s = qpt(P0, P1, P2, t0), e = qpt(P0, P1, P2, t1), c = qctl(P0, P1, P2, t0, t1);
      const hot = domPairs.has(key);
      const col = hot ? loopColor(dom.type) : kinds[l.from] === 'const' ? C.grey : C.ink;
      const g = el('g', { class: 'lp-link' + (hot ? ' is-hot' : '') }, gLinks);
      el('path', { d: 'M' + s.x + ',' + s.y + ' Q' + c.x + ',' + c.y + ' ' + e.x + ',' + e.y, fill: 'none', stroke: col, 'stroke-width': hot ? 2.2 : 1.25, 'stroke-linecap': 'round' }, g);
      const dir = norm(sub(e, c)), n = perp(dir);
      const ah = hot ? 10 : 9, aw = hot ? 4.2 : 3.6;
      const base = sub(e, mul(dir, ah));
      el('path', { d: 'M' + e.x + ',' + e.y + ' L' + (base.x + n.x * aw) + ',' + (base.y + n.y * aw) + ' L' + (base.x - n.x * aw) + ',' + (base.y - n.y * aw) + 'Z', fill: col }, g);
      // polarity, on the outside of the bend near the head
      if (l.pol !== '0') {
        const tp = t0 + (t1 - t0) * 0.86;
        const q = qpt(P0, P1, P2, tp);
        const tan = norm(sub(qpt(P0, P1, P2, Math.min(1, tp + 0.01)), q));
        const side = Math.sign(bend) || 1;
        const off = add(q, mul(perp(tan), 11 * side));
        const sym = l.pol === '+' ? '+' : l.pol === '-' ? '−' : '±';
        const tx = el('text', { x: off.x, y: off.y + 5, 'text-anchor': 'middle', fill: col, 'font-family': SERIF, 'font-size': 16, 'font-weight': 700 }, g);
        tx.textContent = sym;
      }
      if (l.delay) {
        const mid = qpt(P0, P1, P2, (t0 + t1) / 2);
        const tan = norm(sub(qpt(P0, P1, P2, Math.min(1, (t0 + t1) / 2 + 0.01)), mid));
        const nn = perp(tan);
        for (const o of [-2.6, 2.6]) {
          const cc = add(mid, mul(tan, o));
          const q1 = add(cc, mul(nn, 7)), q2 = add(cc, mul(nn, -7));
          el('line', { x1: q1.x, y1: q1.y, x2: q2.x, y2: q2.y, stroke: col, 'stroke-width': 1.5 }, g);
        }
      }
    }
    // pipe edges contribute their midpoint for loop orientation
    for (const f of flows) {
      for (const s of [f.from, f.to]) if (s && box[s]) ctrl[f.name + '>' + s] = mul(add(box[f.name], box[s]), 0.5);
    }

    // nodes
    for (const n of nodes) {
      const b = box[n], kd = kinds[n];
      const g = el('g', { class: 'lp-node lp-' + kd, 'data-name': n, transform: 'translate(' + b.x + ',' + b.y + ')' }, gNodes);
      if (kd === 'stock') {
        el('rect', { x: -b.w / 2, y: -b.h / 2, width: b.w, height: b.h, rx: 1.5, fill: C.stock, stroke: C.ink, 'stroke-width': 1.3 }, g);
        const t = el('text', { x: 0, y: 5.5, 'text-anchor': 'middle', fill: C.ink, 'font-family': SERIF, 'font-style': 'italic', 'font-size': 15.5 }, g);
        t.textContent = nice(n);
      } else if (kd === 'flow') {
        el('rect', { x: -12, y: -12, width: 24, height: 24, fill: 'transparent' }, g);
        const vertical = this.pipeDir && this.pipeDir[n] && Math.abs(this.pipeDir[n].y) > Math.abs(this.pipeDir[n].x);
        let pull = 0, above = 0, below = 0;
        for (const l of links) {
          const o = l.from === n ? l.to : l.to === n ? l.from : null;
          if (!o || !box[o]) continue;
          pull += Math.sign(box[o].x - b.x);
          if (box[o].y > b.y + 20) below++; else if (box[o].y < b.y - 20) above++;
        }
        const left = pull > 0;
        const t = vertical
          ? el('text', { x: left ? -13 : 13, y: 24, 'text-anchor': left ? 'end' : 'start', fill: C.ink, 'font-family': SERIF, 'font-style': 'italic', 'font-size': 13.5 }, g)
          : (() => {
            // under the pipe, or over it if more links arrive from below;
            // nudge sideways, away from the links on that side
            const up = below > above;
            let side = 0;
            for (const l of links) {
              const o = l.from === n ? l.to : l.to === n ? l.from : null;
              if (!o || !box[o]) continue;
              const dy = box[o].y - b.y;
              if (up ? dy < -20 : dy > 20) side += Math.sign(box[o].x - b.x);
            }
            const anchor = side > 0 ? 'end' : side < 0 ? 'start' : 'middle';
            return el('text', { x: side > 0 ? 6 : side < 0 ? -6 : 0, y: up ? -17 : 28, 'text-anchor': anchor, fill: C.ink, 'font-family': SERIF, 'font-style': 'italic', 'font-size': 13.5 }, g);
          })();
        t.textContent = nice(n);
      } else {
        const isC = kd === 'const';
        const t = el('text', { x: 0, y: isC ? 4.5 : 5, 'text-anchor': 'middle', fill: isC ? C.soft : C.ink, 'font-family': SERIF, 'font-style': 'italic', 'font-size': isC ? 13 : 15 }, g);
        t.textContent = nice(n);
        el('rect', { x: -b.w / 2, y: -b.h / 2, width: b.w, height: b.h, fill: 'transparent' }, g);
      }
      const title = el('title', {}, g);
      title.textContent = nice(n) + ' (' + kd + ')';
    }

    // loop markers
    this.markerPos = {};
    for (const Lp of shown) {
      const fixedPos = (this.layoutOverride && this.layoutOverride[Lp.id]) || m.layout[Lp.id];
      let c = fixedPos || centroid(Lp);
      if (!c) continue;
      // orientation from the drawn shape (nodes + control points)
      const pts = [];
      const d = Lp.display;
      d.forEach((n, i) => {
        if (box[n]) pts.push(box[n]);
        const cp = ctrl[n + '>' + d[(i + 1) % d.length]];
        if (cp) pts.push(cp);
      });
      let area = 0;
      for (let i = 0; i < pts.length; i++) { const p = pts[i], q = pts[(i + 1) % pts.length]; area += p.x * q.y - q.x * p.y; }
      if (!fixedPos) {
        const pc = { x: 0, y: 0 };
        pts.forEach((p) => { pc.x += p.x / pts.length; pc.y += p.y / pts.length; });
        c = pc;
      }
      this.markerPos[Lp.id] = c;
      const cw = area > 0; // y points down, so positive area is clockwise on screen
      const isDom = dom && dom.index === Lp.index;
      const share = Math.abs(Lp.share[k] || 0);
      drawLoopMark(gLoops, c, cw, Lp, isDom, share, this.opts.editable);
    }

    // a paper-coloured halo keeps labels legible where lines cross them
    svg.querySelectorAll('text').forEach((t) => {
      t.setAttribute('paint-order', 'stroke');
      t.setAttribute('stroke', C.paper);
      t.setAttribute('stroke-width', 4);
      t.setAttribute('stroke-linejoin', 'round');
    });

    // viewBox: fit content, but hold still while dragging
    if (!this.drag) {
      const bb = svg.getBBox ? safeBBox(svg) : null;
      if (bb) {
        const pad = 18;
        this.vb = { x: Math.floor(bb.x - pad), y: Math.floor(bb.y - pad), w: Math.ceil(bb.width + 2 * pad), h: Math.ceil(bb.height + 2 * pad) };
      }
    }
    if (this.vb) {
      svg.setAttribute('viewBox', [this.vb.x, this.vb.y, this.vb.w, this.vb.h].join(' '));
      svg.style.maxWidth = this.vb.w + 'px';
      svg.setAttribute('aria-label', (m.title ? m.title + ': ' : '') + 'diagram with ' + nodes.length + ' variables and ' + r.loops.length + ' feedback loops');
    }
    if (this.opts.editable) this.enableDrag();
  };

  function safeBBox(svg) {
    try { const b = svg.getBBox(); return b.width ? b : null; } catch (e) { return null; }
  }

  Figure.prototype.shownLoops = function () {
    const r = this.result;
    const loops = r.loops.filter((x) => !x.internal);
    const named = loops.filter((x) => x.label);
    if (named.length) {
      // named loops, plus any other loop that drives the system at some point
      const ever = new Set(r.dominant || []);
      return loops.filter((x) => x.label || ever.has(x.index));
    }
    return loops.filter((x) => x.display.length >= 2).slice(0, 8);
  };

  function rectEdge(b, toward) {
    const d = sub(toward, b);
    const sx = d.x === 0 ? Infinity : (b.w / 2) / Math.abs(d.x);
    const sy = d.y === 0 ? Infinity : (b.h / 2) / Math.abs(d.y);
    const s = Math.min(sx, sy);
    return add(b, mul(d, s));
  }

  function drawCloud(g, c) {
    const d = 'M' + (c.x - 13) + ',' + (c.y + 6) +
      ' a6,6 0 0 1 1,-11 a7,7 0 0 1 11,-4 a7,7 0 0 1 12,2 a6,6 0 0 1 3,12 Z';
    el('path', { d, fill: C.paper, stroke: C.ink, 'stroke-width': 1.25, 'stroke-linejoin': 'round' }, g);
  }

  function drawLoopMark(g, c, cw, Lp, isDom, share, editable) {
    const col = loopColor(Lp.type);
    const grp = el('g', { class: 'lp-loopmark' + (isDom ? ' is-dominant' : ''), 'data-loop': Lp.id, transform: 'translate(' + c.x + ',' + c.y + ')', opacity: (0.45 + 0.55 * Math.min(1, share * 1.6)).toFixed(2) }, g);
    const r = 15;
    if (isDom) el('circle', { r: r + 3, fill: col, opacity: 0.12 }, grp);
    // a 300° arc with its head showing the direction the loop runs
    const a0 = -Math.PI / 2 + 0.55, sweep = (Math.PI * 2 - 1.1) * (cw ? 1 : -1);
    const start = cw ? a0 : Math.PI - a0;
    const end = start + sweep;
    const p0 = { x: r * Math.cos(start), y: r * Math.sin(start) };
    const p1 = { x: r * Math.cos(end), y: r * Math.sin(end) };
    el('path', { d: 'M' + p0.x + ',' + p0.y + ' A' + r + ',' + r + ' 0 1 ' + (cw ? 1 : 0) + ' ' + p1.x + ',' + p1.y, fill: 'none', stroke: col, 'stroke-width': isDom ? 2.2 : 1.5 }, grp);
    const tan = norm({ x: -Math.sin(end) * (cw ? 1 : -1), y: Math.cos(end) * (cw ? 1 : -1) });
    const n = perp(tan);
    const tip = add(p1, mul(tan, 3)), base = sub(p1, mul(tan, 5));
    el('path', { d: 'M' + tip.x + ',' + tip.y + ' L' + (base.x + n.x * 4.2) + ',' + (base.y + n.y * 4.2) + ' L' + (base.x - n.x * 4.2) + ',' + (base.y - n.y * 4.2) + 'Z', fill: col }, grp);
    const t = el('text', { x: 0, y: 4.6, 'text-anchor': 'middle', fill: col, 'font-family': SERIF, 'font-style': 'italic', 'font-weight': 700, 'font-size': 13 }, grp);
    t.textContent = Lp.id;
    if (Lp.label) {
      const lb = el('text', { x: 0, y: r + 17, 'text-anchor': 'middle', fill: col, 'font-family': SERIF, 'font-style': 'italic', 'font-size': 13 }, grp);
      lb.textContent = Lp.label;
    }
    const tl = el('title', {}, grp);
    tl.textContent = (Lp.type === 'R' ? 'Reinforcing' : Lp.type === 'B' ? 'Balancing' : 'Mixed') + ' loop ' + Lp.id + (Lp.label ? ', ' + Lp.label : '') + ': ' + Lp.display.map(nice).join(' → ');
    if (editable) el('circle', { r: r + 4, fill: 'transparent' }, grp);
  }

  // ------------------------------------------------------------ drag
  Figure.prototype.enableDrag = function () {
    const svg = this.svg;
    if (this._dragBound) return;
    this._dragBound = true;
    const toSvg = (ev) => {
      const pt = svg.createSVGPoint();
      pt.x = ev.clientX; pt.y = ev.clientY;
      return pt.matrixTransform(svg.getScreenCTM().inverse());
    };
    svg.addEventListener('pointerdown', (ev) => {
      const node = ev.target.closest('.lp-node, .lp-loopmark');
      if (!node) return;
      const name = node.getAttribute('data-name') || node.getAttribute('data-loop');
      const p = toSvg(ev);
      const cur = node.getAttribute('data-name') ? this.positions[name] : this.markerPos[name];
      if (!cur) return;
      this.drag = { name, dx: cur.x - p.x, dy: cur.y - p.y, moved: false };
      this.layoutOverride = this.layoutOverride || {};
      svg.setPointerCapture(ev.pointerId);
      svg.classList.add('is-dragging');
      ev.preventDefault();
    });
    svg.addEventListener('pointermove', (ev) => {
      if (!this.drag) return;
      const p = toSvg(ev);
      const x = Math.round((p.x + this.drag.dx) / 5) * 5, y = Math.round((p.y + this.drag.dy) / 5) * 5;
      // freeze every auto-placed node the first time anything moves
      if (!this.drag.moved) {
        for (const n of this.geo.nodes) if (!this.layoutOverride[n]) this.layoutOverride[n] = Object.assign({}, this.positions[n]);
      }
      this.drag.moved = true;
      this.layoutOverride[this.drag.name] = { x, y };
      this.renderDiagram();
    });
    const end = () => {
      if (!this.drag) return;
      const moved = this.drag.moved;
      this.drag = null;
      svg.classList.remove('is-dragging');
      this.renderDiagram();
      if (moved && this.opts.onLayout) this.opts.onLayout(Object.assign({}, this.layoutOverride));
    };
    svg.addEventListener('pointerup', end);
    svg.addEventListener('pointercancel', end);
  };

  // ------------------------------------------------------------ chart
  Figure.prototype.renderChart = function () {
    const r = this.result, m = r.model, sim = r.sim;
    const wrap = this.chartWrap;
    wrap.textContent = '';
    const W = Math.max(320, Math.round(wrap.clientWidth || 640));
    const names = (m.plot || m.stocks.filter((s) => !m.vars[s].hidden)).filter((n) => sim.series[n]);
    const N = sim.N;
    const range = (n) => {
      let lo = Infinity, hi = -Infinity;
      for (let k = 0; k <= N; k++) { const v = sim.series[n][k]; if (v < lo) lo = v; if (v > hi) hi = v; }
      if (lo > 0) lo = 0;
      if (hi <= lo) hi = lo + 1;
      return { lo, hi: hi + (hi - lo) * 0.06 };
    };
    // one panel, or small multiples when the scales are far apart
    const ranges = names.map(range);
    const spans = ranges.map((x) => x.hi - x.lo);
    const split = names.length > 1 && Math.max(...spans) / Math.max(1e-12, Math.min(...spans)) > 4;
    const panels = split
      ? names.map((n, i) => Object.assign({ names: [n], idx: [i] }, ranges[i]))
      : [{ names, idx: names.map((_, i) => i), lo: Math.min(...ranges.map((x) => x.lo)), hi: Math.max(...ranges.map((x) => x.hi)) }];
    const labelW = Math.min(180, 18 + Math.max(...names.map((n) => textWidth(nice(n), F.konst) + 50)));
    const M = { l: 46, r: labelW, t: 10 };
    const PH = split ? Math.max(78, Math.min(120, Math.round(300 / panels.length))) : 178;
    const GAP = split ? 14 : 0;
    const axisH = 22, RIB = 16;
    const plotsH = panels.length * PH + (panels.length - 1) * GAP;
    const ry = M.t + plotsH + axisH + 4;
    const H = ry + RIB + 6;
    const svg = el('svg', { class: 'lp-chart', width: W, height: H, viewBox: '0 0 ' + W + ' ' + H, role: 'img' }, wrap);
    this.chartSvg = svg;
    const X = (t) => M.l + ((t - m.t0) / (m.t1 - m.t0)) * (W - M.l - M.r);
    panels.forEach((p, i) => {
      p.top = M.t + i * (PH + GAP);
      p.Y = (v) => p.top + (1 - (v - p.lo) / (p.hi - p.lo)) * PH;
    });
    this.chartScale = { X, M, W, H, panels, split };
    svg.setAttribute('aria-label', 'Chart of ' + names.map(nice).join(', ') + ' over ' + (m.unit || 'time'));

    const gAx = el('g', { class: 'lp-axes' }, svg);
    for (const p of panels) {
      for (const v of niceTicks(p.lo, p.hi, split ? 2 : 4)) {
        el('line', { x1: M.l, x2: W - M.r + 4, y1: p.Y(v), y2: p.Y(v), stroke: v === 0 ? '#cfcfc9' : C.rule, 'stroke-width': 1 }, gAx);
        const t = el('text', { x: M.l - 8, y: p.Y(v) + 4, 'text-anchor': 'end', fill: C.grey, 'font-family': SANS, 'font-size': 11 }, gAx);
        t.textContent = tickFmt(v);
      }
    }
    const axisY = M.t + plotsH + 16;
    for (const v of niceTicks(m.t0, m.t1, 6)) {
      const t = el('text', { x: X(v), y: axisY, 'text-anchor': 'middle', fill: C.grey, 'font-family': SANS, 'font-size': 11 }, gAx);
      t.textContent = tickFmt(v);
    }
    const ut = el('text', { x: W - 4, y: axisY, 'text-anchor': 'end', fill: C.grey, 'font-family': SANS, 'font-size': 11 }, gAx);
    ut.textContent = m.unit || 'time';

    const gSeries = el('g', { class: 'lp-series' }, svg);
    const stride = Math.max(1, Math.floor(N / 700));
    this.seriesEls = [];
    panels.forEach((p) => {
      p.names.forEach((n, j) => {
        const i = p.idx[j];
        const col = SERIES[i % SERIES.length];
        let d = '';
        for (let k = 0; k <= N; k += stride) d += (k ? 'L' : 'M') + X(sim.times[k]).toFixed(1) + ',' + p.Y(sim.series[n][k]).toFixed(1);
        d += 'L' + X(sim.times[N]).toFixed(1) + ',' + p.Y(sim.series[n][N]).toFixed(1);
        const path = el('path', { d, fill: 'none', stroke: col, 'stroke-width': i === 0 ? 2 : 1.7, 'stroke-linejoin': 'round' }, gSeries);
        const dot = el('circle', { r: 3.4, fill: C.paper, stroke: col, 'stroke-width': 1.6 }, gSeries);
        const lab = el('text', { 'font-family': SERIF, 'font-style': 'italic', 'font-size': 13.5, fill: col }, gSeries);
        const val = el('tspan', { 'font-family': SANS, 'font-style': 'normal', 'font-size': 11, fill: C.soft, dx: 6 }, null);
        lab.textContent = nice(n);
        lab.appendChild(val);
        this.seriesEls.push({ n, path, dot, lab, val, panel: p });
      });
    });

    // dominance ribbon
    const gRib = el('g', { class: 'lp-ribbon' }, svg);
    if (r.loops.length) {
      let start = 0;
      const flush = (k1) => {
        const idx = r.dominant[start];
        const x0 = X(sim.times[start]), x1 = X(sim.times[Math.min(N, k1)]);
        if (idx >= 0) {
          const Lp = r.loops[idx];
          let s = 0;
          for (let k = start; k <= Math.min(N, k1); k++) s += Math.abs(Lp.share[k]);
          s /= Math.max(1, Math.min(N, k1) - start + 1);
          el('rect', { x: x0, y: ry, width: Math.max(0.5, x1 - x0), height: RIB, fill: Lp.internal ? C.grey : loopColor(Lp.type), opacity: (0.25 + 0.75 * s).toFixed(2) }, gRib);
          if (x1 - x0 > (Lp.internal ? 44 : 30)) {
            const t = el('text', { x: (x0 + x1) / 2, y: ry + 12, 'text-anchor': 'middle', fill: '#fff', 'font-family': SERIF, 'font-style': 'italic', 'font-weight': 700, 'font-size': 11.5 }, gRib);
            t.textContent = Lp.internal ? 'delay' : Lp.id;
          }
        } else {
          el('rect', { x: x0, y: ry + RIB / 2 - 0.5, width: Math.max(0.5, x1 - x0), height: 1, fill: C.rule }, gRib);
        }
        start = k1;
      };
      for (let k = 1; k <= N; k++) if (r.dominant[k] !== r.dominant[start]) flush(k);
      flush(N);
      const cap = el('text', { x: M.l - 8, y: ry + 12, 'text-anchor': 'end', fill: C.grey, 'font-family': SANS, 'font-size': 10.5 }, gRib);
      cap.textContent = 'driver';
    }

    // scrubber
    const gScrub = el('g', { class: 'lp-scrub' }, svg);
    this.scrubLine = el('line', { y1: M.t, y2: ry + RIB + 2, stroke: C.ink, 'stroke-width': 1, opacity: 0.55 }, gScrub);
    const hit = el('rect', { x: M.l, y: 0, width: W - M.l - M.r, height: H, fill: 'transparent', class: 'lp-hit' }, svg);
    const toK = (ev) => {
      const bb = svg.getBoundingClientRect();
      const x = (ev.clientX - bb.left) * (W / bb.width);
      const t = m.t0 + ((x - M.l) / (W - M.l - M.r)) * (m.t1 - m.t0);
      return Math.max(0, Math.min(N, Math.round((t - m.t0) / m.dt)));
    };
    hit.addEventListener('pointermove', (ev) => { this.stopSweep(); this.setK(toK(ev)); });
    hit.addEventListener('pointerdown', (ev) => { this.stopSweep(); this.setK(toK(ev)); });
    svg.setAttribute('tabindex', '0');
    svg.addEventListener('keydown', (ev) => {
      const step = Math.max(1, Math.round(N / 100));
      const map = { ArrowRight: step, ArrowLeft: -step, PageUp: step * 10, PageDown: -step * 10 };
      if (ev.key in map) { this.stopSweep(); this.setK(Math.max(0, Math.min(N, this.k + map[ev.key]))); ev.preventDefault(); }
      if (ev.key === 'Home') { this.setK(0); ev.preventDefault(); }
      if (ev.key === 'End') { this.setK(N); ev.preventDefault(); }
    });
    this.updateScrub();
  };

  Figure.prototype.updateScrub = function () {
    const r = this.result, sim = r.sim;
    if (!this.chartScale || !this.seriesEls) return;
    const { X, W, M, split } = this.chartScale;
    const k = this.k;
    const x = X(sim.times[k]);
    this.scrubLine.setAttribute('x1', x);
    this.scrubLine.setAttribute('x2', x);
    const items = this.seriesEls.map((s) => {
      const v = sim.series[s.n][k];
      return { s, v, y: s.panel.Y(v) };
    });
    items.forEach((it) => {
      it.s.dot.setAttribute('cx', x);
      it.s.dot.setAttribute('cy', it.y);
      it.s.val.textContent = fmt(it.v);
    });
    // labels at the right; in small multiples each sits at the top of its panel
    const sorted = items.slice().sort((a, b) => a.y - b.y);
    let last = -Infinity;
    for (const it of sorted) {
      const want = split ? it.s.panel.top + 12 : it.y + 4;
      it.ly = Math.max(want, last + 16);
      last = it.ly;
    }
    for (const it of sorted) {
      it.s.lab.setAttribute('x', W - M.r + 10);
      it.s.lab.setAttribute('y', it.ly);
    }
  };

  Figure.prototype.setK = function (k) {
    if (k === this.k) return;
    this.k = k;
    this.updateScrub();
    this.renderDiagram();
    this.renderReadout();
  };

  Figure.prototype.renderReadout = function () {
    const r = this.result, m = r.model, sim = r.sim;
    const k = this.k;
    const t = sim.times[k];
    const when = (m.unit ? m.unit.replace(/s$/, '') + ' ' : 'time ') + String(+t.toFixed(2));
    const idx = r.dominant ? r.dominant[k] : -1;
    const ro = this.readout;
    ro.textContent = '';
    if (!r.loops.length) { ro.textContent = 'This model has no feedback loops, so nothing feeds back on itself.'; return; }
    if (idx < 0) { ro.textContent = 'At ' + when + ' nothing in the model is changing.'; return; }
    const Lp = r.loops[idx];
    const pct = Math.round(Math.abs(Lp.share[k]) * 100);
    if (Lp.internal) {
      ro.textContent = 'At ' + when + ' the delay on ' + nice(Lp.owner) + ' is catching up with its input; that adjustment accounts for ' + pct + '% of the change.';
      return;
    }
    ro.appendChild(document.createTextNode('At ' + when + ' the system is driven by '));
    h('span', { class: 'lp-loopname lp-' + Lp.type }, ro, Lp.id + (Lp.label ? ', ' + Lp.label.charAt(0).toLowerCase() + Lp.label.slice(1) : ''));
    ro.appendChild(document.createTextNode(
      ' (' + (Lp.type === 'R' ? 'reinforcing' : Lp.type === 'B' ? 'balancing' : 'mixed') + '), which accounts for ' + pct + '% of the change.'));
  };

  // --------------------------------------------------------- controls
  Figure.prototype.buildControls = function () {
    const box = this.controls;
    box.textContent = '';
    const r = this.result;
    if (!this.opts.controls || !r.model || r.errors.length) return;
    const m = r.model;
    const knobs = m.consts.filter((c) => m.vars[c].lo !== undefined);
    if (!knobs.length) return;
    for (const c of knobs) {
      const v = m.vars[c];
      const row = h('label', { class: 'lp-knob' }, box);
      h('span', { class: 'lp-knob-name' }, row, nice(c));
      const step = niceStep((v.hi - v.lo) / 200);
      const input = h('input', { type: 'range', min: v.lo, max: v.hi, step, value: c in this.overrides ? this.overrides[c] : v.value }, row);
      const out = h('output', {}, row, knobFmt(+input.value));
      input.addEventListener('input', () => {
        this.overrides[c] = +input.value;
        out.textContent = knobFmt(+input.value);
        this.stopSweep();
        this.compute();
        this.render();
      });
    }
    const reset = h('button', { type: 'button', class: 'lp-reset' }, box, 'Reset values');
    reset.addEventListener('click', () => { this.overrides = {}; this.compute(); this.buildControls(); this.render(); });
  };
  function knobFmt(v) { return String(+v.toPrecision(4)); }
  function niceStep(x) {
    const mag = Math.pow(10, Math.floor(Math.log10(x)));
    return [1, 2, 5, 10].map((s) => s * mag).find((s) => s >= x);
  }

  // ------------------------------------------------------------ sweep
  Figure.prototype.sweep = function (ms) {
    const r = this.result;
    if (!r.sim || r.errors.length) return;
    if (window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    const N = r.sim.N;
    const t0 = performance.now();
    this._sweeping = true;
    const clip = this.seriesClip();
    const tick = (now) => {
      if (!this._sweeping) { clip.done(); return; }
      const u = Math.min(1, (now - t0) / (ms || 2600));
      const e = u < 0.5 ? 2 * u * u : 1 - Math.pow(-2 * u + 2, 2) / 2;
      const k = Math.round(e * N);
      clip.to(k);
      this.setK(k);
      if (u < 1) requestAnimationFrame(tick);
      else { this._sweeping = false; clip.done(); }
    };
    this.setK(0);
    requestAnimationFrame(tick);
  };
  Figure.prototype.stopSweep = function () { this._sweeping = false; };
  Figure.prototype.seriesClip = function () {
    const svg = this.chartSvg;
    const id = 'lpclip' + Math.random().toString(36).slice(2, 8);
    const defs = el('defs', {}, svg);
    const cp = el('clipPath', { id }, defs);
    const rect = el('rect', { x: 0, y: 0, width: 0, height: 2000 }, cp);
    const g = svg.querySelector('.lp-series');
    const rib = svg.querySelector('.lp-ribbon');
    for (const x of [g, rib]) if (x) x.setAttribute('clip-path', 'url(#' + id + ')');
    // labels and dots stay visible
    const { X } = this.chartScale;
    return {
      to: (k) => rect.setAttribute('width', X(this.result.sim.times[k]) + 2),
      done: () => { for (const x of [g, rib]) if (x) x.removeAttribute('clip-path'); },
    };
  };

  // ------------------------------------------------------------ export
  async function fontFaceCSS() {
    const files = [
      ['Loops Lora', 'italic', 400, '../fonts/lora/lora-v12-latin-italic.woff2'],
      ['Loops Lora', 'italic', 700, '../fonts/lora/lora-v12-latin-700italic.woff2'],
      ['Loops Sans', 'normal', 400, '../fonts/open-sans/open-sans-v15-latin-regular.woff2'],
    ];
    let css = '';
    for (const [fam, style, weight, rel] of files) {
      try {
        const res = await fetch(new URL(rel, L.base));
        const buf = new Uint8Array(await res.arrayBuffer());
        let bin = '';
        for (let i = 0; i < buf.length; i += 0x8000) bin += String.fromCharCode.apply(null, buf.subarray(i, i + 0x8000));
        css += "@font-face{font-family:'" + fam + "';font-style:" + style + ';font-weight:' + weight + ";src:url(data:font/woff2;base64," + btoa(bin) + ") format('woff2');}";
      } catch (e) { /* fall back to system serif */ }
    }
    return css;
  }

  Figure.prototype.toSVG = async function (opt) {
    opt = opt || {};
    const vb = this.vb;
    const chart = this.chartSvg && opt.chart !== false ? this.chartSvg : null;
    const W = Math.max(vb.w, chart ? +chart.getAttribute('width') : 0);
    const chartH = chart ? +chart.getAttribute('height') : 0;
    const titleH = opt.title && this.result.model.title ? 34 : 0;
    const H = titleH + vb.h + (chart ? chartH + 8 : 0) + 12;
    const css = await fontFaceCSS();
    const ser = new XMLSerializer();
    let body = '';
    if (titleH) body += '<text x="18" y="24" font-family="' + SERIF.replace(/"/g, "'") + '" font-style="italic" font-weight="700" font-size="17" fill="' + C.ink + '">' + escapeXml(this.result.model.title) + '</text>';
    const dx = (W - vb.w) / 2;
    body += '<svg x="' + dx + '" y="' + titleH + '" width="' + vb.w + '" height="' + vb.h + '" viewBox="' + [vb.x, vb.y, vb.w, vb.h].join(' ') + '">' + inner(ser, this.svg) + '</svg>';
    if (chart) {
      const cw = +chart.getAttribute('width');
      body += '<svg x="' + (W - cw) / 2 + '" y="' + (titleH + vb.h + 8) + '" width="' + cw + '" height="' + chartH + '" viewBox="' + chart.getAttribute('viewBox') + '">' + inner(ser, chart, true) + '</svg>';
    }
    return '<svg xmlns="http://www.w3.org/2000/svg" width="' + W + '" height="' + H + '" viewBox="0 0 ' + W + ' ' + H + '"><style>' + css + '</style><rect width="100%" height="100%" fill="#fff"/>' + body + '</svg>';
  };
  function inner(ser, svg, chart) {
    let s = '';
    for (const c of svg.childNodes) {
      if (chart && c.classList && (c.classList.contains('lp-scrub') || c.classList.contains('lp-hit'))) continue;
      s += ser.serializeToString(c);
    }
    return s.replace(/ xmlns="http:\/\/www\.w3\.org\/2000\/svg"/g, '');
  }
  function escapeXml(s) { return s.replace(/[<>&"]/g, (c) => ({ '<': '&lt;', '>': '&gt;', '&': '&amp;', '"': '&quot;' }[c])); }

  Figure.prototype.toPNG = async function (scale, opt) {
    const svgText = await this.toSVG(opt);
    const img = new Image();
    const url = URL.createObjectURL(new Blob([svgText], { type: 'image/svg+xml' }));
    await new Promise((res, rej) => { img.onload = res; img.onerror = rej; img.src = url; });
    const s = scale || 2;
    const cv = document.createElement('canvas');
    cv.width = img.width * s; cv.height = img.height * s;
    const g = cv.getContext('2d');
    g.scale(s, s);
    g.drawImage(img, 0, 0);
    URL.revokeObjectURL(url);
    return new Promise((res) => cv.toBlob(res, 'image/png'));
  };

  L.Figure = Figure;
  L.figure = (host, text, opts) => new Figure(host, text, opts);
  L.colors = C;

  // ------------------------------------------------------ share links
  L.encode = async function (text) {
    try {
      if (window.CompressionStream) {
        const cs = new Blob([text]).stream().pipeThrough(new CompressionStream('deflate-raw'));
        const buf = new Uint8Array(await new Response(cs).arrayBuffer());
        let bin = '';
        buf.forEach((b) => { bin += String.fromCharCode(b); });
        return 'z' + btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
      }
    } catch (e) { /* fall through */ }
    return 'p' + btoa(unescape(encodeURIComponent(text))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
  };
  L.decode = async function (s) {
    const b64 = s.slice(1).replace(/-/g, '+').replace(/_/g, '/');
    const bin = atob(b64 + '==='.slice((b64.length + 3) % 4));
    if (s[0] === 'z') {
      const bytes = Uint8Array.from(bin, (c) => c.charCodeAt(0));
      const ds = new Blob([bytes]).stream().pipeThrough(new DecompressionStream('deflate-raw'));
      return await new Response(ds).text();
    }
    return decodeURIComponent(escape(bin));
  };

  // --------------------------------------------- embeds in blog posts
  function mountEmbeds() {
    document.querySelectorAll('figure.lp-embed:not(.is-mounted)').forEach((fig) => {
      fig.classList.add('is-mounted');
      const src = fig.querySelector('script[type="text/x-loops"]');
      if (!src) return;
      const text = src.textContent.replace(/^\n+/, '').replace(/\s+$/, '') + '\n';
      const host = document.createElement('div');
      fig.insertBefore(host, fig.querySelector('figcaption'));
      const f = new Figure(host, text, { controls: fig.dataset.controls !== 'false', animate: true });
      const app = fig.dataset.app;
      if (app) {
        const a = document.createElement('a');
        a.className = 'lp-open';
        a.textContent = 'Open this model in Loops';
        a.href = app;
        L.encode(text).then((code) => { a.href = app + '#m=' + code; });
        host.appendChild(a);
      }
      if ('IntersectionObserver' in window) {
        const io = new IntersectionObserver((ents) => {
          if (ents.some((e) => e.isIntersecting)) { io.disconnect(); (document.fonts ? document.fonts.ready : Promise.resolve()).then(() => f.sweep()); }
        }, { threshold: 0.35 });
        io.observe(fig);
      }
    });
  }
  L.mountEmbeds = mountEmbeds;
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', mountEmbeds);
  else mountEmbeds();
})();
