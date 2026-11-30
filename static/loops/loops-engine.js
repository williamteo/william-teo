/*
 * Loops engine: model language, simulation, causal graph, feedback loops,
 * and loop dominance (Loops That Matter; Schoenberg, Davidsen & Eberlein 2020).
 *
 * No eval: expressions are parsed into a small AST and compiled to closures.
 * Works in the browser (window.Loops.engine) and in Node (require).
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else (root.Loops = root.Loops || {}).engine = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  // ---------------------------------------------------------------- tokens
  function tokenize(src) {
    const out = [];
    let i = 0;
    while (i < src.length) {
      const c = src[i];
      if (c === ' ' || c === '\t') { i++; continue; }
      const num = /^(\d+\.?\d*|\.\d+)([eE][+-]?\d+)?/.exec(src.slice(i));
      if (num) { out.push({ k: 'num', v: parseFloat(num[0]) }); i += num[0].length; continue; }
      const id = /^[A-Za-z_][A-Za-z0-9_]*/.exec(src.slice(i));
      if (id) { out.push({ k: 'id', v: id[0] }); i += id[0].length; continue; }
      const op = /^(<=|>=|==|!=|&&|\|\||[-+*/^(),<>!%])/.exec(src.slice(i));
      if (op) { out.push({ k: 'op', v: op[0] }); i += op[0].length; continue; }
      throw new Error('Unexpected character "' + c + '"');
    }
    return out;
  }

  // ---------------------------------------------------------------- parser
  const BIN = {
    'or': 1, '||': 1, 'and': 2, '&&': 2,
    '==': 3, '!=': 3, '<': 4, '>': 4, '<=': 4, '>=': 4,
    '+': 5, '-': 5, '*': 6, '/': 6, '%': 6, '^': 8,
  };

  function parseExpr(src) {
    const toks = tokenize(src);
    let p = 0;
    const peek = () => toks[p];
    const next = () => toks[p++];
    const isOp = (t, v) => t && (t.k === 'op' || t.k === 'id') && t.v === v;

    function prefix() {
      const t = next();
      if (!t) throw new Error('Expression ends too early');
      if (t.k === 'num') return { t: 'num', v: t.v };
      if (t.k === 'op' && (t.v === '-' || t.v === '+')) return { t: 'un', op: t.v, a: expr(7) };
      if ((t.k === 'op' && t.v === '!') || (t.k === 'id' && t.v === 'not')) return { t: 'un', op: '!', a: expr(7) };
      if (t.k === 'op' && t.v === '(') {
        const e = expr(0);
        if (!isOp(next(), ')')) throw new Error('Missing ")"');
        return e;
      }
      if (t.k === 'id') {
        if (isOp(peek(), '(')) {
          next();
          const args = [];
          if (!isOp(peek(), ')')) {
            for (;;) {
              args.push(expr(0));
              const s = next();
              if (isOp(s, ')')) break;
              if (!isOp(s, ',')) throw new Error('Expected "," or ")" in ' + t.v + '(…)');
            }
          } else next();
          return { t: 'call', fn: t.v, args };
        }
        return { t: 'var', name: t.v };
      }
      throw new Error('Unexpected "' + t.v + '"');
    }

    function expr(minBp) {
      let left = prefix();
      for (;;) {
        const t = peek();
        if (!t || !(t.v in BIN) || (t.k === 'num')) break;
        const bp = BIN[t.v];
        if (bp < minBp) break;
        next();
        const right = expr(t.v === '^' ? bp : bp + 1);
        left = { t: 'bin', op: t.v, a: left, b: right };
      }
      return left;
    }

    const e = expr(0);
    if (p < toks.length) throw new Error('Unexpected "' + toks[p].v + '"');
    return e;
  }

  const FUNCS = {
    min: (...a) => Math.min(...a), max: (...a) => Math.max(...a),
    abs: Math.abs, exp: Math.exp, ln: Math.log, log: Math.log, sqrt: Math.sqrt,
    sin: Math.sin, cos: Math.cos, floor: Math.floor, ceil: Math.ceil, round: Math.round,
    clamp: (x, lo, hi) => Math.min(hi, Math.max(lo, x)),
    if: null, step: null, pulse: null, ramp: null, // need time; handled in compile
  };
  const TIME_FUNCS = { step: 1, pulse: 1, ramp: 1 };
  const DELAY_FUNCS = { smooth: 1, delay1: 1 };

  function compile(ast) {
    switch (ast.t) {
      case 'num': { const v = ast.v; return () => v; }
      case 'var': { const n = ast.name; return (g) => g(n); }
      case 'un': {
        const a = compile(ast.a);
        if (ast.op === '-') return (g) => -a(g);
        if (ast.op === '!') return (g) => (a(g) ? 0 : 1);
        return a;
      }
      case 'bin': {
        const a = compile(ast.a), b = compile(ast.b);
        switch (ast.op) {
          case '+': return (g) => a(g) + b(g);
          case '-': return (g) => a(g) - b(g);
          case '*': return (g) => a(g) * b(g);
          case '/': return (g) => { const d = b(g); return d === 0 ? 0 : a(g) / d; };
          case '%': return (g) => a(g) % b(g);
          case '^': return (g) => Math.pow(a(g), b(g));
          case '<': return (g) => +(a(g) < b(g));
          case '>': return (g) => +(a(g) > b(g));
          case '<=': return (g) => +(a(g) <= b(g));
          case '>=': return (g) => +(a(g) >= b(g));
          case '==': return (g) => +(a(g) === b(g));
          case '!=': return (g) => +(a(g) !== b(g));
          case 'and': case '&&': return (g) => +(a(g) && b(g));
          case 'or': case '||': return (g) => +(a(g) || b(g));
        }
        break;
      }
      case 'call': {
        const args = ast.args.map(compile);
        const fn = ast.fn;
        if (fn === 'if') {
          if (args.length !== 3) throw new Error('if(condition, then, else) takes 3 arguments');
          return (g) => (args[0](g) ? args[1](g) : args[2](g));
        }
        if (fn === 'step') { // step(height, start)
          return (g) => (g('time') >= args[1](g) ? args[0](g) : 0);
        }
        if (fn === 'pulse') { // pulse(height, start, width)
          return (g) => {
            const t = g('time'), s = args[1](g), w = args.length > 2 ? args[2](g) : g('dt');
            return t >= s && t < s + w ? args[0](g) : 0;
          };
        }
        if (fn === 'ramp') { // ramp(slope, start)
          return (g) => { const t = g('time'), s = args[1](g); return t > s ? args[0](g) * (t - s) : 0; };
        }
        const f = FUNCS[fn];
        if (!f) throw new Error('Unknown function ' + fn + '(…)');
        return (g) => f(...args.map((a) => a(g)));
      }
    }
    throw new Error('Bad expression');
  }

  function refs(ast, set) {
    set = set || new Set();
    if (ast.t === 'var') set.add(ast.name);
    else if (ast.t === 'un') refs(ast.a, set);
    else if (ast.t === 'bin') { refs(ast.a, set); refs(ast.b, set); }
    else if (ast.t === 'call') ast.args.forEach((a) => refs(a, set));
    return set;
  }

  // ---------------------------------------------------------- model parser
  const NAME = '([A-Za-z_][A-Za-z0-9_]*)';
  const NUMS = '(-?[\\d.]+(?:[eE][+-]?\\d+)?)';
  const RX = {
    title: /^title\s+(.+)$/i,
    time: new RegExp('^time\\s+' + NUMS + '\\s*(?:to|\\.\\.)\\s*' + NUMS + '(?:\\s+(?:step|by)\\s+' + NUMS + ')?(?:\\s+unit\\s+(\\S+))?$', 'i'),
    stock: new RegExp('^stock\\s+' + NAME + '\\s*=\\s*(.+)$', 'i'),
    flow: new RegExp('^flow\\s+' + NAME + '\\s*:\\s*' + NAME + '?\\s*->\\s*' + NAME + '?\\s*=\\s*(.+)$', 'i'),
    konst: new RegExp('^const\\s+' + NAME + '\\s*=\\s*' + NUMS + '(?:\\s+in\\s+' + NUMS + '\\s*(?:to|\\.\\.)\\s*' + NUMS + ')?$', 'i'),
    aux: new RegExp('^(?:aux\\s+)?' + NAME + '\\s*=\\s*(.+)$', 'i'),
    plot: /^plot\s+(.+)$/i,
    at: new RegExp('^at\\s+' + NAME + '\\s+' + NUMS + '\\s+' + NUMS + '$', 'i'),
    curve: new RegExp('^curve\\s+' + NAME + '\\s*->\\s*' + NAME + '\\s+' + NUMS + '$', 'i'),
    loop: /^loop\s+"([^"]+)"\s*:\s*(.+)$/i,
    hide: /^hide\s+(.+)$/i,
  };
  const RESERVED = new Set(['time', 'dt', 'stock', 'flow', 'const', 'aux', 'plot', 'at', 'loop', 'hide', 'curve', 'title', 'and', 'or', 'not']);

  function parseModel(text) {
    const m = {
      title: '', t0: 0, t1: 100, dt: 0.25, unit: '',
      vars: {}, order: [], plot: null, layout: {}, curves: {}, loopNames: [], hide: new Set(),
      errors: [],
    };
    const lines = text.split(/\r?\n/);
    const err = (ln, msg) => m.errors.push({ line: ln + 1, msg });
    const declare = (ln, v) => {
      if (RESERVED.has(v.name.toLowerCase())) return err(ln, '"' + v.name + '" is a reserved word; pick another name');
      if (m.vars[v.name]) return err(ln, '"' + v.name + '" is defined twice (first on line ' + m.vars[v.name].line + ')');
      v.line = ln + 1;
      m.vars[v.name] = v;
      m.order.push(v.name);
    };
    const ex = (ln, src) => {
      try { return parseExpr(src); } catch (e) { err(ln, e.message); return null; }
    };

    lines.forEach((raw, ln) => {
      const hash = raw.indexOf('#');
      const line = (hash >= 0 ? raw.slice(0, hash) : raw).trim();
      if (!line) return;
      let r;
      if ((r = RX.title.exec(line))) m.title = r[1].trim();
      else if ((r = RX.time.exec(line))) {
        m.t0 = +r[1]; m.t1 = +r[2]; if (r[3]) m.dt = +r[3]; if (r[4]) m.unit = r[4];
        if (!(m.t1 > m.t0)) err(ln, 'Time must run forward: the end must be after the start');
        if (!(m.dt > 0)) err(ln, 'The step must be positive');
      } else if ((r = RX.stock.exec(line))) declare(ln, { kind: 'stock', name: r[1], ast: ex(ln, r[2]) });
      else if ((r = RX.flow.exec(line))) declare(ln, { kind: 'flow', name: r[1], from: r[2] || null, to: r[3] || null, ast: ex(ln, r[4]) });
      else if ((r = RX.konst.exec(line))) {
        const v = { kind: 'const', name: r[1], value: +r[2] };
        if (r[3] !== undefined) { v.lo = +r[3]; v.hi = +r[4]; }
        declare(ln, v);
      } else if ((r = RX.plot.exec(line))) m.plot = r[1].split(',').map((s) => s.trim()).filter(Boolean);
      else if ((r = RX.at.exec(line))) m.layout[r[1]] = { x: +r[2], y: +r[3] };
      else if ((r = RX.curve.exec(line))) m.curves[r[1] + '>' + r[2]] = +r[3];
      else if ((r = RX.loop.exec(line))) m.loopNames.push({ label: r[1], nodes: r[2].split(',').map((s) => s.trim()).filter(Boolean), line: ln + 1 });
      else if ((r = RX.hide.exec(line))) r[1].split(',').map((s) => s.trim()).forEach((n) => m.hide.add(n));
      else if ((r = RX.aux.exec(line))) declare(ln, { kind: 'aux', name: r[1], ast: ex(ln, r[2]) });
      else err(ln, 'Could not read this line. Lines start with stock, flow, const, a name and "=", time, plot, loop, at, curve or hide');
    });

    // flows must connect declared stocks
    for (const n of m.order) {
      const v = m.vars[n];
      if (v.kind !== 'flow') continue;
      for (const end of [v.from, v.to]) {
        if (end && (!m.vars[end] || m.vars[end].kind !== 'stock')) err(v.line - 1, 'Flow "' + n + '" connects to "' + end + '", which is not a stock');
      }
      if (!v.from && !v.to) err(v.line - 1, 'Flow "' + n + '" needs a stock on at least one side of the arrow');
    }
    return m;
  }

  // -------------------------------------------- delay functions → hidden stocks
  function expandDelays(m) {
    let k = 0;
    const hidden = [];
    function walk(ast, owner) {
      if (!ast) return ast;
      if (ast.t === 'call' && DELAY_FUNCS[ast.fn]) {
        if (ast.args.length < 2) throw new Error(ast.fn + '(input, delay time) takes at least 2 arguments');
        const id = '__s' + (k++);
        const input = walk(ast.args[0], owner);
        const tau = walk(ast.args[1], owner);
        const init = ast.args[2] ? walk(ast.args[2], owner) : null;
        hidden.push({ id, input, tau, init, owner });
        return { t: 'var', name: id };
      }
      if (ast.t === 'un') return Object.assign({}, ast, { a: walk(ast.a, owner) });
      if (ast.t === 'bin') return Object.assign({}, ast, { a: walk(ast.a, owner), b: walk(ast.b, owner) });
      if (ast.t === 'call') return Object.assign({}, ast, { args: ast.args.map((a) => walk(a, owner)) });
      return ast;
    }
    for (const n of m.order) {
      const v = m.vars[n];
      if (v.ast && v.kind !== 'stock') {
        try { v.ast = walk(v.ast, n); } catch (e) { m.errors.push({ line: v.line, msg: e.message }); }
      }
    }
    for (const h of hidden) {
      const flowName = h.id + 'f';
      m.vars[h.id] = { kind: 'stock', name: h.id, hidden: true, owner: h.owner, initAst: h.init, smoothInput: h.input, ast: h.init || h.input };
      m.vars[flowName] = {
        kind: 'flow', name: flowName, hidden: true, owner: h.owner, from: null, to: h.id,
        ast: { t: 'bin', op: '/', a: { t: 'bin', op: '-', a: h.input, b: { t: 'var', name: h.id } }, b: h.tau },
      };
      m.order.push(h.id, flowName);
    }
  }

  // ------------------------------------------------------------- compile
  function build(text) {
    const m = parseModel(text);
    expandDelays(m);
    const V = m.vars;
    const known = (n) => n === 'time' || n === 'dt' || !!V[n];

    // references and unknown names
    for (const n of m.order) {
      const v = V[n];
      if (v.kind === 'const') { v.refs = new Set(); continue; }
      if (!v.ast) { v.refs = new Set(); continue; }
      v.refs = refs(v.ast);
      for (const r of v.refs) {
        if (!known(r)) m.errors.push({ line: v.hidden ? V[v.owner].line : v.line, msg: '"' + r + '" is used in ' + (v.hidden ? v.owner : n) + ' but never defined' });
      }
      try { v.fn = compile(v.ast); } catch (e) { m.errors.push({ line: v.line, msg: e.message }); }
    }
    for (const n of Object.keys(m.layout)) if (!V[n] && !/^[RBL]\d+$/.test(n)) m.errors.push({ line: 0, msg: 'Layout names "' + n + '", which is not in the model' });

    // evaluation order of auxiliaries and flows (stocks and constants are known each step)
    const rates = m.order.filter((n) => V[n].kind === 'aux' || V[n].kind === 'flow');
    const order = [];
    const state = {};
    const visit = (n, path) => {
      if (state[n] === 2) return;
      if (state[n] === 1) {
        const cyc = path.slice(path.indexOf(n)).concat(n).filter((x) => !V[x].hidden);
        throw new Error('These depend on each other with no stock between them: ' + cyc.join(' → ') + '. Put a stock or a smooth(…) in the loop');
      }
      state[n] = 1;
      for (const r of V[n].refs) if (V[r] && (V[r].kind === 'aux' || V[r].kind === 'flow')) visit(r, path.concat(n));
      state[n] = 2;
      order.push(n);
    };
    try { rates.forEach((n) => visit(n, [])); } catch (e) { m.errors.push({ line: 0, msg: e.message }); }
    m.rateOrder = order;
    m.stocks = m.order.filter((n) => V[n].kind === 'stock');
    m.consts = m.order.filter((n) => V[n].kind === 'const');
    for (const s of m.stocks) { V[s].inflows = []; V[s].outflows = []; }
    for (const n of m.order) {
      const v = V[n];
      if (v.kind !== 'flow') continue;
      if (v.to && V[v.to]) V[v.to].inflows.push(n);
      if (v.from && V[v.from]) V[v.from].outflows.push(n);
    }
    return m;
  }

  // ------------------------------------------------------------ simulate
  function simulate(m, overrides) {
    const V = m.vars;
    overrides = overrides || {};
    const N = Math.min(20000, Math.round((m.t1 - m.t0) / m.dt));
    const names = m.order.slice();
    const S = {};
    for (const n of names) S[n] = new Float64Array(N + 1);
    const times = new Float64Array(N + 1);
    const cur = Object.create(null);
    let t = m.t0;
    cur.time = t; cur.dt = m.dt;
    for (const c of m.consts) cur[c] = c in overrides ? overrides[c] : V[c].value;
    const g = (n) => { const x = cur[n]; return x === undefined ? 0 : x; };

    // initial stocks: real stocks first (may use constants and earlier stocks),
    // then rates once, then smooth stocks start at their input (or explicit init)
    for (const s of m.stocks) if (!V[s].hidden) cur[s] = V[s].fn ? V[s].fn(g) : 0;
    for (const s of m.stocks) if (V[s].hidden) cur[s] = 0;
    for (let pass = 0; pass < 3; pass++) {
      for (const r of m.rateOrder) cur[r] = V[r].fn ? V[r].fn(g) : 0;
      for (const s of m.stocks) {
        const v = V[s];
        if (!v.hidden) continue;
        cur[s] = v.initAst ? compile(v.initAst)(g) : compile(v.smoothInput)(g);
      }
    }

    let failed = null;
    for (let k = 0; k <= N; k++) {
      cur.time = t;
      for (const r of m.rateOrder) cur[r] = V[r].fn ? V[r].fn(g) : 0;
      times[k] = t;
      for (const n of names) {
        const x = cur[n];
        if (!Number.isFinite(x) && !failed) failed = { name: n, t };
        S[n][k] = x;
      }
      if (failed) break;
      if (k === N) break;
      for (const s of m.stocks) {
        const v = V[s];
        let net = 0;
        for (const f of v.inflows) net += cur[f];
        for (const f of v.outflows) net -= cur[f];
        cur[s] += m.dt * net;
      }
      t = m.t0 + (k + 1) * m.dt;
    }
    return { times, series: S, N, failed, consts: Object.fromEntries(m.consts.map((c) => [c, cur[c]])) };
  }

  // ------------------------------------------------------- causal graph
  // Edge x→z for every name z's equation uses; flow→stock edges for pipes.
  function graph(m) {
    const V = m.vars;
    const edges = [];
    const byKey = {};
    const add = (e) => { const k = e.from + '>' + e.to; if (byKey[k]) return byKey[k]; byKey[k] = e; edges.push(e); return e; };
    for (const n of m.order) {
      const v = V[n];
      if (v.kind === 'aux' || v.kind === 'flow') {
        for (const r of v.refs) if (V[r]) add({ from: r, to: n, kind: 'info' });
      }
      if (v.kind === 'flow') {
        if (v.to) add({ from: n, to: v.to, kind: 'flow', sign: 1 });
        if (v.from) add({ from: n, to: v.from, kind: 'flow', sign: -1 });
      }
    }
    const out = {};
    for (const n of m.order) out[n] = [];
    for (const e of edges) out[e.from].push(e);
    return { edges, out, byKey };
  }

  // Partial-derivative sign of each info edge, sampled over the run.
  function polarities(m, G, sim) {
    const V = m.vars;
    const S = sim.series;
    const N = sim.failed ? 0 : sim.N;
    const stride = Math.max(1, Math.floor(N / 200));
    for (const e of G.edges) {
      if (e.kind === 'flow') { e.pol = e.sign > 0 ? '+' : '-'; continue; }
      const z = V[e.to];
      if (!z.fn) { e.pol = '+'; continue; }
      let pos = 0, neg = 0;
      for (let k = 0; k <= N; k += stride) {
        const base = (n) => (n === 'time' ? sim.times[k] : n === 'dt' ? m.dt : S[n] ? S[n][k] : sim.consts[n] !== undefined ? sim.consts[n] : 0);
        const x = base(e.from);
        const h = Math.max(1e-6, Math.abs(x) * 1e-4);
        const up = z.fn((n) => (n === e.from ? x + h : base(n)));
        const dn = z.fn((n) => (n === e.from ? x - h : base(n)));
        const d = up - dn;
        if (d > 1e-12 * Math.max(1, Math.abs(up))) pos++;
        else if (d < -1e-12 * Math.max(1, Math.abs(up))) neg++;
      }
      const tot = pos + neg;
      e.pol = tot === 0 ? (e.from in sim.consts ? '+' : '0') : pos >= 0.95 * tot ? '+' : neg >= 0.95 * tot ? '-' : '±';
    }
  }

  // Johnson's algorithm for elementary cycles.
  function findCycles(nodes, out, cap) {
    cap = cap || 400;
    const idx = new Map(nodes.map((n, i) => [n, i]));
    const adj = nodes.map((n) => (out[n] || []).map((e) => idx.get(e.to)).filter((x) => x !== undefined));
    const cycles = [];
    const n = nodes.length;
    for (let s = 0; s < n && cycles.length < cap; s++) {
      const blocked = new Array(n).fill(false);
      const B = Array.from({ length: n }, () => new Set());
      const stack = [];
      const unblock = (u) => {
        blocked[u] = false;
        for (const w of B[u]) { B[u].delete(w); if (blocked[w]) unblock(w); }
      };
      const circuit = (v) => {
        let found = false;
        stack.push(v);
        blocked[v] = true;
        for (const w of adj[v]) {
          if (w < s) continue;
          if (w === s) { if (cycles.length < cap) cycles.push(stack.map((i) => nodes[i])); found = true; }
          else if (!blocked[w] && circuit(w)) found = true;
        }
        if (found) unblock(v);
        else for (const w of adj[v]) if (w >= s) B[w].add(v);
        stack.pop();
        return found;
      };
      circuit(s);
    }
    return cycles;
  }

  // ------------------------------------------------------ loop dominance
  // Link score (Schoenberg et al. 2020):
  //   info x→z:  |Δx z / Δz| · sign(Δx z / Δx), with Δx z the change in z from x alone
  //   flow f→S:  ±|Δf / Δ(net flow of S)|  (+ for an inflow, − for an outflow)
  // Loop score is the product of its link scores; relative scores share the
  // total so that Σ|relative| = 1 at each step.
  function loopsThatMatter(m, G, sim, loops) {
    const V = m.vars;
    const S = sim.series;
    const N = sim.failed ? 0 : sim.N;
    const used = new Map();
    for (const L of loops) for (const e of L.edges) used.set(e.from + '>' + e.to, e);
    const net = {};
    for (const s of m.stocks) {
      const a = new Float64Array(N + 1);
      for (let k = 0; k <= N; k++) {
        let x = 0;
        for (const f of V[s].inflows) x += S[f][k];
        for (const f of V[s].outflows) x -= S[f][k];
        a[k] = x;
      }
      net[s] = a;
    }
    const linkScore = new Map();
    for (const [key, e] of used) {
      const ls = new Float64Array(N + 1);
      for (let k = 1; k <= N; k++) {
        if (e.kind === 'flow') {
          const dnet = net[e.to][k] - net[e.to][k - 1];
          const df = S[e.from][k] - S[e.from][k - 1];
          ls[k] = Math.abs(dnet) < 1e-14 ? 0 : e.sign * Math.abs(df / dnet);
        } else {
          const z = V[e.to];
          const dz = S[e.to][k] - S[e.to][k - 1];
          const dx = S[e.from][k] - S[e.from][k - 1];
          if (Math.abs(dz) < 1e-14 || Math.abs(dx) < 1e-14) { ls[k] = 0; continue; }
          const prev = (n) => (n === 'time' ? sim.times[k - 1] : n === 'dt' ? m.dt : S[n] ? S[n][k - 1] : sim.consts[n] || 0);
          const zx = z.fn((n) => (n === e.from ? S[n][k] : prev(n)));
          const dxz = zx - S[e.to][k - 1];
          ls[k] = Math.abs(dxz / dz) * Math.sign(dxz / dx);
        }
      }
      ls[0] = ls[1] || 0;
      linkScore.set(key, ls);
    }
    const scored = loops;
    const raw = scored.map((L) => {
      const a = new Float64Array(N + 1);
      for (let k = 0; k <= N; k++) {
        let p = 1;
        for (const e of L.edges) p *= linkScore.get(e.from + '>' + e.to)[k];
        a[k] = p;
      }
      return a;
    });
    const dominant = new Int16Array(N + 1).fill(-1);
    for (let k = 0; k <= N; k++) {
      let tot = 0;
      for (const a of raw) tot += Math.abs(a[k]);
      let best = -1, bv = 0;
      scored.forEach((L, i) => {
        const r = tot > 0 ? raw[i][k] / tot : 0;
        L.share[k] = r;
        if (Math.abs(r) > bv + 1e-12) { bv = Math.abs(r); best = L.index; }
      });
      dominant[k] = best;
    }
    return dominant;
  }

  // ------------------------------------------------------------ run all
  function run(text, overrides) {
    const m = build(text);
    const result = { model: m, errors: m.errors };
    if (m.errors.length) return result;
    const sim = simulate(m, overrides);
    result.sim = sim;
    if (sim.failed) {
      const v = m.vars[sim.failed.name];
      const who = v.hidden ? v.owner : sim.failed.name;
      m.errors.push({ line: m.vars[who].line, msg: '"' + who + '" stops being a number at time ' + +sim.failed.t.toFixed(3) + '. Check for a division by zero or runaway growth' });
      return result;
    }
    const G = graph(m);
    polarities(m, G, sim);
    result.graph = G;

    const nodes = m.order.filter((n) => m.vars[n].kind !== 'const');
    const cycles = findCycles(nodes, G.out);
    const V = m.vars;
    let loops = cycles.map((c) => {
      const edges = c.map((n, i) => G.byKey[n + '>' + c[(i + 1) % c.length]]);
      const pols = edges.map((e) => e.pol);
      let sign = 1, unknown = false;
      for (const p of pols) { if (p === '-') sign = -sign; else if (p !== '+') unknown = true; }
      const display = c.filter((n) => !V[n].hidden);
      const internal = display.length === 0;
      return {
        nodes: c, display, edges,
        type: unknown ? '?' : sign > 0 ? 'R' : 'B',
        internal,
        owner: internal ? V[c[0]].owner : null,
        label: '',
      };
    });
    // A smooth()'s own adjustment loop is kept for the dominance arithmetic
    // (leaving it out inflates the loops that pass through the delay), but it
    // is not drawn or listed.
    loops.sort((a, b) => (a.internal - b.internal) || a.display.length - b.display.length || a.display.join().localeCompare(b.display.join()));
    // names from `loop "…": a, b, c` — the shortest loop containing every listed node
    for (const ln of m.loopNames) {
      const want = ln.nodes;
      const miss = want.filter((n) => !V[n]);
      if (miss.length) { m.errors.push({ line: ln.line, msg: 'Loop "' + ln.label + '" names ' + miss.join(', ') + ', not in the model' }); continue; }
      const hit = loops.filter((L) => !L.internal && want.every((n) => L.display.includes(n)) && !L.label);
      if (!hit.length) { m.errors.push({ line: ln.line, msg: 'No feedback loop passes through all of ' + want.join(', ') }); continue; }
      hit.sort((a, b) => a.display.length - b.display.length);
      hit[0].label = ln.label;
      hit[0].named = m.loopNames.indexOf(ln);
    }
    // named loops are numbered first, in the order they are named
    loops.sort((a, b) => (a.internal - b.internal) || ((a.named ?? 1e9) - (b.named ?? 1e9)) || a.display.length - b.display.length || a.display.join().localeCompare(b.display.join()));
    const count = { R: 0, B: 0, '?': 0, D: 0 };
    loops.forEach((L, i) => {
      L.index = i;
      L.id = L.internal ? 'D' + (++count.D) : (L.type === '?' ? 'L' : L.type) + (++count[L.type]);
      L.share = new Float64Array(sim.N + 1);
    });
    result.loops = loops;
    result.dominant = loopsThatMatter(m, G, sim, loops);
    // display links: collapse smooth() chains into one link with a delay mark
    result.links = displayLinks(m, G);
    return result;
  }

  function displayLinks(m, G) {
    const V = m.vars;
    const links = [];
    const seen = new Set();
    const push = (l) => { const k = l.from + '>' + l.to; if (seen.has(k)) return; seen.add(k); links.push(l); };
    for (const e of G.edges) {
      if (e.kind !== 'info') continue;
      const a = V[e.from], b = V[e.to];
      if (a.hidden || b.hidden) continue;
      push({ from: e.from, to: e.to, pol: e.pol, delay: false, path: [e] });
    }
    // input → hiddenFlow → hiddenStock → owner
    for (const s of m.stocks) {
      const h = V[s];
      if (!h.hidden) continue;
      const hf = s + 'f';
      const toOwner = G.byKey[s + '>' + h.owner];
      const stockEdge = G.byKey[hf + '>' + s];
      for (const e of G.edges) {
        if (e.to !== hf || e.from === s) continue;
        if (V[e.from].hidden) continue;
        const pols = [e.pol, stockEdge.pol, toOwner ? toOwner.pol : '+'];
        let sign = 1, unk = false;
        for (const p of pols) { if (p === '-') sign = -sign; else if (p !== '+') unk = true; }
        push({ from: e.from, to: h.owner, pol: unk ? '±' : sign > 0 ? '+' : '-', delay: true, path: [e, stockEdge, toOwner].filter(Boolean) });
      }
    }
    return links;
  }

  function niceName(n) { return n.replace(/_/g, ' '); }

  return { parseExpr, compile, parseModel, build, simulate, run, findCycles, niceName };
});
