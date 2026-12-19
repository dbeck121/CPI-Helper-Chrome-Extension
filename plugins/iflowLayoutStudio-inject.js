// iFlow Layout Studio • GPL-3.0 • Zefeng Yuan
// One invocation per toolbar or popup. Never accept model data, IDs or coordinates from the DOM.
(() => {
  "use strict";
  const zh = /^zh/i.test(globalThis.navigator?.language || "");
  const txt = (en, cn) => (zh ? cn : en);
  class LayoutError extends Error {}
  const limits = { gapX: [40, 300, 72], gapY: [36, 240, 64], padding: [28, 120, 40], nodeWidth: [64, 240, 100] };
  const modes = ["horizontal", "vertical", "compact", "layered"];
  const settings = (input) => {
    const o = { mode: modes.includes(input?.mode) ? input.mode : modes[0] };
    for (const [k, [min, max, def]] of Object.entries(limits)) {
      const n = Number(input?.[k]);
      o[k] = Number.isFinite(n) ? Math.min(max, Math.max(min, Math.round(n))) : def;
    }
    return o;
  };
  function check(condition, message = txt("Unsupported SAP diagram. No layout was applied.", "无法识别这个 SAP 画布，未应用布局。")) {
    if (!condition) throw new LayoutError(message);
  }
  const box = ({ x, y, width, height }) => ({ x, y, width, height });
  const center = (s) => [s.x + s.width / 2, s.y + s.height / 2];
  const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
  const number = (n) => Number.isFinite(n) && Math.abs(n) < 1000000;
  function validPoints(points) {
    if (!Array.isArray(points) || points.length < 2 || points.length > 4096) return false;
    // Array.every skips holes. A missing bend or coordinate cannot be restored.
    for (const point of points) {
      if (!Array.isArray(point) || point.length !== 2 || !number(point[0]) || !number(point[1])) return false;
    }
    return true;
  }

  // Arrange each scope independently. Contract links between descendants to
  // their representatives at the lowest common ancestor (e.g. pool -> receiver).
  function plan(graph, input) {
    const options = settings(input),
      vertical = options.mode === "vertical",
      layered = options.mode === "layered";
    const scale = options.mode === "compact" ? 0.6 : 1,
      pad = Math.max(26, Math.round(options.padding * scale));
    const dx = Math.round(options.gapX * scale),
      dy = Math.round(options.gapY * scale);
    const origin = { children: [], depth: 0 },
      nodes = new Map();
    for (const item of graph.nodes) {
      const parent = item.parent === null ? origin : nodes.get(item.parent);
      check(parent && !nodes.has(item.id) && parent.depth < 40);
      // Keep working nodes uniform. Neither display names nor editor objects
      // are needed for ranking, packing and routing.
      const { id, index, type, x, y, width, height } = item;
      const n = {
        id, index, type, x, y, width, height, parent, depth: parent.depth + 1, children: [],
        rank: 0, indegree: 0, out: [], prev: [], row: 0, done: false, weight: 0, band: null, slot: 0,
        entry: undefined, exit: undefined, firstLink: null, destinations: null, contact: null, dock: null, inlets: 0,
      };
      nodes.set(n.id, n);
      parent.children.push(n);
    }
    let cycles = 0;
    const siblings = new Map();
    for (const link of graph.edges) {
      let a = nodes.get(link.from),
        b = nodes.get(link.to);
      check(a && b, txt("Unresolved connector. Refresh the SAP editor.", "无法识别连线，请刷新 SAP 编辑器。"));
      // Remember the actual endpoint before collapsing edges to process level.
      if (a.depth === 1 && b.depth === 2 && /Participant$/.test(a.type)) {
        a.contact = b;
        if (link.message) b.sender = b.sender === undefined ? a : null;
        if (vertical) b.parent.inlets++;
      }
      if (b.depth === 1 && a.depth >= 2 && /Participant$/.test(b.type)) {
        if (a.depth === 2) b.contact = a;
        b.sourceStep = a;
      }
      // Count parallel links before contracting endpoints into their common scope.
      if (!a.firstLink) a.firstLink = link;
      else {
        a.destinations ??= new Map([[a.firstLink.to, a.firstLink]]);
        const first = a.destinations.get(link.to);
        if (first) {
          const group = siblings.get(first) || { count: 1, index: 0 };
          group.count++;
          siblings.set(first, group);
          siblings.set(link, group);
        } else a.destinations.set(link.to, link);
      }
      while (a.depth > b.depth) a = a.parent;
      while (b.depth > a.depth) b = b.parent;
      while (a.parent !== b.parent) {
        a = a.parent;
        b = b.parent;
      }
      if (a === b) {
        cycles++;
        continue;
      }
      a.out.push(b);
      b.prev.push(a);
      b.indegree++;
    }
    function layout(scope) {
      const all = scope.children;
      if (!all.length) return;
      for (const child of all) layout(child);
      // Leave one lane below the title for each concurrent exit.
      const outlets = scope.depth === 1 && scope.out.length > 1
        ? scope.out.filter((n) => !n.children.length).length : 0;
      // Standalone Local Processes and event subprocesses get a separate band.
      const root = scope === origin;
      // A loose receiver must not displace the main process. When nothing
      // connects the pools, start with the busiest one and keep stable ties.
      const isolated = (n) => !n.out.length && !n.prev.length;
      const primary = root && all.every(isolated) ? all.reduce((a, b) => (a.children.length >= b.children.length ? a : b)) : null;
      const separate = [],
        list = [];
      for (const n of all) {
        if (n !== primary && (root || n.children.length) && isolated(n)) separate.push(n);
        else list.push(n);
      }
      if (!list.length) list.push(separate.shift());
      // Kahn queue with stable, deterministic entry into otherwise closed cycles.
      const queue = list.filter((x) => !x.indegree),
        rows = [];
      // With a shared sender, align independently triggered processes with
      // its targets. Otherwise entire unrelated pools can block the fan-out.
      if (root && queue.some((n) => !n.children.length && n.contact && n.out.length > 1)) {
        for (const n of queue) {
          if (n.children.length && n.out.length && n.out.every((v) => !v.children.length && !v.out.length)) n.rank = 1;
        }
      }
      let cursor = 0;
      for (let i = 0; i < list.length; i++) {
        if (i === queue.length) {
          while (list[cursor]?.done) cursor++;
          queue.push(list[cursor]);
          cycles++;
        }
        const u = queue[i];
        u.done = true;
        (rows[u.rank] ??= []).push(u);
        for (const v of u.out)
          if (!v.done) {
            v.rank = Math.max(v.rank, u.rank + 1);
            if (--v.indegree === 0) queue.push(v);
          }
      }
      // SAP rebuilds message routes on reopen. Give independent senders a
      // shared vertical pitch with their starts, even for a vertical trunk.
      const inputs = rows[0];
      if (!root && scope.parent === origin && inputs.length > 1 && scope.prev.length === inputs.length &&
          inputs.every((n) => n.sender?.out.length === 1 && !n.sender.prev.length && !n.sender.children.length &&
            n.type === "StartEvent" && n.sender.height >= n.height && !(n.sender.height % 2) && !(n.height % 2))) {
        scope.aligned = true;
        inputs.aligned = true;
        // Even at the smallest compact gap, leave room for distinct bends.
        if (options.mode !== "vertical" && rows[1]?.length === 1 && rows[1][0].prev.length === inputs.length) {
          inputs.after = Math.max(dx, 16 + 4 * (inputs.length - 1));
        }
        inputs.sort((a, b) => a.index - b.index);
      }
      // Keep external participants beside the process. Entering vertically
      // through SAP's process heading can obscure the title and the adapter.
      const partners = root && list.some((n) => n.contact && !n.children.length);
      const vertical = options.mode === "vertical" && !partners;
      const along = vertical ? "height" : "width",
        across = vertical ? "width" : "height";
      const crossAxis = vertical ? "x" : "y";
      const gap = (vertical ? dx : dy) + (layered ? 28 : 0);
      const advance = vertical ? dy : dx;
      const left = root ? 40 : pad + 18,
        // SAP draws a 32-unit heading even when the user requests compact padding.
        top = root ? 40 : Math.max(pad,
          !vertical && outlets > 1 ? 44 + 8 * (outlets - 1) : 0,
          !scope.aligned && scope.inlets > 1 ? 64 + 32 * (scope.inlets - 2) : 40);
      let start = vertical ? top : left,
        span = 0;
      for (const row of rows) {
        if (row.length === 1) {
          row.extent = row[0][across];
          span = Math.max(span, row.extent);
          continue;
        }
        for (const u of row) {
          u.weight = u.prev.length ? u.prev.reduce((s, n) => s + n.row, 0) / u.prev.length : u.row;
        }
        // Order independent senders from farthest to nearest event. Reserve a
        // separate track for each turn below the heading, leaving one direct approach.
        const first = row[0].contact;
        if (partners && first && (!first.parent.inlets || first.parent.inlets === row.length) &&
            row.every((n) => n.contact?.parent === first.parent && n.contact.rank === first.rank && !n.prev.length && n.out.length === 1)) {
          if (new Set(row.map((n) => n.contact)).size === row.length) {
            if (first.parent.aligned) {
              for (const n of row) n.dock = n.contact;
            } else if (first.parent.inlets) row.inletPool = first.parent;
            else row.sideInlets = true;
            for (const n of row) n.weight = row.inletPool ? -n.contact.x : n.contact.y;
          }
        }
        // Keep distinct receivers in source order, including those attached
        // to an exception subprocess. A tie starts with the rightmost task.
        if (partners && row.every((n) => !n.children.length && n.prev.length === 1 && !n.out.length &&
            n.prev[0] === row[0].prev[0] && /Task|Activity|Event/.test(n.sourceStep?.type)) &&
            new Set(row.map((n) => n.sourceStep)).size === row.length) {
          row.outlets = true;
          for (const n of row) {
            const step = n.sourceStep;
            n.weight = step.y + step.height / 2;
            n.sourceX = step.x;
            for (let parent = step.parent; parent.depth > 1; parent = parent.parent) {
              n.weight += parent.y;
              n.sourceX += parent.x;
            }
          }
        }
        // Keep processes feeding the same receiver together when one sender
        // drives the entire column. Independent timer pools have no inlet.
        if (partners && rows[0].length === 1 && rows[0][0].out.length > 1 && row === rows[1] &&
            row.every((n) => n.children.length && n.out.every((v) => !v.children.length && !v.out.length))) {
          for (const n of row) n.weight = n.out.length ? n.out.reduce((sum, v) => sum + v.index, 0) / n.out.length : 0;
        }
        // SAP collection order can be the reverse of the author's branch order.
        // Preserve existing tracks when upstream positions are tied.
        if (!row.aligned) row.sort((a, b) => a.weight - b.weight || (row.outlets && b.sourceX - a.sourceX) || a[crossAxis] - b[crossAxis] || a.index - b.index);
        row.forEach((v, i) => {
          v.row = i;
          if (row.outlets) v.outlets = row.length;
        });
        row.extent = row.aligned && vertical ? row.reduce((w, n) => Math.max(w, n.width), options.nodeWidth) + 120 : row.reduce((s, n) => s + n[across] + gap, -gap);
        span = Math.max(span, row.extent);
      }
      // Keep unequal branches on their original tracks until they merge.
      // Reserve the widest member of each track, even if earlier arms terminate.
      let band;
      for (const row of rows) {
        if (row.length === 1 || (row.aligned && vertical)) {
          band = null;
          continue;
        }
        const continuing = !!band && row.every((n) => n.prev.length === 1 && n.prev[0].out.length === 1 && n.prev[0].band === band && n.prev[0].rank + 1 === n.rank);
        if (!continuing) band = { widths: [], extent: 0 };
        row.band = band;
        row.forEach((n, i) => {
          n.band = band;
          n.slot = continuing ? n.prev[0].slot : i;
          band.widths[n.slot] = Math.max(band.widths[n.slot] || 0, n[across], row.aligned ? n.sender.height : 0);
        });
      }
      for (const { band } of rows) {
        if (!band || band.centers) continue;
        band.centers = band.widths.map((width) => {
          const mid = band.extent + width / 2;
          band.extent += width + gap;
          return mid;
        });
        band.extent -= gap;
        span = Math.max(span, band.extent);
      }
      if (partners) {
        for (const n of list) {
          if (!n.contact || n.children.length) continue;
          const count = n.out.length + n.prev.length;
          if (count > 1 && (!n.out.length || !n.prev.length)) {
            const row = rows[n.out.length ? n.rank : n.rank - 1];
            if (row && count <= (n.height - 12) / 2 + 1) {
              n.track = row.tracks ?? 0;
              row.tracks = n.track + count;
              row.after = Math.max(row.after ?? advance, 24 + row.tracks * 10);
            }
          }
          if (count !== 1) continue;
          const peer = n.contact, pool = peer.parent, incoming = n.out.length === 1;
          const earlier = incoming ? n : pool, later = incoming ? pool : n;
          if (later.rank !== earlier.rank + 1) continue;
          // SAP centers the adapter caption on a straight message flow. Keep
          // its midpoint at least 48 units outside the process border.
          const inset = incoming ? peer.x : pool.width - peer.x - peer.width;
          const row = rows[earlier.rank];
          const clearance = incoming && !pool.aligned && (pool.inlets === 2 || row.inletPool) ? peer.x + peer.width / 2 + 104 : Math.min(260, inset + 96);
          row.after = Math.max(row.after || advance, clearance, row.sideInlets ? 124 + 24 * row.length : 0);
          if (rows[n.rank].length === 1) n.dock = peer;
          if (rows[pool.rank].length === 1 && n.dock) {
            const lift = Math.ceil(top + n.height / 2 - peer.y - peer.height / 2);
            pool.minY = Math.max(pool.minY || top, lift);
          }
        }
      }
      for (const row of rows) {
        const extent = row.band?.extent ?? row.extent;
        const offset = (vertical ? left : top) + (layered ? 0 : Math.floor((span - extent) / 2));
        const cell = (n) => (vertical ? n.height : Math.max(n.width, options.nodeWidth));
        let size = row.reduce((m, n) => Math.max(m, cell(n)), 0);
        if (vertical && row.aligned) {
          let cursor = start;
          for (const n of row) {
            n.x = left;
            n.y = cursor + (n.sender.height - n.height) / 2;
            n.entry = n.y - 10;
            n.exit = n.y + n.height + 10;
            cursor += n.sender.height + dy;
          }
          start = cursor;
          continue;
        }
        // Stagger top ports so no vertical segment passes through a sender above it.
        if (row.inletPool && row.length > 2) {
          let offsetX = 0;
          for (const n of row) {
            n.inletX = offsetX;
            size = Math.max(size, offsetX + n.width);
            if (n.row < row.length - 2) offsetX += n.width + 16;
          }
        }
        for (const n of row) {
          n[vertical ? "y" : "x"] = start + (n.inletX ?? Math.floor((size - n[along]) / 2));
          n[vertical ? "x" : "y"] = offset + (row.band ? Math.floor(row.band.centers[n.slot] - n[across] / 2) : 0);
          if (n.minY && n.y < n.minY) n.y = n.minY;
          // Routes can always leave via the gap outside the entire rank,
          // even when the chosen shape is shorter than its neighbours.
          n.entry = start - Math.min(10, advance / 2);
          n.exit = start + size + Math.min(10, advance / 2);
        }
        start += size + (row.after ?? advance);
      }
      let w = vertical ? left + span : start - advance,
        h = vertical ? start - advance : top + span;
      if (partners) {
        for (const row of rows) {
          if (row.sideInlets) {
            // In SAP a very short dogleg places the adapter text on the line.
            // Use a direct port where possible and order the other bends by side.
            const edgeX = row.reduce((max, n) => Math.max(max, n.x + n.width), 0);
            for (const n of row) {
              const port = n.contact.parent.y + n.contact.y + n.contact.height / 2;
              if (port >= n.y + 36 && port <= n.y + n.height - 8) n.direct = true;
              else n.bend = edgeX + 96 + 24 * (port > n.y + n.height / 2 ? row.length - 1 - n.row : n.row);
            }
          }
          if (row.length === 1 && row[0].minY) h = Math.max(h, row[0].y + row[0].height);
          if (!row.inletPool) continue;
          const shift = row.inletPool.y + 72 - row[0].y;
          if (shift <= 0) continue;
          for (const n of row) {
            n.y += shift;
            h = Math.max(h, n.y + n.height);
          }
        }
        // Place shared receivers near their source pools.
        // Clamp the whole column in both directions to preserve its row gaps.
        for (const row of rows) {
          if (!row.some((n) => n.track !== undefined) ||
              !row.every((n) => !n.children.length && !n.out.length && n.sourceStep && n.prev.length)) continue;
          let limit = top;
          for (const n of row) {
            const anchors = n.prev.map((pool) => pool.y + pool.height / 2).sort((a, b) => a - b);
            if (anchors.length === 1) {
              const step = n.sourceStep;
              anchors[0] = step.y + step.height / 2;
              for (let p = step.parent; p !== origin; p = p.parent) anchors[0] += p.y;
            }
            n.y = Math.max(limit, Math.round(anchors[Math.floor((anchors.length - 1) / 2)] - n.height / 2));
            limit = n.y + n.height + gap;
          }
          limit = h;
          for (let i = row.length - 1; i >= 0; i--) {
            const n = row[i];
            n.y = Math.min(n.y, limit - n.height);
            limit = n.y - gap;
          }
        }
        for (const n of list) {
          if (!n.dock) continue;
          const port = n.dock.parent.y + n.dock.y + n.dock.height / 2;
          n.y = Math.max(top, Math.round(port - n.height / 2));
          h = Math.max(h, n.y + n.height);
        }
      }
      // Pack independent scopes into the unused cross-axis space.
      // In vertical mode place them beside the main flow, not below its last step.
      let cursorX = left,
        cursorY = top;
      // Keep a clear exit before any detached subprocesses are packed.
      if (!root) scope.channel = (vertical ? w : h) + 12;
      const widthLimit = w,
        heightLimit = h;
      if (vertical) cursorX = w + dx;
      else cursorY = h + gap;
      for (const n of separate) {
        if (vertical && cursorY > top && cursorY + n.height > heightLimit) {
          cursorY = top;
          cursorX = w + dx;
        } else if (!vertical && cursorX > left && cursorX + n.width > widthLimit) {
          cursorX = left;
          cursorY = h + gap;
        }
        n.x = cursorX;
        n.y = cursorY;
        w = Math.max(w, n.x + n.width);
        h = Math.max(h, n.y + n.height);
        if (vertical) cursorY += n.height + dy;
        else cursorX += n.width + dx;
      }
      scope.width = Math.max(root ? 0 : 240, w + pad);
      scope.height = Math.max(root ? 0 : 140, h + pad);
    }
    layout(origin);
    const boxes = new Map();
    for (const n of nodes.values()) {
      if (n.parent !== origin) {
        n.x += n.parent.x;
        n.y += n.parent.y;
        const shift = vertical ? n.parent.y : n.parent.x;
        n.entry += shift;
        n.exit += shift;
      }
      check([n.x, n.y, n.width, n.height].every(number), txt("Layout exceeds the editor coordinate limit. Reduce spacing.", "超出编辑器坐标范围，请缩小间距。"));
      boxes.set(n.id, box(n));
    }
    // A spatial grid keeps route checks local, including on long chains.
    const cells = new Map(),
      cellIndex = (coordinate) => Math.floor(coordinate / 128),
      key = (x, y) => x * 10000 + y;
    for (const n of nodes.values())
      if (!n.children.length) {
        check(n.width <= 4096 && n.height <= 4096);
        const lastCol = cellIndex(n.x + n.width), lastRow = cellIndex(n.y + n.height);
        for (let col = cellIndex(n.x); col <= lastCol; col++) {
          for (let row = cellIndex(n.y); row <= lastRow; row++) {
            const k = key(col, row), bucket = cells.get(k);
            if (bucket) bucket.push(n);
            else cells.set(k, [n]);
          }
        }
      }
    const titles = [...nodes.values()].filter(n => n.children.length);
    let avoidTitles = false;
    function clear(route) {
      for (let i = 1; i < route.length; i++) {
        const [x, y] = route[i - 1],
          [u, v] = route[i];
        const left = Math.min(x, u),
          right = Math.max(x, u),
          top = Math.min(y, v),
          bottom = Math.max(y, v);
        if (avoidTitles && titles.some(n => left < n.x + n.width && right > n.x && top < n.y + 32 && bottom > n.y)) return false;
        const lastCol = cellIndex(right), lastRow = cellIndex(bottom);
        for (let col = cellIndex(left); col <= lastCol; col++) {
          for (let row = cellIndex(top); row <= lastRow; row++) {
            const bucket = cells.get(key(col, row));
            if (!bucket) continue;
            for (const n of bucket) {
              if (left < n.x + n.width && right > n.x && top < n.y + n.height && bottom > n.y) return false;
            }
          }
        }
      }
      return true;
    }
    // A message can span several pools. Exit through a free strip beside
    // the whole rank, then skirt any intervening pools along the page edge.
    function participantRoute(step, partner, incoming, fan) {
      const [x, y] = center(step), v = fan?.port ?? center(partner)[1];
      const end = incoming ? partner.x + partner.width : partner.x;
      const lane = fan?.lane ?? (incoming ? partner.exit : partner.entry);
      const pool = step.parent;
      if (!Number.isFinite(lane)) return;
      const near = incoming ? pool.x + 12 : pool.x + pool.channel;
      const rails = [pool.y + (vertical ? pool.height - 12 : pool.channel), pool.y + 36];
      const outer = [origin.height - 12, 18];
      if (y + v < origin.height) outer.reverse();
      if (Math.abs(y - rails[1]) < Math.abs(y - rails[0])) rails.reverse();
      function connect(points) {
        const route = [...points, [lane, v], [end, v]];
        if (clear(route)) return incoming ? route.reverse() : route;
      }
      for (const via of incoming ? [step.entry, step.exit] : [step.exit, step.entry]) {
        if (!Number.isFinite(via)) continue;
        const start = vertical
          ? [[x, via > y ? step.y + step.height : step.y], [x, via]]
          : [[via > x ? step.x + step.width : step.x, y], [via, y]];
        if (vertical) {
          const direct = connect([...start, [lane, via]]);
          if (direct) return direct;
        }
        if (fan && !vertical && !incoming && pool.depth === 1) {
          const rail = pool.y + 36 + fan.slot * 6;
          if (rail < step.y - 2) {
            const local = connect([...start, [via, rail], [lane, rail]]);
            if (local) return local;
          }
        }
        for (const rail of rails) {
          const side = vertical ? [...start, [near, via], [near, rail]] : [...start, [via, rail]];
          const local = connect([...side, [lane, rail]]);
          if (local) return local;
          const gap = incoming ? pool.entry : pool.exit;
          if (!Number.isFinite(gap)) continue;
          for (const border of outer) {
            const around = connect([...side, [gap, rail], [gap, border], [lane, border]]);
            if (around) return around;
          }
        }
      }
    }
    function detour(a, b, vertical) {
      const [x, y] = center(a),
        [u, v] = center(b);
      const exits = (n) => (a.parent === b.parent && Number.isFinite(n.entry) ? [n.exit, n.entry] : vertical ? [n.y + n.height + 10, n.y - 10] : [n.x + n.width + 10, n.x - 10]);
      const lanes = vertical ? [Math.max(a.x + a.width, b.x + b.width) + 18, Math.min(a.x, b.x) - 18, origin.width - 10, 18] : [Math.max(a.y + a.height, b.y + b.height) + 18, Math.min(a.y, b.y) - 18, origin.height - 10, 18];
      if (a.parent === b.parent && Number.isFinite(a.parent.channel)) {
        const scope = a.parent;
        lanes.splice(2, 0, (vertical ? scope.x : scope.y) + scope.channel);
        // The upper bypass must stay below the process title, even in compact mode.
        if (!vertical && lanes[1] < scope.y + 36) lanes[1] = scope.y + scope.channel - 6;
        // A long vertical bypass around a task would otherwise leave a gateway
        // through its caption. Use the clear side of the entire rank instead.
        if (vertical && a.exit < b.entry && /Event|Gateway/.test(a.type)) {
          for (const lane of [Math.max(a.x + a.width, b.x + b.width) + 18, Math.min(a.x, b.x) - 18, scope.x + scope.channel, scope.x + 12]) {
            const side = lane > x ? 1 : -1;
            const route = [[side > 0 ? a.x + a.width : a.x, y], [lane, y], [lane, b.entry], [u, b.entry], [u, b.y]];
            if (Math.abs(lane - x) >= 36 && lane > scope.x && lane < scope.x + scope.width && clear(route)) return route;
          }
        }
      }
      // Flexible junction in the free space before the next merge avoids
      // sending short branches round the outer perimeter of the diagram.
      if (a.parent === b.parent && a.exit <= b.entry) {
        for (const via of [b.entry, a.exit]) {
          const route = vertical
            ? [
                [x, a.y + a.height],
                [x, via],
                [u, via],
                [u, b.y],
              ]
            : [
                [a.x + a.width, y],
                [via, y],
                [via, v],
                [b.x, v],
              ];
          if (clear(route)) return route;
        }
      }
      for (const lane of lanes)
        for (const start of exits(a))
          for (const end of exits(b).reverse()) {
            const route = vertical
              ? [
                  [x, start > y ? a.y + a.height : a.y],
                  [x, start],
                  [lane, start],
                  [lane, end],
                  [u, end],
                  [u, end > v ? b.y + b.height : b.y],
                ]
              : [
                  [start > x ? a.x + a.width : a.x, y],
                  [start, y],
                  [start, lane],
                  [end, lane],
                  [end, v],
                  [end > u ? b.x + b.width : b.x, v],
                ];
            if (clear(route)) return route;
          }
    }
    // Compact the freshly created route in place. Never drop a reversal.
    function simplify(points) {
      let size = 0;
      for (const p of points) {
        const b = points[size - 1],
          a = points[size - 2];
        if (b && b[0] === p[0] && b[1] === p[1]) continue;
        if (a && ((a[0] === b[0] && b[0] === p[0] && (b[1] - a[1]) * (p[1] - b[1]) > 0) || (a[1] === b[1] && b[1] === p[1] && (b[0] - a[0]) * (p[0] - b[0]) > 0))) size--;
        points[size++] = p;
      }
      points.length = size;
    }
    // Spread shared adapter lines over the participant border. Turn the
    // outermost connections first so the inner ones need not cross them.
    const fans = new Map();
    for (const edge of graph.edges) {
      if (!edge.message || siblings.has(edge)) continue;
      const a = nodes.get(edge.from), b = nodes.get(edge.to);
      const incoming = a.depth === 1, partner = incoming ? a : b, step = incoming ? b : a;
      if (partner.track === undefined || partner.depth !== 1 || partner.children.length || !partner.contact || step.depth !== 2 ||
          (incoming ? partner.out : partner.prev).length < 2) continue;
      if (!fans.has(partner)) fans.set(partner, []);
      fans.get(partner).push({ edge, partner, step, incoming });
    }
    const ports = new Map();
    for (const group of fans.values()) {
      if (group.length < 2) continue;
      const { partner, incoming } = group[0];
      const pitch = Math.min(12, Math.floor((partner.height - 12) / (group.length - 1)));
      if (pitch < 2) continue;
      group.sort((a, b) => center(a.step)[1] - center(b.step)[1] || a.step.x - b.step.x || a.step.index - b.step.index);
      const middle = center(partner)[1];
      const slots = new Map();
      for (const [i, { edge, step }] of group.entries()) {
        const port = middle + Math.round((i - (group.length - 1) / 2) * pitch);
        const level = center(step)[1] < port ? i : group.length - i - 1;
        const offset = (partner.track + level) * 10;
        const lane = incoming ? partner.exit + offset : partner.entry - offset;
        const slot = slots.get(step.parent) ?? 0;
        slots.set(step.parent, slot + 1);
        ports.set(edge, { port, lane, slot });
      }
    }
    // Check the middle leg of each elbow against already routed lanes. Keep
    // true fan-in and fan-out trunks. Only a caption detour may switch sides.
    const rails = [new Map(), new Map()];
    function nearSymbol(a, b, edge) {
      const l = Math.min(a[0], b[0]), r = Math.max(a[0], b[0]), t = Math.min(a[1], b[1]), d = Math.max(a[1], b[1]);
      const lastX = cellIndex(r + 36), firstY = cellIndex(t - 16), lastY = cellIndex(d);
      for (let x = cellIndex(l - 36); x <= lastX; x++) {
        for (let y = firstY; y <= lastY; y++) {
          const bucket = cells.get(key(x, y));
          if (!bucket) continue;
          for (const n of bucket) {
            if (n.id !== edge.from && n.id !== edge.to && l <= n.x + n.width && r >= n.x && t <= n.y + n.height && d >= n.y) return true;
            const bottom = n.y + n.height;
            if (t < bottom + 16 && d > bottom && l < n.x + n.width / 2 + 35 && r > n.x + n.width / 2 - 35 && /Event|Gateway/.test(n.type)) return true;
          }
        }
      }
      return false;
    }
    function conflicts(a, b, edge) {
      const axis = a[0] === b[0] ? 0 : 1, along = 1 - axis;
      const tracks = rails[axis].get(a[axis]);
      if (!tracks) return false;
      const first = Math.min(a[along], b[along]), last = Math.max(a[along], b[along]);
      for (const s of tracks) if (edge.from !== s.edge.from && edge.to !== s.edge.to && first < s.last && last > s.first) return true;
      return false;
    }
    function spread(points, edge) {
      for (let i = 2; i + 1 < points.length; i++) {
        const a = points[i - 1], b = points[i];
        const axis = a[0] === b[0] ? 0 : 1;
        const pos = a[axis];
        const target = nodes.get(edge.to), source = nodes.get(edge.from);
        const bypass = !edge.message && !axis && !vertical && source.parent === target.parent && target.rank > source.rank + 1 && pos < target.entry;
        if (bypass || conflicts(a, b, edge) || nearSymbol(a, b, edge) || conflicts(points[i - 2], a, edge) || conflicts(b, points[i + 1], edge)) {
          const start = points[i - 2][axis], end = points[i + 1][axis];
          for (let k = bypass ? 0 : 1; k <= 18; k++) {
            const lane = k ? pos + (k % 2 ? -1 : 1) * (k <= 16 ? Math.ceil(k / 2) * 8 : 4) : target.entry;
            if (lane < 8 || lane > (axis ? origin.height : origin.width) - 5 || (lane - start) * Math.sign(pos - start) < 5 || (lane - end) * Math.sign(pos - end) < 5) continue;
            a[axis] = b[axis] = lane;
            if (!conflicts(a, b, edge) && (i > 2 || !conflicts(points[i - 2], a, edge)) && (i + 2 < points.length || !conflicts(b, points[i + 1], edge)) && !nearSymbol(a, b, edge) && clear(points)) break;
            a[axis] = b[axis] = pos;
          }
        }
      }
      // If the shared part is a terminal leg, move the approach, keeping the
      // new entry on the outline and retaining a readable straight lead.
      const approach = (reverse) => {
        const p = points.at(reverse ? -1 : 0), q = points.at(reverse ? -2 : 1);
        if (!conflicts(p, q, edge) && !nearSymbol(p, q, edge)) return;
        const line = reverse ? points.slice().reverse() : points;
        const node = nodes.get(reverse ? edge.to : edge.from);
        const [cx, cy] = center(node);
        const event = /Event|Gateway/.test(node.type);
        const axis = p[0] === q[0] ? 0 : 1, along = 1 - axis;
        const dir = Math.sign(q[along] - p[along]);
        const turn = p[along] + dir * 10;
        if (Math.abs(q[along] - p[along]) < 16) return;
        const scope = node.parent;
        const lo = axis ? scope.y + 36 : scope.x + 10;
        const hi = axis ? scope.y + scope.height - 10 : scope.x + scope.width - 10;
        for (const lane of [p[axis] - 12, p[axis] + 12, p[axis] - 40, p[axis] + 40, lo, hi, p[axis] + 2 * options.nodeWidth, p[axis] - 2 * options.nodeWidth]) {
          if (!Number.isFinite(lane) || lane < 8 || lane < lo || lane > hi) continue;
          const offset = lane - p[axis];
          const point = (a, b) => axis ? [b, a] : [a, b];
          const lead = !axis && event && dir > 0
            ? [[cx + Math.sign(offset) * node.width / 2, cy], [lane, cy]]
            : [p, point(p[axis], turn), point(lane, turn)];
          const candidate = [...lead, point(lane, q[along]), ...line.slice(2)];
          if ((line[2][axis] - q[axis]) * (line[2][axis] - lane) <= 0) continue;
          if (candidate.slice(1, lead.length + 2).some((b, i) => conflicts(candidate[i], b, edge) || nearSymbol(candidate[i], b, edge))) continue;
          if (!clear(candidate)) continue;
          points.splice(0, points.length, ...(reverse ? candidate.reverse() : candidate));
          return;
        }
      };
      approach(false);
      approach(true);
      for (let i = 1; i < points.length; i++) {
        const a = points[i - 1], b = points[i];
        const axis = a[0] === b[0] ? 0 : 1, along = 1 - axis;
        const tracks = rails[axis], pos = a[axis];
        if (!tracks.has(pos)) tracks.set(pos, []);
        tracks.get(pos).push({edge, first: Math.min(a[along], b[along]), last: Math.max(a[along], b[along])});
      }
    }
    let crossings = 0;
    const paths = new Map();
    for (const edge of graph.edges) {
      const a = nodes.get(edge.from),
        b = nodes.get(edge.to);
      const [x, y] = center(a),
        [u, v] = center(b);
      const right = a.x + a.width,
        bottom = a.y + a.height;
      avoidTitles = !!edge.message;
      // Outer messages run across the page even when the inner steps run down.
      const incoming = a.contact && b.depth === 2 && !a.children.length;
      const outgoing = b.contact && a.depth === 2 && !b.children.length;
      const vertical = options.mode === "vertical" && !incoming && !outgoing;
      let points,
        checked = false;
      const straight = vertical ? x === u && bottom < b.y : y === v && right < b.x;
      if (straight)
        points = vertical
          ? [
              [x, bottom],
              [x, b.y],
            ]
          : [
              [right, y],
              [b.x, v],
            ];
      else if (a === b)
        points = [
          [right, y],
          [right + 14, y],
          [right + 14, a.y - 16],
          [x, a.y - 16],
          [x, a.y],
        ];
      else if (vertical && bottom < v) {
        const mid = Math.round((bottom + b.y) / 2);
        points = [
          [x, bottom],
          [x, mid],
          [u, mid],
          [u, b.y],
        ];
      } else if (!vertical && right < u) {
        // Bend outside the pool so a second sender cannot cut through its title.
        const leftEdge = incoming ? b.parent.x : b.x;
        const rightEdge = outgoing ? a.parent.x + a.parent.width : right;
        const mid = a.bend ?? Math.round((rightEdge + leftEdge) / 2);
        points = [
          [right, y],
          [mid, y],
          [mid, v],
          [b.x, v],
        ];
      } else if (vertical) {
        const lane = Math.max(right, b.x + b.width) + 16;
        points = [
          [right, y],
          [lane, y],
          [lane, v],
          [b.x + b.width, v],
        ];
      } else {
        const lane = Math.max(bottom, b.y + b.height) + 16;
        points = [
          [x, bottom],
          [x, lane],
          [u, lane],
          [u, b.y + b.height],
        ];
      }
      // A rectangular participant can connect off-center below its label.
      // Retain the event's centerline and the usual obstacle checks.
      if (right < b.x && (a.dock === b || a.direct) && v >= a.y + 36 && v < bottom) points = [[right, v], [b.x, v]];
      if (right < b.x && b.dock === a && y >= b.y + 36 && y < b.y + b.height) points = [[right, y], [b.x, y]];
      // Each outgoing adapter needs its own visible path. Use the free
      // strip beyond the parallel tasks and stagger bends before receivers.
      if (b.outlets && edge.message && right < b.x && (!straight || !clear(points))) {
        const down = options.mode === "vertical";
        const pitch = Math.min(16, Math.floor((b.x - b.prev[0].x - b.prev[0].width - 16) / b.outlets));
        const spacing = Math.min(16, Math.floor((dy - 10) / b.outlets));
        if (pitch >= 4 && (!down || spacing >= 4)) {
          const rail = down ? a.exit + b.row * spacing : bottom + Math.min(24, Math.floor(dy / 2)) + Math.min(6, Math.floor(dy / (2 * b.outlets))) * b.row;
          const bend = b.x - 8 - pitch * (v > rail ? b.row : b.outlets - 1 - b.row);
          const port = right - Math.min(14, a.width / 4);
          const elbow = right + Math.max(10, 40 - a.width / 2);
          const route = /Event/.test(a.type)
            ? [[right, y], [elbow, y], [elbow, rail], [bend, rail], [bend, v], [b.x, v]]
            : [[port, bottom], [port, rail], [bend, rail], [bend, v], [b.x, v]];
          const direct = [[right, y], [bend, y], [bend, v], [b.x, v]];
          if ((down || /Event/.test(a.type)) && clear(direct)) {
            points = direct;
            checked = true;
          } else if (rail > bottom && clear(route)) {
            points = route;
            checked = true;
          }
        }
      }
      // SAP puts event and gateway labels below the symbol. Leave from
      // the side in a vertical flow, then enter the next step from above.
      if (vertical && bottom < b.y && /Event|Gateway/.test(a.type)) {
        const side = u < x ? -1 : 1;
        const lane = x + side * Math.max(a.width / 2 + 10, Math.min(60, a.width / 2 + dx / 2));
        // Keep the last bend and SAP's route caption clear of the target border.
        const via = b.y - Math.min(36, Math.floor((b.y - bottom) / 2));
        const aroundLabel = [
          [side === 1 ? right : a.x, y],
          [lane, y],
          [lane, via],
          [u, via],
          [u, b.y],
        ];
        if (clear(aroundLabel)) {
          points = aroundLabel;
          checked = true;
        }
      }
      // When independent starts converge, give each sequence its own port.
      // The topmost start takes the farthest port to avoid crossing its peers.
      if (a.parent.aligned && a.rank === 0 && a.out.length === 1 && b.prev.length === a.parent.prev.length &&
          b.rank === 1 && /Activity|Task/.test(b.type) && right < b.x + b.width) {
        const count = b.prev.length, extent = vertical ? b.width : b.height;
        const pitch = Math.min(16, Math.floor((extent - 16) / (count - 1)));
        if (pitch >= 4) {
          const offset = Math.round((a.row - (count - 1) / 2) * pitch);
          const port = vertical ? u - offset : v + offset;
          // A top-aligned task can sit above every start. Mirroring bends
          // around the middle row then sends two paths down the same rail.
          // Turn the longest approach nearest the task on either side.
          const step = Math.min(12, Math.floor((b.x - right - 16) / (count - 1)));
          const turn = (y < port ? count - 1 - a.row : a.row) - (count - 1) / 2;
          const lane = Math.round((right + b.x) / 2 + turn * step);
          const route = vertical ? [[right, y], [port, y], [port, b.y]] : [[right, y], [lane, y], [lane, port], [b.x, port]];
          if ((vertical ? port >= right + 12 && y < b.y : lane > right + 6 && lane < b.x) && clear(route)) {
            points = route;
            checked = true;
          }
        }
      }
      // Separate coincident rectangular ports without moving a gateway or event attachment off its outline.
      const group = siblings.size && siblings.get(edge);
      if (group && a !== b && /Activity|Task/.test(a.type) && /Activity|Task/.test(b.type) && (vertical ? bottom < b.y : right < b.x)) {
        const extent = vertical ? Math.min(a.width, b.width) : Math.min(a.height, b.height);
        const gap = Math.min(14, Math.floor((extent - 16) / (group.count - 1)));
        if (gap >= 4) {
          const offset = Math.round((group.index++ - (group.count - 1) / 2) * gap);
          const start = vertical ? bottom : right;
          const end = vertical ? b.y : b.x;
          const lane = Math.max(start, Math.min(end, Math.round((start + end) / 2) - offset));
          const candidate = vertical
            ? [[x + offset, bottom], [x + offset, lane], [u + offset, lane], [u + offset, b.y]]
            : [[right, y + offset], [lane, y + offset], [lane, v + offset], [b.x, v + offset]];
          if (clear(candidate)) {
            points = candidate;
            checked = true;
          }
        }
      }
      const fan = ports.get(edge);
      if (fan && right + 6 < fan.lane && fan.lane + 6 < b.x) {
        const start = incoming ? fan.port : y, end = incoming ? v : fan.port;
        const route = [[right, start], [fan.lane, start], [fan.lane, end], [b.x, end]];
        const candidate = clear(route) ? route : participantRoute(incoming ? b : a, incoming ? a : b, incoming, fan);
        if (candidate) {
          checked = true;
          points = candidate;
        }
      }
      if (!checked && !clear(points)) {
        // A later start event can sit behind another in a vertical flow.
        // Approach it along the strip reserved below the pool title.
        let alternative;
        if (incoming && b.parent.inlets > 1 && right < b.parent.x) {
          const rail = b.parent.y + 44 + (a.inletX === undefined ? 0 : 32 * a.row);
          // A four-point route keeps SAP's caption on the long middle
          // segment. Odd point counts put it directly on the elbow.
          const lane = right + Math.round((b.parent.x - right) / 3);
          const route = a.y > rail && (b.parent.inlets === 2 || a.inletX !== undefined)
            ? [[x, a.y], [x, rail], [u, rail], [u, b.y]]
            : [[right, y], [lane, y], [lane, rail], [u, rail], [u, b.y]];
          if (rail < b.y && clear(route)) alternative = route;
        }
        if (outgoing && a.parent.rank + 1 === b.rank && b.prev.length === 1 && !b.outlets) {
          alternative ??= participantRoute(a, b, false);
        }
        alternative ??= detour(a, b, vertical);
        if (outgoing) alternative ??= participantRoute(a, b, false);
        if (incoming) alternative ??= participantRoute(b, a, true);
        if (alternative) points = alternative;
        else if (avoidTitles) {
          avoidTitles = false;
          if (!clear(points)) {
            alternative = detour(a, b, vertical) || (outgoing && participantRoute(a, b, false)) || (incoming && participantRoute(b, a, true));
            if (alternative) points = alternative;
            else crossings++;
          }
        } else crossings++;
      }
      if (points.length > 2) simplify(points);
      if (points.length >= 4) spread(points, edge);
      check(validPoints(points), txt("A connector cannot be routed safely. Keep the current diagram.", "无法安全布线，请保留当前画布。"));
      // Galilei clips aligned MessageFlow endpoints when drawing. The stored
      // route uses centers. Keep all collision tests on the visible segment.
      if (edge.message && straight && points.length === 2 && (incoming || outgoing)) points = [[x, y], [u, v]];
      paths.set(edge.id, points);
    }
    return { options, boxes, paths, cycles, crossings };
  }
  const currentPlan = (g) => ({ boxes: new Map(g.nodes.map((n) => [n.id, box(n)])), paths: new Map(g.edges.map((l) => [l.id, l.points])) });
  const equalRoute = (a, b) => a.length === b?.length && a.every(([x, y], i) => x === b[i][0] && y === b[i][1]);
  function identical(a, b) {
    if (a.boxes.size !== b.boxes.size || a.paths.size !== b.paths.size) return false;
    for (const [id, p] of a.boxes) {
      const q = b.boxes.get(id);
      if (!q || p.x !== q.x || p.y !== q.y || p.width !== q.width || p.height !== q.height) return false;
    }
    for (const [id, path] of a.paths) if (!equalRoute(path, b.paths.get(id))) return false;
    return true;
  }
  function editor() {
    check(/\/integrationflows\/[^/?#]+/.test(location.href), txt("Open an iFlow design in SAP first.", "请先在 SAP 中打开 iFlow 设计。"));
    const list = window.sap?.galilei?.ui?.editor?.DiagramEditor?.diagramEditors;
    check(list?.length === 1 && list[0].resource?.isAlive === true && list[0].diagram?.symbols?.toArray, txt("Open one iFlow and wait for its canvas to finish loading.", "请打开单个 iFlow，等待画布加载完成。"));
    return list[0];
  }
  function capture(e) {
    check(editor() === e && !e.resource.isTransactionOpened, txt("The editor is busy or has changed. Reopen Layout Studio.", "编辑器忙或已切换，请重新打开布局工具。"));
    const refs = new Map(),
      nodes = [],
      edges = [];
    const visit = (s, parent, depth) => {
      const id = s.objectId;
      check(typeof id === "string" && id && depth < 40 && refs.size < 6000 && !refs.has(id) && s.isAlive !== false);
      refs.set(id, s);
      if (s.sourceSymbol || s.targetSymbol || s.points) {
        const points = s.points?.toArray?.();
        check(s.sourceSymbol && s.targetSymbol && validPoints(points) && typeof s.points.clone === "function" && typeof s.points.set === "function", txt("A connector has no readable endpoints or route.", "无法读取连线端点或路径。"));
        check(!s.isHidden && !s.isBoundarySymbol, txt("Expand all processes. Hidden and boundary-attached symbols cannot be repositioned safely.", "请展开所有流程。隐藏对象和附着于边界的节点无法安全移动。"));
        edges.push({ id, parent, message: s.object?.__fullClassName__ === "MessageFlow", from: s.sourceSymbol.objectId, to: s.targetSymbol.objectId, points: points.map(([x, y]) => [x, y]) });
        return;
      }
      const children = s.symbols?.toArray();
      check(
        !s.isBoundarySymbol && !s.isHidden && (!children?.length || s.isExpanded !== false),
        txt("Expand all processes. Hidden and boundary-attached symbols cannot be repositioned safely.", "请展开所有流程。隐藏对象和附着于边界的节点无法安全移动。")
      );
      check(Array.isArray(children) && typeof s.moveTo === "function" && (!children.length || typeof s.resize === "function") && Object.values(box(s)).every(number) && s.width > 0 && s.height > 0);
      nodes.push({ id, parent, index: nodes.length, group: !!children.length, type: s.object?.__fullClassName__ || s.__fullClassName__, name: String(s.object?.name || s.__fullClassName__), ...box(s) });
      for (const child of children) visit(child, id, depth + 1);
    };
    for (const s of e.diagram.symbols.toArray()) visit(s, null, 0);
    for (const l of edges) {
      const line = refs.get(l.id);
      check(refs.get(l.from) === line.sourceSymbol && refs.get(l.to) === line.targetSymbol, txt("A connector points outside this diagram.", "连线指向画布外的对象，已停止布局。"));
    }
    check(nodes.length, txt("The current diagram is empty.", "当前画布为空。"));
    const doc = JSON.parse(new sap.galilei.model.JSONWriter().save(e.resource, {})).contents;
    for (const n of nodes) {
      const rec = doc[n.id];
      check(rec && rec.classDefinition);
      delete rec.x;
      delete rec.y;
      if (n.group) {
        delete rec.width;
        delete rec.height;
      }
    }
    for (const l of edges) {
      check(doc[l.id]?.points);
      delete doc[l.id].points;
    }
    const graph = { nodes, edges };
    return { graph, geometry: currentPlan(graph), business: JSON.stringify(doc), refs, url: location.href, resource: e.resource, diagram: e.diagram };
  }
  // SAP Save can reorder MessageFlow validation strings on an unchanged
  // diagram. Compare the exact multiset only on a mismatch, on detached data.
  function normalizedDiagnostics(business) {
    const doc = JSON.parse(business);
    for (const record of Object.values(doc)) {
      if (record?.classDefinition !== "sap.bpm.modelling.MessageFlow") continue;
      const messages = record.state?.validationMessages;
      if (Array.isArray(messages) && messages.every((value) => typeof value === "string")) messages.sort();
    }
    return JSON.stringify(doc);
  }
  function consistent(a, b) {
    if (a.url !== b.url || a.diagram !== b.diagram || a.resource !== b.resource || a.refs.size !== b.refs.size) return false;
    if (a.business !== b.business && normalizedDiagnostics(a.business) !== normalizedDiagnostics(b.business)) return false;
    for (const [id, symbol] of a.refs) if (b.refs.get(id) !== symbol) return false;
    // A serializer may omit containment or endpoint fields. Compare live structure independently.
    if (a.graph.nodes.length !== b.graph.nodes.length || a.graph.edges.length !== b.graph.edges.length) return false;
    for (const [i, node] of a.graph.nodes.entries()) {
      const other = b.graph.nodes[i];
      if (node.id !== other.id || node.parent !== other.parent || node.type !== other.type) return false;
    }
    for (const [i, edge] of a.graph.edges.entries()) {
      const other = b.graph.edges[i];
      if (edge.id !== other.id || edge.from !== other.from || edge.to !== other.to || edge.parent !== other.parent || edge.message !== other.message) return false;
    }
    return true;
  }
  // The editor can be mounted before its SAP toolbar is ready. Never trigger Save.
  const saveLabel = /^(save|保存|儲存|speichern|enregistrer|guardar|salvar|salva|opslaan|保存する|저장|сохранить|zapisz|kaydet|spara|uložit|lưu|บันทึก|حفظ)(?:\s*\([^)]*\))?$/iu;
  function findSave() {
    const candidates = [...document.querySelectorAll("button[data-sap-ui]")].filter((button) => {
      const label = (button.title || button.getAttribute("aria-label") || button.textContent).trim();
      if (!saveLabel.test(label)) return false;
      if (!button.closest('[id$="-actionsToolbar"],[id$="-_actionsToolbar"],.sapUxAPObjectPageHeader,.sapUxAPObjectPageHeaderTitle,.sapFDynamicPageTitle,.sapUxAPObjectPageDynamicHeaderTitle,[role="banner"],header')) return false;
      if (button.closest('[role="dialog"],[role="alertdialog"],.sapMDialog,.sapMPopover')) return false;
      return button.getClientRects().length;
    });
    return candidates.length === 1 ? candidates[0] : null;
  }
  function hasSave() {
    const save = findSave();
    return !!save && !save.disabled && save.getAttribute("aria-disabled") !== "true";
  }
  const recoveryMessage = txt("Recovery could not be verified. Do not save. Reload the saved design and check your edits.", "无法核实恢复结果，请勿保存。重新加载已保存的设计并核对修改。");
  const blocked = (window[Symbol.for("cpiHelper.iflowLayoutStudio.blocked.v1")] ??= new WeakSet());
  const writable = (e) => e.isReadOnly === false && typeof e.resource.applyUndoableAction === "function" && typeof e.drawAllSymbols === "function" && !e.resource.isTransactionOpened;
  function write(e, base, target) {
    e.resource.applyUndoableAction(() => {
      for (const [id, p] of target.boxes) {
        const s = base.refs.get(id);
        if (s.width !== p.width || s.height !== p.height) s.resize(p.width, p.height, { keepCenter: false, keepAspectRatio: false, updateBoundarySymbols: false, moveLinkSymbols: false });
        if (s.x !== p.x || s.y !== p.y) s.moveTo(p.x, p.y, { moveSubSymbols: false, moveLinkSymbols: false });
      }
      for (const [id, p] of target.paths) {
        const s = base.refs.get(id);
        if (equalRoute(s.points.toArray(), p)) continue;
        const route = s.points.clone();
        route.set(p.map((point) => point.slice()));
        s.points = route;
      }
    }, "CPI Helper · iFlow Layout Studio");
    e.drawAllSymbols();
    const result = capture(e);
    check(consistent(base, result) && identical(result.geometry, target));
    return result;
  }
  // Selected message flows can have a context pad without a selection frame.
  const selectedIn = (e) => e?.selectedSymbols?.length > 0 || !!document.getElementById?.("sapGalileiSelectionFrameId");
  const pending = (window[Symbol.for("cpiHelper.iflowLayoutStudio.pending.v1")] ??= new WeakSet());
  const selectionHint = txt("Click empty canvas space to clear the selection, then retry.", "请先点击画布空白处取消选择，再重试。");
  // Galilei can detach the frame on a later repaint. Wait only before a transaction,
  // never retry a write. Another user action cancels the pending intent.
  function prepare(e, expected) {
    check(!blocked.has(e.resource), recoveryMessage);
    check(!pending.has(e), txt("Wait for SAP to clear the selection.", "请等待 SAP 取消选择。"));
    if (!selectedIn(e)) return;
    check(hasSave() && writable(e) && e === editor() && e.resource === expected.resource && e.diagram === expected.diagram && location.href === expected.url, selectionHint);
    check(typeof e.unselectAllSymbols === "function", selectionHint);
    e.unselectAllSymbols();
    if (!selectedIn(e)) return;
    pending.add(e);
    return new Promise((resolve) => {
      const events = ["pointerdown", "keydown", "pagehide", "blur"];
      const end = performance.now() + 300;
      const finish = (ok) => {
        clearTimeout(timer);
        observer.disconnect();
        for (const name of events) window.removeEventListener(name, cancel, true);
        pending.delete(e);
        resolve(ok);
      };
      const cancel = (event) => {
        if (event?.type !== "blur" || event.target === window) finish(false);
      };
      const observer = new MutationObserver(() => {
        if (!selectedIn(e)) finish(performance.now() <= end);
      });
      const timer = setTimeout(cancel, 300);
      observer.observe(document.body, { childList: true, subtree: true });
      for (const name of events) window.addEventListener(name, cancel, true);
    });
  }
  function commit(e, expected, target) {
    check(!blocked.has(e.resource), recoveryMessage);
    check(!selectedIn(e) && !pending.has(e), selectionHint);
    const before = capture(e);
    check(hasSave(), txt("SAP Save is unavailable. Refresh the preview.", "SAP 保存不可用，请刷新预览。"));
    check(writable(e) && consistent(expected, before) && identical(expected.geometry, before.geometry), txt("The diagram or editing state changed. Refresh the preview.", "画布或编辑状态已改变，请刷新预览。"));
    try {
      return write(e, before, target);
    } catch {
      try {
        check(editor() === e && e.resource === before.resource && e.diagram === before.diagram && writable(e) && location.href === before.url);
        write(e, before, before.geometry);
      } catch {
        blocked.add(before.resource);
        throw new LayoutError(recoveryMessage);
      }
      throw new LayoutError(txt("SAP rejected the layout. The original diagram was restored and checked.", "SAP 拒绝了布局。已恢复并核对原画布。"));
    }
  }
  // Keep just the last reversible layout for this editor, including across modal closes.
  const historyKey = Symbol.for("cpiHelper.iflowLayoutStudio.undo.v1");
  const history = (window[historyKey] ??= new WeakMap());
  const quickButton = document.getElementById("cpih-layout-quick");
  const undoButton = document.getElementById("cpih-layout-undo");
  function showUndo(show) {
    // The dialog can outlive its original toolbar. Resolve the current button.
    const button = document.getElementById("cpih-layout-undo");
    if (button) button.style.display = show ? "" : "none";
  }
  function matchesUndo(previous, live) {
    return previous && consistent(previous.after, live) && identical(previous.after.geometry, live.geometry);
  }
  function applyLayout(editor, before, layout) {
    const after = commit(editor, before, layout);
    history.set(editor, { after, before: before.geometry });
    showUndo(true);
    return after;
  }
  function restoreLayout(editor) {
    const previous = history.get(editor);
    check(previous, txt("No matching layout to undo.", "没有可撤销的匹配布局。"));
    const result = commit(editor, previous.after, previous.before);
    history.delete(editor);
    showUndo(false);
    return result;
  }
  // Only a real click on the active toolbar can enter the synchronous transaction.
  // The result event carries no instructions and cannot initiate writes.
  if (document.currentScript?.dataset.quick) {
    const toolbar = undoButton?.closest("#cpiHelper_floatingToolbar");
    const url = location.href;
    const artifact = url.match(/\/integrationflows\/([\w.-]+)/)?.[1];
    if (!toolbar || !quickButton || !artifact || toolbar.dataset.artifactId !== artifact || quickButton.dataset.ready) return;
    function notify(result) {
      quickButton.dataset.result = result;
      quickButton.dispatchEvent(new Event("cpih-layout-result"));
    }
    function mounted(button) {
      const atSave = !toolbar.contains(button) && (button === quickButton || button.nextElementSibling === quickButton) && quickButton.nextElementSibling && quickButton.nextElementSibling === findSave();
      return toolbar.isConnected && location.href === url && toolbar.dataset.artifactId === artifact && (toolbar.contains(button) || atSave) && toolbar.querySelector("#cpiHelperToolbarPlugin--iflowLayoutStudio");
    }
    async function execute(event) {
      const button = event.currentTarget;
      if (!event.isTrusted || !button.isConnected || !button.getClientRects().length || button.disabled) return;
      if (!mounted(button)) return notify("stale");
      let active;
      try {
        active = editor();
        if (blocked.has(active.resource)) return notify("blocked");
        if (active.resource.isTransactionOpened || pending.has(active)) return notify("busy");
        if (!writable(active) || !hasSave()) return notify("edit");
        const undoing = button === undoButton;
        const before = undoing ? history.get(active)?.after : capture(active);
        if (!before) return notify("stale");
        const layout = undoing ? null : plan(before.graph, quickButton.dataset);
        if (layout?.crossings) return notify("routes");
        if (layout && identical(before.geometry, layout)) return notify("unchanged");
        const wait = prepare(active, before);
        if (wait) {
          if (!(await wait)) return notify("selection");
          if (!mounted(button) || !button.isConnected || button.disabled || !button.getClientRects().length ||
              (undoing ? history.get(active)?.after !== before : !same(settings(quickButton.dataset), layout.options))) return notify("stale");
        }
        if (undoing) {
          restoreLayout(active);
          quickButton.focus({ preventScroll: true });
          return notify("restored");
        }
        applyLayout(active, before, layout);
        notify("applied");
      } catch {
        notify(blocked.has(active?.resource) ? "blocked" : selectedIn(active) ? "selection" : button === undoButton ? "stale" : "failed");
      }
    }
    for (const button of [quickButton, undoButton]) button.addEventListener("click", execute);
    // A peer plugin toggle recreates the toolbar. This read-only event fires
    // once per available Save anchor. Never serialize a diagram without history.
    quickButton.addEventListener("cpih-layout-check-undo", () => {
      if (!toolbar.isConnected || location.href !== url || !quickButton.isConnected) return;
      let available = false;
      try {
        const active = editor();
        const previous = history.get(active);
        if (previous && previous.after.url === url && previous.after.resource === active.resource &&
            previous.after.diagram === active.diagram && !blocked.has(active.resource) && writable(active) && hasSave()) {
          available = matchesUndo(previous, capture(active));
        }
      } catch {
        // An editor swap or incomplete SAP render cannot authorize restoration.
      }
      showUndo(available);
    });
    quickButton.dataset.ready = "true";
    quickButton.disabled = false;
    return;
  }
  const host = document.getElementById(document.currentScript?.dataset.studio);
  if (!host || !host.classList.contains("cpiHelper_layoutStudio")) return;
  const openedAt = location.href;
  const find = (name) => host.querySelector('[data-ls="' + name + '"]');
  const say = (msg, tone = "") => {
    find("status").textContent = msg;
    find("status").dataset.tone = tone;
  };
  const apply = find("apply"),
    undo = find("undo"),
    preview = find("preview"),
    original = find("original"),
    zoom = find("zoom");
  const inputs = Array.from(host.querySelectorAll("[data-setting]"));
  const prefs = () => settings(Object.fromEntries(inputs.map((x) => [x.dataset.setting, x.value])));
  const valid = () => inputs.every((x) => x.checkValidity());
  let e, base, target;
  const svg = (tag, attrs = {}, text) => {
    const el = document.createElementNS("http://www.w3.org/2000/svg", tag);
    for (const [key, value] of Object.entries(attrs)) el.setAttribute(key, value);
    if (text) el.textContent = text;
    return el;
  };
  const search = find("search"),
    detail = find("detail");
  const hint = txt("Select a shape to see its path and connections. Double-click to zoom.", "单击节点查看所属流程和相关连线，双击放大定位。");
  let alternate,
    diagram,
    selected = null,
    hits = [],
    hit = 0;
  function scaleCanvas(focus) {
    if (!diagram) return;
    const { canvas, w, h, left, top, boxes } = diagram;
    const scale = Number(zoom.value);
    canvas.style.width = scale ? w * scale + "px" : "";
    // SVG follows its viewBox at 100% width, including on resize.
    canvas.style.height = scale ? h * scale + "px" : zoom.value === "width" ? "auto" : "";
    const b = boxes.get(focus);
    if (b && scale) {
      preview.scrollLeft = (b.x + b.width / 2 - left) * scale - preview.clientWidth / 2;
      preview.scrollTop = (b.y + b.height / 2 - top) * scale - preview.clientHeight / 2;
    }
  }
  function selectShape(id, focus) {
    if (!diagram) return;
    const { entries } = diagram;
    const mark = (key, active) => {
      const item = entries.get(key);
      if (!item) return;
      item.group.classList.toggle("ls-selected", active);
      for (const line of item.links) {
        line.classList.toggle("ls-related", active);
        // Draw the selected path above other links, still below the shapes.
        if (active && line.nextSibling) line.parentNode.append(line);
      }
    };
    const next = entries.has(id) ? id : null;
    if (selected !== next) {
      mark(selected, false);
      selected = next;
      mark(selected, true);
    }
    const item = entries.get(selected);
    detail.textContent = item?.detail || hint;
    detail.title = item?.detail || "";
    if (item && focus) {
      if (!Number(zoom.value)) zoom.value = "1";
      scaleCanvas(selected);
    }
  }
  let lastQuery, lastEntries;
  function navigate(step = 0, keep = null, focus = true) {
    const query = search.value.trim().toLowerCase();
    if (query !== lastQuery || diagram?.entries !== lastEntries) {
      lastQuery = query;
      lastEntries = diagram?.entries;
      hits = [];
      hit = 0;
      if (query && diagram) for (const [id, item] of diagram.entries) if (item.key.includes(query)) hits.push(id);
    }
    if (keep !== null) hit = Math.max(0, hits.indexOf(keep));
    if (hits.length) hit = (hit + step + hits.length) % hits.length;
    find("matches").textContent = query ? (hits.length ? hit + 1 + " / " + hits.length : txt("No match", "无结果")) : "";
    find("prev").disabled = find("next").disabled = hits.length < 2;
    selectShape(hits[hit], focus);
  }
  // Some IMEs end with a final input, others only send compositionend.
  function onSearch(field, update, pause) {
    let pending;
    field.addEventListener("compositionstart", () => {
      clearTimeout(pending);
      pause?.();
    });
    field.addEventListener("input", (event) => {
      clearTimeout(pending);
      if (!event.isComposing) update();
    });
    field.addEventListener("compositionend", () => {
      clearTimeout(pending);
      pending = setTimeout(() => {
        if (field.isConnected) update();
      }, 0);
    });
  }
  onSearch(search, () => {
    navigate();
    if (!search.value.trim()) {
      zoom.value = "fit";
      scaleCanvas();
    }
  });
  search.addEventListener("keydown", (ev) => {
    if (ev.isComposing || ev.keyCode === 229) {
      ev.stopPropagation();
      return;
    }
    if (ev.key === "Enter" || (hits.length && !ev.altKey && !ev.ctrlKey && !ev.metaKey && (ev.key === "ArrowDown" || ev.key === "ArrowUp"))) {
      ev.preventDefault();
      ev.stopPropagation();
      navigate(ev.key === "ArrowUp" || (ev.key === "Enter" && ev.shiftKey) ? -1 : 1);
    }
  });
  click("prev", () => navigate(-1));
  click("next", () => navigate(1));
  function draw() {
    // Reuse only the two views of this exact snapshot and layout.
    const reuse = diagram?.base === base && diagram.target === target;
    const next = reuse && alternate ? alternate : buildDiagram();
    const keep = selected;
    if (diagram) selectShape(null, false);
    alternate = reuse ? diagram : null;
    diagram = next;
    preview.replaceChildren(diagram.canvas);
    scaleCanvas(keep);
    if (search.value.trim()) navigate(0, keep, false);
    else selectShape(keep, false);
  }
  // Measure in diagram units, never force SVG layout for individual labels.
  // One cache per open panel keeps repeated names cheap across layout changes.
  function textMeter() {
    try {
      const pen = document.createElement("canvas").getContext("2d");
      if (pen) {
        let currentFont;
        return (font, text) => {
          if (currentFont !== font) {
            pen.font = font;
            currentFont = font;
          }
          return pen.measureText(text).width;
        };
      }
    } catch {
      // Canvas can be unavailable in a restricted browser. Use rendered SVG metrics.
    }
    const meter = svg("svg", { width: 0, height: 0, "aria-hidden": "true" });
    meter.style.cssText = "position:absolute;visibility:hidden;pointer-events:none";
    const sample = svg("text");
    meter.append(sample);
    host.append(meter);
    return (font, text) => {
      sample.style.font = font;
      sample.textContent = text;
      return sample.getComputedTextLength();
    };
  }
  const measure = textMeter();
  const segmenter = typeof Intl.Segmenter === "function" && new Intl.Segmenter();
  const labelCache = new Map();
  function labelLines(node, width, rows) {
    const key = [width, rows, Number(node.group), node.name].join("/");
    if (labelCache.has(key)) return labelCache.get(key);
    const font = (node.group ? "600 " : "") + '12px "72", "Segoe UI", sans-serif';
    const fits = (s) => measure(font, s) <= width;
    const lines = [];
    let text = node.name.trim().replace(/\s+/g, " ");
    while (text && lines.length < rows) {
      if (text.length <= 128 && fits(text)) {
        lines.push(text);
        break;
      }
      // Only segment enough graphemes to fill this row. Keep the intact name for search.
      const parts = [];
      let end = 0, probeLength = 16;
      for (const part of segmenter ? segmenter.segment(text) : text) {
        const glyph = segmenter ? part.segment : part;
        parts.push(glyph);
        end += glyph.length;
        if (parts.length === probeLength) {
          if (!fits(text.slice(0, end))) break;
          probeLength *= 2;
        }
      }
      if (text.length > 128 && end === text.length && fits(text)) {
        lines.push(text);
        break;
      }
      const suffix = lines.length + 1 === rows ? "…" : "";
      let low = 0, high = parts.length;
      while (low < high) {
        const mid = Math.ceil((low + high) / 2);
        if (fits(parts.slice(0, mid).join("") + suffix)) low = mid;
        else high = mid - 1;
      }
      if (!low) {
        if (fits("…")) lines.push("…");
        break;
      }
      const space = parts.lastIndexOf(" ", low);
      if (!suffix && space >= low / 2) low = space;
      const visible = parts.slice(0, low).join("");
      lines.push(visible.trimEnd() + suffix);
      if (!suffix) text = text.slice(visible.length).trimStart();
    }
    if (labelCache.size >= 5000) labelCache.clear();
    labelCache.set(key, lines);
    return lines;
  }
  function buildDiagram() {
    const g = base.graph,
      layout = original.checked ? base.geometry : target;
    let x0 = Infinity,
      y0 = Infinity,
      x1 = 0,
      y1 = 0;
    const include = (x, y) => {
      x0 = Math.min(x0, x);
      y0 = Math.min(y0, y);
      x1 = Math.max(x1, x);
      y1 = Math.max(y1, y);
    };
    for (const b of layout.boxes.values()) {
      include(b.x, b.y);
      include(b.x + b.width, b.y + b.height);
    }
    const arrow = host.id + "-arrow",
      canvas = svg("svg", { role: "img", "aria-label": original.checked ? txt("Current diagram", "当前画布") : txt("Planned layout", "布局预览") });
    const marker = svg("marker", { id: arrow, viewBox: "0 0 10 10", refX: 9, refY: 5, markerWidth: 6, markerHeight: 6, orient: "auto" });
    marker.append(svg("path", { d: "M0 0 L10 5 L0 10 Z", class: "ls-arrow" }));
    canvas.append(marker);
    const lines = svg("g"),
      shapes = svg("g");
    const byId = new Map(g.nodes.map((n) => [n.id, n]));
    const entries = new Map();
    for (const node of g.nodes) {
      const { x, y, width: w, height: h } = layout.boxes.get(node.id);
      const group = svg("g", { class: node.group ? "ls-pool" : "ls-shape" });
      const event = /Event/.test(node.type),
        router = /Gateway/.test(node.type);
      const names = [node.name];
      let parent = node.parent;
      while (parent !== null) {
        const ancestor = byId.get(parent);
        names.unshift(ancestor.name);
        parent = ancestor.parent;
      }
      const before = base.geometry.boxes.get(node.id),
        after = target.boxes.get(node.id);
      const detail = names.join(" / ") + " · " + node.type + " · (" + before.x + ", " + before.y + ") → (" + after.x + ", " + after.y + ")";
      group.append(svg("title", {}, detail));
      entries.set(node.id, { group, detail, key: node.name.toLowerCase(), links: [] });
      group.dataset.node = String(node.index);
      if (router)
        group.append(
          svg("polygon", {
            points: [
              [x + w / 2, y],
              [x + w, y + h / 2],
              [x + w / 2, y + h],
              [x, y + h / 2],
            ].join(" "),
          })
        );
      else if (event) group.append(svg("ellipse", { cx: x + w / 2, cy: y + h / 2, rx: w / 2, ry: h / 2 }));
      else group.append(svg("rect", { x, y, width: w, height: h, rx: node.group ? 4 : 8 }));
      const outside = event || router;
      // External captions share the 70 × 16 clearance used by the router.
      const budget = node.group ? w - 24 : outside ? 64 : w - 10;
      const labels = labelLines(node, budget, !node.group && !outside && h >= 38 ? 2 : 1);
      const baseline = node.group ? y + 18 : outside ? y + h + 12 : y + h / 2 + 4 - (labels.length - 1) * 7;
      if (outside) {
        include(x + w / 2 - 35, baseline + 4);
        include(x + w / 2 + 35, baseline + 4);
      }
      labels.forEach((label, i) => group.append(svg("text", { x: node.group ? x + 12 : x + w / 2, y: baseline + i * 14, "text-anchor": node.group ? "start" : "middle" }, label)));
      (node.group ? canvas : shapes).append(group);
    }
    for (const edge of g.edges) {
      let p = layout.paths.get(edge.id);
      if (edge.message && p.length === 2 && p[0][1] === p[1][1]) {
        const a = layout.boxes.get(edge.from), b = layout.boxes.get(edge.to);
        if (a.x + a.width < b.x) p = [[a.x + a.width, p[0][1]], [b.x, p[1][1]]];
      }
      for (const [x, y] of p) include(x, y);
      const line = svg("polyline", { points: p.join(" "), class: "ls-flow", "marker-end": "url(#" + arrow + ")" });
      entries.get(edge.from).links.push(line);
      entries.get(edge.to).links.push(line);
      lines.append(line);
    }
    const shapeAt = (event) => g.nodes[event.target.closest("[data-node]")?.dataset.node];
    canvas.addEventListener("pointerover", (ev) => {
      const hovered = entries.get(shapeAt(ev)?.id);
      detail.textContent = entries.get(selected)?.detail || hovered?.detail || hint;
    });
    canvas.addEventListener("pointerleave", () => {
      detail.textContent = entries.get(selected)?.detail || hint;
    });
    canvas.addEventListener("click", (ev) => {
      const id = shapeAt(ev)?.id;
      if (search.value && !hits.includes(id)) {
        search.value = "";
        navigate();
      }
      if (search.value) navigate(0, id);
      else selectShape(id, ev.detail === 2);
    });
    const w = x1 - x0 + 64,
      h = y1 - y0 + 64;
    canvas.append(lines, shapes);
    canvas.setAttribute("viewBox", [x0 - 32, y0 - 32, w, h].join(" "));
    return { base, target, canvas, w, h, left: x0 - 32, top: y0 - 32, entries, boxes: layout.boxes };
  }
  function refresh() {
    apply.disabled = true;
    undo.disabled = true;
    check(base, txt("Refresh the preview to read the current diagram.", "请刷新预览以读取当前画布。"));
    check(!blocked.has(base.resource), recoveryMessage);
    const invalid = inputs.find((x) => !x.checkValidity());
    if (invalid) throw new LayoutError(invalid.labels[0].firstChild.textContent + txt(" must be within ", "的有效范围为 ") + invalid.title);
    const options = prefs();
    if (!target || !same(target.options, options)) target = plan(base.graph, options);
    let changed = 0,
      routes = 0;
    for (const [id, b] of target.boxes) {
      const old = base.geometry.boxes.get(id);
      if (b.x !== old.x || b.y !== old.y || b.width !== old.width || b.height !== old.height) changed++;
    }
    for (const [id, p] of target.paths) if (!equalRoute(p, base.geometry.paths.get(id))) routes++;
    const previous = history.get(e);
    find("export").disabled = false;
    const savingAvailable = writable(e) && hasSave();
    undo.disabled = !(savingAvailable && matchesUndo(previous, base));
    apply.disabled = !savingAvailable || original.checked || !(changed || routes);
    find("counts").textContent =
      base.graph.nodes.length +
      txt(" shapes / ", " 个形状 / ") +
      base.graph.edges.length +
      txt(" connections", " 条连线") +
      (target.cycles ? txt(" / cycle routing", " / 含环路") : "") +
      (target.crossings ? " / " + target.crossings + txt(" routes cross shapes", " 条连线穿过形状") : "");
    if (diagram?.boxes !== (original.checked ? base.geometry : target).boxes || diagram?.base !== base || diagram?.target !== target) draw();
    if (target.crossings) {
      apply.disabled = true;
      say(txt("Some routes cross shapes. Change orientation or spacing before applying.", "部分连线穿过形状，请调整方向或间距后再应用。"), "warn");
    } else if (!writable(e)) say(txt("View mode. Close this window, choose Edit in SAP and reopen Layout Studio.", "当前仅供查看。关闭窗口，在 SAP 中点击编辑后重新打开布局工具。"), "warn");
    else if (!savingAvailable) say(txt("SAP Save is unavailable. Check the editor toolbar and refresh this preview.", "SAP 保存不可用，请检查编辑器工具栏并刷新预览。"), "warn");
    else if (original.checked) say(txt("Showing the current canvas. Clear Show current to preview your layout.", "当前显示原画布。取消勾选“查看当前画布”即可预览新布局。"));
    else if (!changed && !routes) say(txt("The diagram already matches this layout.", "画布已符合当前布局。"), "ok");
    else say(changed + txt(" shapes and ", " 个形状和 ") + routes + txt(" routes will change. Review before saving in SAP.", " 条连线将调整。应用后可撤销，确认后再在 SAP 中保存。"));
  }
  function read() {
    apply.disabled = undo.disabled = true;
    base = null;
    target = null;
    alternate = diagram = selected = null;
    detail.textContent = detail.title = "";
    navigate();
    preview.replaceChildren();
    e = editor();
    base = capture(e);
    original.checked = false;
    refresh();
  }
  function run(fn) {
    try {
      check(location.href === openedAt, txt("The iFlow changed. Close and reopen Layout Studio.", "已切换 iFlow，请关闭并重新打开布局工具。"));
      fn();
    } catch (error) {
      apply.disabled = undo.disabled = true;
      find("export").disabled = true;
      if (!base) find("counts").textContent = txt("Canvas unavailable", "画布不可用");
      say(error instanceof LayoutError && error.message.length < 180 ? error.message : txt("Cannot verify the SAP model. Refresh the preview before continuing.", "无法核实 SAP 模型，请先刷新预览。"), "error");
    }
  }
  function click(name, fn) {
    find(name).addEventListener("click", (event) => {
      if (!event.isTrusted || !host.isConnected || !host.getClientRects().length) return;
      if (name !== "apply" && name !== "undo") return run(fn);
      const snapshot = base;
      const planned = target;
      run(() => {
        const wait = prepare(e, snapshot);
        if (!wait) return fn();
        wait.then((ok) => {
          if (!host.isConnected || !host.getClientRects().length) return;
          run(() => {
            check(ok && base === snapshot && target === planned && !find(name).disabled, selectionHint);
            fn();
          });
        });
      });
    });
  }
  click("refresh", read);
  click("apply", () => {
    check(target && !target.crossings && valid() && !original.checked && same(prefs(), target.options) && !apply.disabled, txt("Refresh the layout first.", "请先刷新布局。"));
    base = applyLayout(e, base, target);
    refresh();
    say(txt("Layout applied and checked. Use SAP Save to persist it, or Undo layout here.", "已应用并核对布局。可在此撤销，或在 SAP 中保存。"), "ok");
  });
  click("undo", () => {
    check(!undo.disabled, txt("No matching layout to undo.", "没有可撤销的匹配布局。"));
    base = restoreLayout(e);
    target = null;
    original.checked = false;
    refresh();
    say(txt("Original layout verified. SAP may still ask to save. Check other edits before discarding.", "已核对并恢复原布局。SAP 仍可能提示保存，放弃前请检查其他修改。"), "ok");
  });
  click("export", () => {
    check(target && base && valid() && same(prefs(), target.options), txt("Review the current settings before exporting.", "请先检查当前设置，再导出方案。"));
    const live = capture(e);
    check(consistent(base, live) && identical(base.geometry, live.geometry), txt("The diagram changed. Refresh before exporting.", "画布已改变，请刷新后再导出。"));
    const planFile = {
      schema: "cpi-helper.iflow-layout-plan/1",
      readOnly: true,
      source: "SAP editor",
      options: target.options,
      cycles: target.cycles,
      crossings: target.crossings,
      nodes: base.graph.nodes.map(({ id, parent }) => ({ id, parent, from: base.geometry.boxes.get(id), to: target.boxes.get(id) })),
      connections: base.graph.edges.map(({ id, from, to }) => ({ id, from, to, points: target.paths.get(id) })),
    };
    const url = URL.createObjectURL(new Blob([JSON.stringify(planFile, null, 2)], { type: "application/json" }));
    const a = document.createElement("a");
    a.href = url;
    a.download = "iflow-layout.json";
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 3000);
  });
  for (const field of [...inputs, original]) field.addEventListener("change", () => run(refresh));
  for (const field of inputs)
    field.addEventListener("input", () => {
      apply.disabled = find("export").disabled = true;
    });
  zoom.addEventListener("change", () =>
    run(() => {
      check(base && target && !blocked.has(base.resource), base ? recoveryMessage : txt("Refresh the preview.", "请刷新预览。"));
      scaleCanvas(selected);
    })
  );
  host.dataset.loaded = "true";
  run(read);
})();
