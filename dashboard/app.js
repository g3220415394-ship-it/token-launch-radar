/* Launch Radar — renders window.RADAR_DATA (written by main.ts beside this page).
   No network, no framework: hash routing between the board, a filtered board and
   one detail view per protocol. */
(function () {
  'use strict';
  var D = window.RADAR_DATA;
  var app = document.getElementById('app');
  document.getElementById('asof').textContent = 'Snapshot ' + D.as_of + ' · ' + D.source;
  app.removeAttribute('aria-busy');

  var bySlug = {};
  D.rows.forEach(function (r) { bySlug[r.slug] = r; });
  var categories = [];
  var chainsSeen = {};
  D.rows.forEach(function (r) {
    if (r.category && categories.indexOf(r.category) < 0) categories.push(r.category);
    r.chains.forEach(function (c) { chainsSeen[c] = true; });
  });
  categories.sort();
  var chainNames = Object.keys(chainsSeen).sort();

  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }
  function fmt$(n) {
    if (n >= 1e9) return '$' + (n / 1e9).toFixed(2) + 'B';
    if (n >= 1e6) return '$' + (n / 1e6).toFixed(1) + 'M';
    if (n >= 1e3) return '$' + (n / 1e3).toFixed(1) + 'K';
    return '$' + n;
  }
  function fmtFull(n) { return '$' + n.toLocaleString('en-US'); }
  function fmtPct(x) {
    if (x == null) return '<span class="flat">—</span>';
    var cls = x > 0 ? 'up' : x < 0 ? 'down' : 'flat';
    return '<span class="' + cls + '">' + (x > 0 ? '+' : '') + x.toFixed(1) + '%</span>';
  }
  function fmtMult(x) { return '×' + x.toFixed(3); }
  function fmtAge(days) {
    if (days == null) return 'unknown';
    if (days >= 730) return (days / 365).toFixed(1) + ' yrs';
    if (days >= 60) return Math.round(days / 30.4) + ' mo';
    return days + ' d';
  }
  function chainShort(list) {
    if (list.length <= 2) return esc(list.join(', '));
    return esc(list.slice(0, 2).join(', ')) + ' +' + (list.length - 2);
  }

  /* ---------- board view ---------- */
  var state = { q: '', cat: '', chain: '', watch: false, sort: 'implied', showAll: false };

  function filtered() {
    var q = state.q.trim().toLowerCase();
    var rows = D.rows.filter(function (r) {
      if (state.cat && r.category !== state.cat) return false;
      if (state.chain && r.chains.indexOf(state.chain) < 0) return false;
      if (state.watch && !r.watchlist) return false;
      if (q && r.name.toLowerCase().indexOf(q) < 0 && r.slug.indexOf(q) < 0) return false;
      return true;
    });
    var key = {
      implied: function (a, b) { return a.rank - b.rank; },
      tvl: function (a, b) { return b.tvl_usd - a.tvl_usd; },
      growth: function (a, b) { return (b.change_7d == null ? -1e9 : b.change_7d) - (a.change_7d == null ? -1e9 : a.change_7d); },
      ready: function (a, b) { return b.readiness - a.readiness; },
      age: function (a, b) { return (b.age_days == null ? -1 : b.age_days) - (a.age_days == null ? -1 : a.age_days); }
    }[state.sort];
    return rows.sort(key);
  }

  function statsHtml() {
    var wl = D.rows.filter(function (r) { return r.watchlist; }).length;
    var top = D.rows[0];
    return '<section class="stats">' +
      '<div class="stat"><b>' + D.scanned + '</b><span>protocols scanned</span></div>' +
      '<div class="stat hot"><b>' + D.pre_token + '</b><span>pre-token, ranked</span></div>' +
      '<div class="stat"><b>' + wl + ' / ' + D.rows.length + '</b><span>watchlist covered</span></div>' +
      '<div class="stat"><b>' + D.live_count + '</b><span>live-token peers priced</span></div>' +
      '<div class="stat"><b>' + fmt$(top.implied_value_usd) + '</b><span>top implied: ' + esc(top.name) + '</span></div>' +
      '</section>';
  }

  function modelHtml() {
    var chips = D.category_multiples.slice(0, 10).map(function (c) {
      return '<span>' + esc(c.category) + ' <b>×' + c.multiple.toFixed(3) + '</b> (' + c.peers + ' peers)</span>';
    }).join('');
    return '<section class="model"><h2>How the pricing works</h2>' +
      '<p>Each pre-token protocol is priced the way the market already prices its live peers: ' +
      '<code>implied = TVL × category multiple × growth × age × reach × scale</code>. ' +
      'The multiples are not chosen — they are the median market-cap / TVL of the snapshot\'s own live-token protocols ' +
      '(global median <b>×' + D.global_multiple.toFixed(3) + '</b> where a category has too few peers). ' +
      'Growth reads the 7-day TVL change, age the time tracked with no token, reach the chain count, scale the TVL tier. ' +
      'A protocol that is structurally a product of an asset that already trades — a wrapped, staked or bridged product, an exchange\'s own page, a versioned successor — is priced at 0.30× as a product, not an independent launch, and tagged PRODUCT; it stays on the board, because coverage comes first. ' +
      'No name is special-cased; the same function prices every row, and each protocol\'s page shows its full working.</p>' +
      '<div class="mult-chips">' + chips + '</div></section>';
  }

  function controlsHtml() {
    var catOpts = '<option value="">All categories</option>' + categories.map(function (c) {
      return '<option value="' + esc(c) + '"' + (state.cat === c ? ' selected' : '') + '>' + esc(c) + '</option>';
    }).join('');
    var chainOpts = '<option value="">All chains</option>' + chainNames.map(function (c) {
      return '<option value="' + esc(c) + '"' + (state.chain === c ? ' selected' : '') + '>' + esc(c) + '</option>';
    }).join('');
    var sortOpts = [['implied', 'Implied value'], ['tvl', 'TVL'], ['growth', '7d growth'], ['ready', 'Readiness'], ['age', 'Age']]
      .map(function (o) { return '<option value="' + o[0] + '"' + (state.sort === o[0] ? ' selected' : '') + '>' + o[1] + '</option>'; }).join('');
    return '<section class="controls">' +
      '<input type="search" id="q" placeholder="Search name or slug…" value="' + esc(state.q) + '" aria-label="Search">' +
      '<select id="cat" aria-label="Category">' + catOpts + '</select>' +
      '<select id="chain" aria-label="Chain">' + chainOpts + '</select>' +
      '<select id="sort" aria-label="Sort by">' + sortOpts + '</select>' +
      '<label class="check"><input type="checkbox" id="watch"' + (state.watch ? ' checked' : '') + '> Watchlist only</label>' +
      '<span class="count" id="count"></span></section>';
  }

  function rowHtml(r) {
    return '<tr data-slug="' + esc(r.slug) + '"' + (r.rank <= 3 ? ' class="top3"' : '') + '>' +
      '<td class="rank">' + r.rank + '</td>' +
      '<td><span class="pname">' + esc(r.name) + '</span><span class="pslug">' + esc(r.slug) + '</span></td>' +
      '<td>' + (r.category ? '<span class="tag">' + esc(r.category) + '</span>' : '<span class="flat">—</span>') +
      (r.watchlist ? ' <span class="tag watch">WATCHLIST</span>' : '') +
      (r.product ? ' <span class="tag">PRODUCT</span>' : '') + '</td>' +
      '<td class="chains hideS">' + chainShort(r.chains) + '</td>' +
      '<td class="num">' + fmt$(r.tvl_usd) + '</td>' +
      '<td class="num hideS">' + fmtPct(r.change_7d) + '</td>' +
      '<td class="num"><b>' + fmt$(r.implied_value_usd) + '</b></td>' +
      '<td class="num hideS">' + fmtMult(r.implied_value_usd / r.tvl_usd) + '</td>' +
      '<td><span class="ready"><i style="width:' + r.readiness + '%"></i></span><span class="ready-num">' + r.readiness + '</span></td></tr>';
  }

  function liveHtml() {
    var rows = D.live.map(function (p) {
      return '<tr><td><span class="pname">' + esc(p.name) + '</span></td>' +
        '<td>' + (p.category ? '<span class="tag">' + esc(p.category) + '</span>' : '—') + '</td>' +
        '<td class="num">' + fmt$(p.tvl_usd) + '</td>' +
        '<td class="num">' + fmt$(p.mcap_usd) + '</td>' +
        '<td class="num">' + fmtMult(p.ratio) + '</td></tr>';
    }).join('');
    return '<section class="live"><h2>Already trading — priced by the market, not by this radar</h2>' +
      '<p>These protocols\' tokens already trade, so they are never ranked above. They are the evidence base: ' +
      'the category multiples on the board are the medians of this set\'s market-cap / TVL ratios, read from the same snapshot.</p>' +
      '<table class="live-t"><thead><tr><th>Protocol</th><th>Category</th><th class="num">TVL</th><th class="num">Market cap</th><th class="num">Mcap / TVL</th></tr></thead><tbody>' +
      rows + '</tbody></table></section>';
  }

  function renderBoard() {
    var rows = filtered();
    var limit = state.showAll ? rows.length : 150;
    var body = rows.slice(0, limit).map(rowHtml).join('');
    app.innerHTML = statsHtml() + modelHtml() + controlsHtml() +
      '<table class="board"><thead><tr><th>#</th><th>Protocol</th><th>Category</th><th class="hideS">Chains</th>' +
      '<th class="num">TVL</th><th class="num hideS">7d</th><th class="num">Implied value</th><th class="num hideS">Impl / TVL</th><th>Readiness</th></tr></thead>' +
      '<tbody>' + (body || '<tr><td colspan="9" class="empty">No protocol matches those filters.</td></tr>') + '</tbody></table>' +
      (rows.length > limit ? '<div class="showall"><button class="more" id="more">Show all ' + rows.length + ' rows</button></div>' : '') +
      liveHtml();
    document.getElementById('count').textContent = rows.length + ' shown';
    bindBoard(rows.length > limit);
    window.scrollTo(0, 0);
  }

  function bindBoard(hasMore) {
    var q = document.getElementById('q');
    q.addEventListener('input', function () { state.q = q.value; state.showAll = false; refreshTable(); });
    document.getElementById('cat').addEventListener('change', function (e) { state.cat = e.target.value; state.showAll = false; refreshTable(); syncHash(); });
    document.getElementById('chain').addEventListener('change', function (e) { state.chain = e.target.value; state.showAll = false; refreshTable(); });
    document.getElementById('sort').addEventListener('change', function (e) { state.sort = e.target.value; state.showAll = false; refreshTable(); });
    document.getElementById('watch').addEventListener('change', function (e) { state.watch = e.target.checked; state.showAll = false; refreshTable(); });
    if (hasMore) document.getElementById('more').addEventListener('click', function () { state.showAll = true; renderBoard(); });
    bindRows();
  }
  function bindRows() {
    Array.prototype.forEach.call(app.querySelectorAll('tbody tr[data-slug]'), function (tr) {
      tr.addEventListener('click', function () { location.hash = '#/p/' + tr.getAttribute('data-slug'); });
    });
  }
  function refreshTable() {
    var rows = filtered();
    var limit = state.showAll ? rows.length : 150;
    var tbody = app.querySelector('table.board tbody');
    tbody.innerHTML = rows.slice(0, limit).map(rowHtml).join('') ||
      '<tr><td colspan="9" class="empty">No protocol matches those filters.</td></tr>';
    document.getElementById('count').textContent = rows.length + ' shown';
    bindRows();
  }
  function syncHash() {
    var h = state.cat ? '#/f/' + encodeURIComponent(state.cat) : '#/';
    if (location.hash !== h) history.replaceState(null, '', h);
  }

  /* ---------- detail view ---------- */
  function factorRow(label, mult, why) {
    var pct = Math.round((mult - 1) * 100);
    return '<tr><td>' + label + '</td><td class="why">' + why + '</td>' +
      '<td class="num">×' + mult.toFixed(3) + ' (' + (pct >= 0 ? '+' : '') + pct + '%)</td></tr>';
  }
  function renderDetail(slug) {
    var r = bySlug[slug];
    if (!r) { renderBoard(); return; }
    var peer = D.category_multiples.filter(function (c) { return c.category === r.category; })[0];
    var multWhy = peer
      ? 'median mcap / TVL of ' + peer.peers + ' live ' + esc(r.category) + ' peers in this snapshot'
      : 'global median mcap / TVL of the snapshot\'s live-token protocols (too few live ' + esc(r.category || 'uncategorised') + ' peers for its own median)';
    var verdict = r.watchlist
      ? 'On the house watchlist: above the $50M floor and records no token. '
      : 'Below the watchlist floor or outside its rule — the radar ranks it anyway, because early is the point. ';
    if (r.product) {
      verdict += 'Structurally it is a product of an asset that already trades, so the model prices it at 0.30× and tags it PRODUCT. ';
    }
    var steps = r.farm_steps.map(function (s) { return '<li>' + esc(s) + '</li>'; }).join('');
    var prev = D.rows[r.rank - 2];
    var next = D.rows[r.rank];
    app.innerHTML =
      '<a class="back" href="#/">← back to the board</a>' +
      '<div class="detail-head"><h1>' + esc(r.name) + '</h1><span class="slug">' + esc(r.slug) + '</span>' +
      '<span class="tags">' + (r.category ? '<span class="tag">' + esc(r.category) + '</span>' : '') +
      (r.watchlist ? '<span class="tag watch">WATCHLIST</span>' : '<span class="tag">EARLY</span>') + '</span></div>' +
      '<p class="verdict">' + verdict + 'It records no token in the snapshot (no market cap, no CoinGecko id, no symbol). ' +
      'Priced at <b>' + fmtFull(r.implied_value_usd) + '</b>, it ranks <b>#' + r.rank + ' of ' + D.rows.length + '</b> pre-token protocols.</p>' +
      '<section class="grid">' +
      '<div class="cell"><b>' + fmtFull(r.tvl_usd) + '</b><span>TVL</span></div>' +
      '<div class="cell"><b>' + fmtFull(r.implied_value_usd) + '</b><span>implied value</span></div>' +
      '<div class="cell"><b>' + fmtMult(r.implied_value_usd / r.tvl_usd) + '</b><span>implied / TVL</span></div>' +
      '<div class="cell"><b>' + r.readiness + ' / 100</b><span>launch readiness</span></div>' +
      '<div class="cell"><b>' + fmtAge(r.age_days) + '</b><span>tracked, no token</span></div>' +
      '<div class="cell"><b>' + (r.change_7d == null ? '—' : (r.change_7d > 0 ? '+' : '') + (r.change_7d == null ? '' : r.change_7d.toFixed(1) + '%')) + '</b><span>TVL change, 7d</span></div>' +
      '<div class="cell"><b>' + r.chains.length + '</b><span>chains: ' + esc(r.chains.join(', ')) + '</span></div>' +
      '</section>' +
      '<section class="panel"><h2>The pricing, step by step</h2><table class="breakdown">' +
      '<tr><td>TVL</td><td class="why">the protocol\'s own figure in the snapshot</td><td class="num">' + fmtFull(r.tvl_usd) + '</td></tr>' +
      '<tr><td>Category multiple</td><td class="why">' + multWhy + '</td><td class="num">×' + r.multiple.toFixed(3) + '</td></tr>' +
      '<tr><td>Base value</td><td class="why">TVL priced like its live peers</td><td class="num">' + fmtFull(r.base_usd) + '</td></tr>' +
      factorRow('Growth', r.growth_mult, '7-day TVL change of ' + (r.change_7d == null ? 'not reported, read as flat' : r.change_7d.toFixed(1) + '%') + ', weighted 0.60 and clamped') +
      factorRow('Age', r.age_mult, r.age_days == null ? 'listing date not reported, read at the neutral 0.900' : 'tracked for ' + r.age_days + ' days with no token: longer survival earns a fuller multiple') +
      factorRow('Reach', r.reach_mult, 'live on ' + r.chains.length + ' chain' + (r.chains.length === 1 ? '' : 's') + ': more surfaces for a launch to distribute across') +
      factorRow('Scale', r.scale_mult, 'TVL tier between the $5M snapshot floor and $500M, on a log scale') +
      (r.product
        ? factorRow('Product structure', r.product_mult, 'a wrapped, staked or bridged product of an asset that already trades, an exchange\'s own page, or a versioned successor: priced as a product, not as an independent launch')
        : factorRow('Product structure', 1, 'an independent protocol, not a product of another asset: no adjustment')) +
      '<tr class="total"><td>Implied value</td><td></td><td class="num">' + fmtFull(r.implied_value_usd) + '</td></tr>' +
      '</table></section>' +
      '<section class="panel"><h2>How to farm it</h2><ol class="steps">' + steps + '</ol></section>' +
      '<nav class="pager">' +
      (prev ? '<a href="#/p/' + esc(prev.slug) + '">← #' + prev.rank + ' ' + esc(prev.name) + '</a>' : '<span></span>') +
      (next ? '<a href="#/p/' + esc(next.slug) + '">#' + next.rank + ' ' + esc(next.name) + ' →</a>' : '<span></span>') +
      '</nav>';
    window.scrollTo(0, 0);
  }

  /* ---------- routing ---------- */
  function route() {
    var h = location.hash || '#/';
    if (h.indexOf('#/p/') === 0) { renderDetail(decodeURIComponent(h.slice(4))); return; }
    if (h.indexOf('#/f/') === 0) {
      state.cat = decodeURIComponent(h.slice(4));
      state.showAll = false;
      renderBoard();
      return;
    }
    renderBoard();
  }
  window.addEventListener('hashchange', route);
  route();
})();
