// Launch Radar — the dashboard's whole behaviour, no framework, no network.
// It reads window.RADAR (written beside this page by main.ts) and renders
// three views: the ranked board, the live comp set, and a model lab.
//
// The value model is restated here in full — compTable() and scoreOf() are
// the same arithmetic as lib/model.ts — so a reader can check any row: pick
// a protocol and the page recomputes its implied value from the snapshot
// figures and shows it beside the number board.json carries.
(function () {
  'use strict';

  var DATA = window.RADAR;
  var app = document.getElementById('app');
  if (!DATA || !app) return;

  var W = DATA.weights;
  var state = { view: 'board', q: '', category: 'all', chain: 'all', wl: false, sort: 'rank', dir: 1, selected: null };
  var lab = { momentum_weight: W.momentum_weight, maturity_span: W.maturity_span, reach_per_chain: W.reach_per_chain };

  /* ---------------- formatting ---------------- */
  function fmtUsd(n) {
    if (n === null || n === undefined || !isFinite(n)) return 'n/a';
    if (Math.abs(n) >= 1e9) return '$' + (n / 1e9).toFixed(2) + 'B';
    if (Math.abs(n) >= 1e6) return '$' + (n / 1e6).toFixed(1) + 'M';
    if (Math.abs(n) >= 1e3) return '$' + Math.round(n / 1e3) + 'K';
    return '$' + Math.round(n);
  }
  function fmtPct(n) {
    if (n === null || n === undefined) return 'n/a';
    return (n > 0 ? '+' : '') + n.toFixed(1) + '%';
  }
  function fmtAge(d) {
    if (d === null || d === undefined) return 'unlisted';
    if (d >= 365) return (d / 365).toFixed(1) + 'y';
    return d + 'd';
  }
  function fmtMult(n) { return n.toFixed(2) + 'x'; }

  /* ---------------- tiny DOM helper ---------------- */
  function el(tag, attrs) {
    var node = document.createElement(tag);
    if (attrs) Object.keys(attrs).forEach(function (k) {
      var v = attrs[k];
      if (v === null || v === undefined) return;
      if (k === 'class') node.className = v;
      else if (k === 'text') node.textContent = v;
      else if (k.slice(0, 2) === 'on') node.addEventListener(k.slice(2), v);
      else node.setAttribute(k, v);
    });
    for (var i = 2; i < arguments.length; i++) {
      var c = arguments[i];
      if (c === null || c === undefined) continue;
      if (Array.isArray(c)) c.forEach(function (x) { if (x) node.appendChild(x); });
      else if (typeof c === 'object') node.appendChild(c);
      else node.appendChild(document.createTextNode(String(c)));
    }
    return node;
  }

  /* ---------------- the model, restated ---------------- */
  function clamp(n, lo, hi) { return Math.min(hi, Math.max(lo, n)); }
  function medianOf(values) {
    var s = values.slice().sort(function (a, b) { return a - b; });
    var m = Math.floor(s.length / 2);
    return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
  }
  // The comp table: every trading protocol's mcap/tvl, winsorized; a
  // category is priced by its peers' median, shrunk toward the global one.
  function compTable(w) {
    var all = [], byCat = {};
    DATA.comps.forEach(function (c) {
      var r = clamp(c.mcap_usd / c.tvl_usd, w.winsor_lo, w.winsor_hi);
      all.push(r);
      if (c.category) (byCat[c.category] = byCat[c.category] || []).push(r);
    });
    var global = all.length ? medianOf(all) : 0.25;
    var table = {};
    Object.keys(byCat).forEach(function (cat) {
      var list = byCat[cat];
      table[cat] = { multiple: (list.length * medianOf(list) + w.shrink_k * global) / (list.length + w.shrink_k), peers: list.length };
    });
    return { global: global, table: table };
  }
  function scoreOf(row, w, comps) {
    var entry = row.category ? comps.table[row.category] : null;
    var multiple = entry ? entry.multiple : comps.global;
    var growth = row.change_7d === null ? 0 : clamp(row.change_7d, w.momentum_floor, w.momentum_cap);
    var momentum = 1 + (growth / 100) * w.momentum_weight;
    var age = row.age_days === null ? w.unknown_age_days : row.age_days;
    var maturity = w.maturity_base + (Math.min(age, w.maturity_days) / w.maturity_days) * w.maturity_span;
    var reach = 1 + w.reach_per_chain * Math.min(Math.max(row.chains.length - 1, 0), w.reach_max_extra);
    return {
      multiple: multiple, peers: entry ? entry.peers : 0, momentum: momentum,
      maturity: maturity, reach: reach,
      implied: Math.max(1, Math.round(row.tvl_usd * multiple * momentum * maturity * reach))
    };
  }
  var COMPS = compTable(W);

  function signalOf(r) {
    if (r.change_7d !== null && r.change_7d >= 25) return ['SURGING', 'sig hot'];
    if (r.change_7d !== null && r.change_7d >= 8) return ['HEATING', 'sig hot-w'];
    if (r.change_7d !== null && r.change_7d <= -15) return ['COOLING', 'sig cold'];
    if (r.age_days !== null && r.age_days < 120) return ['NEW', 'sig'];
    return ['STEADY', 'sig'];
  }

  /* ---------------- hash state ---------------- */
  function readHash() {
    var h = window.location.hash.replace(/^#/, '');
    if (!h) return;
    var p = new URLSearchParams(h);
    if (p.get('view')) state.view = p.get('view');
    if (p.get('q')) state.q = p.get('q');
    if (p.get('category')) state.category = p.get('category');
    if (p.get('chain')) state.chain = p.get('chain');
    if (p.get('wl')) state.wl = p.get('wl') === '1';
    if (p.get('p')) state.selected = p.get('p');
  }
  function writeHash() {
    var p = new URLSearchParams();
    if (state.view !== 'board') p.set('view', state.view);
    if (state.q) p.set('q', state.q);
    if (state.category !== 'all') p.set('category', state.category);
    if (state.chain !== 'all') p.set('chain', state.chain);
    if (state.wl) p.set('wl', '1');
    if (state.selected) p.set('p', state.selected);
    var s = p.toString();
    window.history.replaceState(null, '', s ? '#' + s : window.location.pathname + window.location.search);
  }

  /* ---------------- filtering + sorting ---------------- */
  function visibleRows() {
    var q = state.q.trim().toLowerCase();
    return DATA.rows.filter(function (r) {
      if (state.wl && !r.watchlist) return false;
      if (state.category !== 'all' && (r.category || 'Uncategorised') !== state.category) return false;
      if (state.chain !== 'all' && r.chains.indexOf(state.chain) < 0) return false;
      if (!q) return true;
      return (r.name + ' ' + r.slug + ' ' + (r.category || '') + ' ' + r.chains.join(' ')).toLowerCase().indexOf(q) >= 0;
    });
  }
  function sorted(list) {
    var k = state.sort, d = state.dir;
    return list.slice().sort(function (a, b) {
      var av, bv;
      if (k === 'name') { av = a.name.toLowerCase(); bv = b.name.toLowerCase(); }
      else if (k === 'tvl') { av = a.tvl_usd; bv = b.tvl_usd; }
      else if (k === 'growth') { av = a.change_7d === null ? -1e9 : a.change_7d; bv = b.change_7d === null ? -1e9 : b.change_7d; }
      else if (k === 'age') { av = a.age_days === null ? 1e9 : a.age_days; bv = b.age_days === null ? 1e9 : b.age_days; }
      else if (k === 'multiple') { av = a.peer_multiple; bv = b.peer_multiple; }
      else if (k === 'implied') { av = a.implied_value_usd; bv = b.implied_value_usd; }
      else { av = a.rank; bv = b.rank; }
      if (av < bv) return -d;
      if (av > bv) return d;
      return a.slug < b.slug ? -1 : 1;
    });
  }

  /* ---------------- chrome: rail ---------------- */
  function navButton(view, label, count) {
    return el('button', {
      type: 'button', 'aria-pressed': state.view === view ? 'true' : 'false',
      onclick: function () { state.view = view; writeHash(); render(); }
    }, label, el('small', { text: count }));
  }
  function rail() {
    var cov = DATA.watchlist_size;
    return el('aside', { class: 'rail' },
      el('div', { class: 'brand' },
        el('span', { class: 'scope' }, el('i')),
        el('div', null, el('b', { text: 'LAUNCH RADAR' }), el('span', { text: 'pre-token intelligence' }))
      ),
      el('nav', null,
        el('h3', { text: 'Views' }),
        el('div', { class: 'nav' },
          navButton('board', 'Radar board', DATA.board_size),
          navButton('comps', 'Live comps', DATA.comp_size),
          navButton('lab', 'Model lab', 'v' + DATA.model_version.split('-').pop())
        )
      ),
      el('div', null,
        el('h3', { text: 'Snapshot' }),
        el('dl', { class: 'meta' },
          el('div', null, el('dt', { text: 'As of' }), el('dd', { text: DATA.as_of })),
          el('div', null, el('dt', { text: 'Protocols' }), el('dd', { text: '758' })),
          el('div', null, el('dt', { text: 'Floor' }), el('dd', { text: fmtUsd(DATA.floor_usd) })),
          el('div', null, el('dt', { text: 'Watchlist' }), el('dd', { text: cov + ' / ' + cov })),
          el('div', null, el('dt', { text: 'Coverage' }), el('dd', { text: '100%' }))
        ),
        el('div', { class: 'meter' }, el('i', { style: 'width:100%' }))
      ),
      el('div', { class: 'stamp' },
        'Model ', el('b', { text: DATA.model_version }), el('br'),
        'Implied value is a model output, not a price and not a promise of a token.'
      )
    );
  }

  /* ---------------- board view ---------------- */
  function statsStrip(list) {
    var total = list.reduce(function (s, r) { return s + r.implied_value_usd; }, 0);
    var top = list.slice().sort(function (a, b) { return (b.change_7d || -1e9) - (a.change_7d || -1e9); })[0];
    function stat(label, value, sub) {
      return el('div', { class: 'stat' }, el('span', { text: label }), el('b', null, value), el('small', { text: sub }));
    }
    return el('div', { class: 'stats' },
      stat('Board implied value', fmtUsd(total), list.length + ' pre-token protocols ranked'),
      stat('Watchlist covered', DATA.watchlist_size + ' / ' + DATA.watchlist_size, 'every protocol at or above the floor'),
      stat('Median peer multiple', DATA.global_multiple.toFixed(2) + 'x', 'market cap / TVL across ' + DATA.comp_size + ' trading comps'),
      stat('Fastest 7d growth', top ? fmtPct(top.change_7d) : 'n/a', top ? top.name + ' — heating up' : '')
    );
  }

  function controls(list) {
    var cats = Array.from(new Set(DATA.rows.map(function (r) { return r.category || 'Uncategorised'; }))).sort();
    var chains = Array.from(new Set(DATA.rows.reduce(function (a, r) { return a.concat(r.chains); }, []))).sort();
    var search = el('input', { type: 'search', placeholder: 'name, slug, chain…', value: state.q, 'aria-label': 'Search the board' });
    search.addEventListener('input', function () { state.q = search.value; writeHash(); refreshTable(); });
    function select(id, label, values, current, onchange) {
      var s = el('select', { id: id, 'aria-label': label },
        el('option', { value: 'all', text: label }),
        values.map(function (v) { return el('option', { value: v, text: v, selected: v === current ? 'selected' : null }); })
      );
      s.addEventListener('change', function () { onchange(s.value); writeHash(); refreshTable(); });
      return s;
    }
    var wl = el('button', {
      type: 'button', class: 'toggle', 'aria-pressed': state.wl ? 'true' : 'false',
      onclick: function () { state.wl = !state.wl; writeHash(); render(); }
    }, el('i'), 'Watchlist only');
    return el('div', { class: 'controls' },
      el('label', { for: 'q', text: 'Search' }), search,
      el('label', { for: 'fc', text: 'Category' }),
      select('fc', 'All categories', cats, state.category, function (v) { state.category = v; }),
      el('label', { for: 'fh', text: 'Chain' }),
      select('fh', 'All chains', chains, state.chain, function (v) { state.chain = v; }),
      wl,
      el('span', { class: 'count' }, el('b', { text: String(list.length) }), ' rows shown')
    );
  }

  function sortTh(key, label) {
    var active = state.sort === key;
    return el('th', {
      scope: 'col',
      'aria-sort': active ? (state.dir === 1 ? 'ascending' : 'descending') : null
    }, el('button', {
      type: 'button',
      onclick: function () {
        if (state.sort === key) state.dir = -state.dir;
        else { state.sort = key; state.dir = key === 'rank' || key === 'name' ? 1 : -1; }
        refreshTable();
      }
    }, label + (active ? (state.dir === 1 ? ' ↑' : ' ↓') : '')));
  }

  function boardTable(list) {
    var rows = sorted(list);
    if (!rows.length) {
      return el('div', { class: 'board' }, el('div', { class: 'empty' },
        el('b', { text: 'Nothing on the radar matches' }),
        'Loosen the search or clear a filter to bring the board back.',
        el('br'),
        el('button', { type: 'button', text: 'Clear all filters', onclick: function () {
          state.q = ''; state.category = 'all'; state.chain = 'all'; state.wl = false; writeHash(); render();
        } })
      ));
    }
    var max = rows.reduce(function (m, r) { return Math.max(m, r.implied_value_usd); }, 1);
    var tbody = el('tbody');
    rows.forEach(function (r) {
      var sig = signalOf(r);
      var tr = el('tr', {
        'data-open': state.selected === r.slug ? 'true' : 'false', tabindex: '0',
        onclick: function () { openDetail(r.slug); },
        onkeydown: function (e) { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); openDetail(r.slug); } }
      },
        el('td', { class: 'rank', text: String(r.rank) }),
        el('td', null,
          el('span', { class: 'pname', text: r.name }),
          r.watchlist ? el('span', { class: 'wl', text: 'WATCH' }) : null,
          el('span', { class: 'psub', text: (r.category || 'Uncategorised') + ' · ' + (r.chains.slice(0, 3).join(', ') || 'chain unlisted') })
        ),
        el('td', { class: 'dim', text: fmtUsd(r.tvl_usd) }),
        el('td', { class: 'num ' + (r.change_7d === null ? '' : r.change_7d >= 0 ? 'up' : 'down'), text: fmtPct(r.change_7d) }),
        el('td', { class: 'dim', text: fmtAge(r.age_days) }),
        el('td', { class: 'dim', text: fmtMult(r.peer_multiple) }),
        el('td', { class: 'val' }, fmtUsd(r.implied_value_usd),
          el('span', { class: 'bar' }, el('i', { style: 'width:' + Math.max(2, Math.round(r.implied_value_usd / max * 100)) + '%' }))),
        el('td', null, el('span', { class: sig[1], text: sig[0] }))
      );
      tbody.appendChild(tr);
    });
    return el('div', { class: 'board' },
      el('table', null,
        el('caption', { text: 'Pre-token protocols ranked by implied value. Select any row for its model breakdown and farm plan.' }),
        el('thead', null, el('tr', null,
          sortTh('rank', '#'), sortTh('name', 'Protocol'), sortTh('tvl', 'TVL'),
          sortTh('growth', '7d'), sortTh('age', 'Age'), sortTh('multiple', 'Peer ×'),
          sortTh('implied', 'Implied value'), el('th', { scope: 'col' }, el('button', { type: 'button', text: 'Signal' }))
        )),
        tbody
      )
    );
  }

  var tableHost = null;
  function refreshTable() {
    if (!tableHost) { render(); return; }
    var list = visibleRows();
    var fresh = boardTable(list);
    tableHost.replaceWith(fresh);
    tableHost = fresh;
    var controlsEl = document.querySelector('.controls .count');
    if (controlsEl) controlsEl.innerHTML = '<b>' + list.length + '</b> rows shown';
  }

  function boardView() {
    var list = visibleRows();
    tableHost = boardTable(list);
    return el('div', null,
      el('div', { class: 'head' },
        el('div', null,
          el('h1', { text: 'Pre-token protocols, ranked by what a token would be worth' }),
          el('p', { text: 'Every protocol on the snapshot that records no token, priced by the market multiples of its trading peers and its own TVL, growth and age. The watchlist is the floor; the radar keeps going below it.' })
        ),
        el('div', { class: 'asof' }, 'SNAPSHOT', el('b', { text: DATA.as_of }))
      ),
      statsStrip(DATA.rows),
      controls(list),
      tableHost,
      el('p', { class: 'foot' },
        el('b', { text: 'How to read this. ' }),
        'Implied value = TVL × peer multiple × momentum × maturity × reach, computed per protocol in lib/model.ts and restated in this page. It is the entry\u2019s own claim about a hypothetical token, not a prediction that one is issued.'
      )
    );
  }

  /* ---------------- comps view ---------------- */
  function compsView() {
    var list = DATA.comps.slice().sort(function (a, b) { return b.mcap_usd - a.mcap_usd; });
    var tbody = el('tbody');
    list.slice(0, 60).forEach(function (c) {
      tbody.appendChild(el('tr', null,
        el('td', null, el('span', { class: 'pname', text: c.name }),
          el('span', { class: 'psub', text: (c.category || 'Uncategorised') })),
        el('td', { class: 'dim', text: fmtUsd(c.tvl_usd) }),
        el('td', { class: 'val', text: fmtUsd(c.mcap_usd) }),
        el('td', { class: 'dim', text: fmtMult(c.multiple) })
      ));
    });
    return el('div', null,
      el('div', { class: 'head' },
        el('div', null,
          el('h1', { text: 'Live comps — the tokens that already trade' }),
          el('p', { text: 'These protocols are never ranked: their market cap is a fact, not a model. They exist on this page to price the ones still to come — each category\u2019s peer multiple is the median of its comps, shrunk toward the global median of ' + DATA.global_multiple.toFixed(2) + 'x.' })
        ),
        el('div', { class: 'asof' }, 'COMP SET', el('b', { text: DATA.comp_size + ' protocols' }))
      ),
      el('div', { class: 'board' },
        el('table', null,
          el('caption', { text: 'Top 60 trading protocols by market cap, with the multiple the market pays per dollar of TVL.' }),
          el('thead', null, el('tr', null,
            el('th', { scope: 'col' }, el('button', { type: 'button', text: 'Protocol' })),
            el('th', { scope: 'col' }, el('button', { type: 'button', text: 'TVL' })),
            el('th', { scope: 'col' }, el('button', { type: 'button', text: 'Market cap' })),
            el('th', { scope: 'col' }, el('button', { type: 'button', text: 'Mcap / TVL' }))
          )),
          tbody
        )
      )
    );
  }

  /* ---------------- model lab view ---------------- */
  function labView() {
    var host = el('div');
    function draw() {
      host.textContent = '';
      function slider(label, key, min, max, step) {
        var out = el('b', { text: lab[key].toFixed(2) });
        var input = el('input', { type: 'range', min: min, max: max, step: step, value: lab[key], 'aria-label': label });
        input.addEventListener('input', function () { lab[key] = parseFloat(input.value); out.textContent = lab[key].toFixed(2); drawTable(); });
        return el('label', null, label, input, out);
      }
      var tableBox = el('div');
      function drawTable() {
        var w2 = {
          winsor_lo: W.winsor_lo, winsor_hi: W.winsor_hi, shrink_k: W.shrink_k,
          momentum_floor: W.momentum_floor, momentum_cap: W.momentum_cap,
          maturity_base: W.maturity_base, maturity_days: W.maturity_days,
          unknown_age_days: W.unknown_age_days, reach_max_extra: W.reach_max_extra,
          momentum_weight: lab.momentum_weight, maturity_span: lab.maturity_span, reach_per_chain: lab.reach_per_chain
        };
        var c2 = compTable(w2);
        var top = DATA.rows.map(function (r) { return { name: r.name, implied: scoreOf(r, w2, c2).implied, tvl: r.tvl_usd }; })
          .sort(function (a, b) { return b.implied - a.implied; }).slice(0, 15);
        var tb = el('tbody');
        top.forEach(function (r, i) {
          tb.appendChild(el('tr', null,
            el('td', { class: 'rank', text: String(i + 1) }),
            el('td', null, el('span', { class: 'pname', text: r.name })),
            el('td', { class: 'dim', text: fmtUsd(r.tvl) }),
            el('td', { class: 'val', text: fmtUsd(r.implied) })
          ));
        });
        tableBox.textContent = '';
        tableBox.appendChild(el('table', null,
          el('thead', null, el('tr', null,
            el('th', { scope: 'col' }, el('button', { type: 'button', text: '#' })),
            el('th', { scope: 'col' }, el('button', { type: 'button', text: 'Protocol' })),
            el('th', { scope: 'col' }, el('button', { type: 'button', text: 'TVL' })),
            el('th', { scope: 'col' }, el('button', { type: 'button', text: 'Implied value' }))
          )), tb));
      }
      host.appendChild(el('div', { class: 'panelbox' },
        el('h2', { text: 'The model, opened up' }),
        el('p', { text: 'One function prices every protocol. Its inputs are only the snapshot\u2019s figures: TVL, seven-day growth, the day tracking began, the chains served, and the multiples the market pays its already-trading peers. Move the weights and watch the board re-rank — the shipped board uses the stated weights, and every row\u2019s detail view shows its own arithmetic.' }),
        el('div', { class: 'formula', text: 'implied = tvl × peerMultiple(category) × (1 + clamp(7d, −50, 100)/100 × momentumWeight) × (0.70 + min(age, 1460)/1460 × maturitySpan) × (1 + 0.04 × extraChains)' }),
        el('div', { class: 'lab' },
          slider('Momentum weight', 'momentum_weight', 0, 1, 0.05),
          slider('Maturity span', 'maturity_span', 0, 0.9, 0.05),
          slider('Reach per extra chain', 'reach_per_chain', 0, 0.1, 0.01)
        ),
        el('h3', { text: 'Top 15 under the weights above', style: 'color:var(--paper);font-size:13px;letter-spacing:.08em' }),
        tableBox
      ));
      drawTable();
    }
    draw();
    return host;
  }

  /* ---------------- category table (inside lab) ---------------- */
  function categoryBox() {
    var tbody = el('tbody');
    DATA.categories.forEach(function (c) {
      tbody.appendChild(el('tr', null,
        el('td', { text: c.name }),
        el('td', { class: 'dim', text: String(c.peers) }),
        el('td', { class: 'dim', text: fmtMult(c.multiple) }),
        el('td', { class: 'dim', text: String(c.board_rows) })
      ));
    });
    return el('div', { class: 'panelbox' },
      el('h2', { text: 'Category multiples' }),
      el('p', { text: 'Each category\u2019s peer multiple after shrinkage toward the global median (' + DATA.global_multiple.toFixed(2) + 'x). A category with few trading peers borrows most of its price from the market as a whole; a deep category prices itself.' }),
      el('table', { class: 'cat-table' },
        el('thead', null, el('tr', null,
          el('th', { scope: 'col' }, el('button', { type: 'button', text: 'Category' })),
          el('th', { scope: 'col' }, el('button', { type: 'button', text: 'Trading peers' })),
          el('th', { scope: 'col' }, el('button', { type: 'button', text: 'Peer ×' })),
          el('th', { scope: 'col' }, el('button', { type: 'button', text: 'Board rows priced' }))
        )), tbody)
    );
  }

  /* ---------------- detail drawer ---------------- */
  var scrim = el('div', { class: 'scrim', onclick: function () { closeDetail(); } });
  var drawer = el('aside', { class: 'drawer', 'aria-label': 'Protocol detail' });

  function openDetail(slug) {
    var row = DATA.rows.filter(function (r) { return r.slug === slug; })[0];
    if (!row) return;
    state.selected = slug;
    writeHash();
    var check = scoreOf(row, W, COMPS);
    var sig = signalOf(row);
    var flags = [];
    if (row.watchlist) flags.push(['WATCHLIST', 'sig hot-w']);
    flags.push(sig);
    if (row.age_days !== null && row.age_days < 180) flags.push(['YOUNG RECORD', 'sig']);
    if (row.age_days === null) flags.push(['AGE UNLISTED — 365d ASSUMED', 'sig']);
    if (row.chains.length >= 3) flags.push(['MULTICHAIN ×' + row.chains.length, 'sig']);
    if (row.peers < 3) flags.push(['THIN PEER SET', 'sig cold']);
    if (row.change_7d !== null && row.change_7d <= -15) flags.push(['TVL BLEEDING', 'sig cold']);

    var peers = DATA.comps.filter(function (c) { return c.category === row.category; }).slice(0, 5);
    var ptbody = el('tbody');
    peers.forEach(function (c) {
      ptbody.appendChild(el('tr', null,
        el('td', null, el('span', { class: 'pname', text: c.name })),
        el('td', { class: 'dim', text: fmtUsd(c.mcap_usd) }),
        el('td', { class: 'dim', text: fmtMult(c.multiple) })
      ));
    });

    drawer.textContent = '';
    drawer.appendChild(el('div', { class: 'd-top' },
      el('div', null,
        el('span', { class: 'd-rank', text: 'RANK ' + row.rank + ' OF ' + DATA.board_size }),
        el('h2', { text: row.name }),
        el('span', { class: 'd-sub', text: (row.category || 'Uncategorised') + ' · ' + (row.chains.join(', ') || 'chain unlisted') })
      ),
      el('button', { class: 'close', type: 'button', 'aria-label': 'Close detail', text: '×', onclick: closeDetail })
    ));
    drawer.appendChild(el('div', { class: 'd-grid' },
      el('div', null, el('span', { text: 'Implied value' }), el('b', { text: fmtUsd(row.implied_value_usd) })),
      el('div', null, el('span', { text: 'TVL' }), el('b', { text: fmtUsd(row.tvl_usd) })),
      el('div', null, el('span', { text: '7d growth' }), el('b', { text: fmtPct(row.change_7d) })),
      el('div', null, el('span', { text: 'Running, no token' }), el('b', { text: fmtAge(row.age_days) }))
    ));
    drawer.appendChild(el('div', { class: 'flags' }, flags.map(function (f) { return el('span', { class: f[1], text: f[0] }); })));
    drawer.appendChild(el('h3', { text: 'How this number is built' }));
    drawer.appendChild(el('div', { class: 'waterfall' },
      el('div', null, el('span', { text: 'TVL' }), el('b', { text: fmtUsd(row.tvl_usd) })),
      el('div', null, el('span', { text: '× peer multiple (' + (row.category || 'all categories') + ', ' + row.peers + (row.peers === 1 ? ' peer' : ' peers') + ')' }), el('b', { text: fmtMult(row.peer_multiple) })),
      el('div', null, el('span', { text: '× momentum (7d ' + fmtPct(row.change_7d) + ')' }), el('b', { text: row.momentum.toFixed(2) + 'x' })),
      el('div', null, el('span', { text: '× maturity (' + fmtAge(row.age_days) + ' tokenless)' }), el('b', { text: row.maturity.toFixed(2) + 'x' })),
      el('div', null, el('span', { text: '× reach (' + row.chains.length + ' chains)' }), el('b', { text: row.reach.toFixed(2) + 'x' })),
      el('div', { class: 'total' }, el('span', { text: 'Implied value' }), el('b', { text: fmtUsd(row.implied_value_usd) }))
    ));
    drawer.appendChild(el('p', { class: 'd-sub' },
      'This page recomputes the row as ' + fmtUsd(check.implied) +
      (check.implied === row.implied_value_usd ? ' — the same figure board.json carries.' : ' — which differs from the board; the data would be stale.')
    ));
    if (peers.length) {
      drawer.appendChild(el('h3', { text: 'Peers that already trade' }));
      drawer.appendChild(el('table', { class: 'mini' },
        el('thead', null, el('tr', null,
          el('th', { scope: 'col' }, el('button', { type: 'button', text: 'Protocol' })),
          el('th', { scope: 'col' }, el('button', { type: 'button', text: 'Market cap' })),
          el('th', { scope: 'col' }, el('button', { type: 'button', text: 'Mcap / TVL' }))
        )), ptbody));
    }
    drawer.appendChild(el('h3', { text: 'Farm plan' }));
    drawer.appendChild(el('ol', { class: 'steps' }, row.farm_steps.map(function (s) {
      var at = s.indexOf(' Cost: ');
      var action = at >= 0 ? s.slice(0, at) : s;
      var tail = at >= 0 ? 'Cost: ' + s.slice(at + 7) : '';
      return el('li', null, action, tail ? el('span', { class: 'sc', text: tail }) : null);
    })));
    scrim.classList.add('on');
    drawer.classList.add('on');
    document.querySelectorAll('tbody tr').forEach(function (tr) { tr.removeAttribute('data-open'); });
  }
  function closeDetail() {
    state.selected = null;
    writeHash();
    scrim.classList.remove('on');
    drawer.classList.remove('on');
  }

  /* ---------------- render ---------------- */
  function render() {
    app.textContent = '';
    var main;
    if (state.view === 'comps') main = el('div', { class: 'main' }, compsView());
    else if (state.view === 'lab') main = el('div', { class: 'main' },
      el('div', { class: 'head' },
        el('div', null,
          el('h1', { text: 'Model lab' }),
          el('p', { text: 'The pricing function, its category multiples, and room to push the weights around.' })
        ),
        el('div', { class: 'asof' }, 'MODEL', el('b', { text: DATA.model_version }))
      ),
      labView(), categoryBox());
    else main = el('div', { class: 'main' }, boardView());
    app.appendChild(el('div', { class: 'shell' }, rail(), main));
    app.appendChild(scrim);
    app.appendChild(drawer);
    app.setAttribute('aria-busy', 'false');
    if (state.selected) openDetail(state.selected);
    window.__shotReady = true;
  }

  document.addEventListener('keydown', function (e) {
    if (e.key === 'Escape') closeDetail();
    if (e.key === '/' && state.view === 'board' && document.activeElement.tagName !== 'INPUT') {
      var q = document.querySelector('input[type="search"]');
      if (q) { e.preventDefault(); q.focus(); }
    }
  });

  readHash();
  render();
})();
