// Token Radar (kunoir-1) dashboard. Reads window.RADAR, written beside
// dashboard/ by main.ts. No network: every figure shown is in that data
// file. Farm steps are rendered exactly as board.json carries them, so the
// page and the board are the same derivation, never two versions of it.
(function () {
  'use strict';
  var DATA = window.RADAR;
  if (!DATA) return;
  var wrap = document.getElementById('table-wrap');
  var detailEl = document.getElementById('detail');
  var countsEl = document.getElementById('counts');
  var qEl = document.getElementById('q');
  var catEl = document.getElementById('category');
  var sortEl = document.getElementById('sort');
  var state = { q: '', category: 'all', tab: 'board', sort: 'implied', dir: -1, selected: null };

  function fmtUsd(n) {
    if (n === null || n === undefined || !isFinite(n)) return 'n/a';
    if (Math.abs(n) >= 1e9) return '$' + (n / 1e9).toFixed(2) + 'B';
    if (Math.abs(n) >= 1e6) return '$' + (n / 1e6).toFixed(1) + 'M';
    if (Math.abs(n) >= 1e3) return '$' + Math.round(n / 1e3) + 'K';
    return '$' + Math.round(n);
  }
  function fmtPct(n) {
    if (n === null || n === undefined || !isFinite(n)) return 'n/a';
    return (n > 0 ? '+' : '') + n.toFixed(2) + '%';
  }
  function fmtAge(d) {
    if (d === null || d === undefined) return 'unknown';
    if (d >= 365) return (d / 365).toFixed(1) + 'y';
    return Math.round(d) + 'd';
  }
  function esc(s) {
    return String(s === null || s === undefined ? '' : s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }
  function el(tag, attrs) {
    var node = document.createElement(tag);
    if (attrs) Object.keys(attrs).forEach(function (k) {
      if (k === 'class') node.className = attrs[k];
      else if (k === 'text') node.textContent = attrs[k];
      else if (k === 'html') node.innerHTML = attrs[k];
      else if (k.slice(0, 2) === 'on') node.addEventListener(k.slice(2), attrs[k]);
      else if (attrs[k] !== null && attrs[k] !== undefined) node.setAttribute(k, attrs[k]);
    });
    for (var i = 2; i < arguments.length; i++) {
      var child = arguments[i];
      if (child === null || child === undefined) continue;
      if (Array.isArray(child)) child.forEach(function (c) { if (c) node.appendChild(c); });
      else if (typeof child === 'string') node.appendChild(document.createTextNode(child));
      else node.appendChild(child);
    }
    return node;
  }
  function th(label, key) {
    return el('th', { text: label, onclick: function () {
      if (state.sort === key) state.dir = -state.dir; else { state.sort = key; state.dir = -1; }
      render();
    } });
  }
  function moneyCell(n, cls) { return el('td', { 'class': cls || '', text: fmtUsd(n) }); }

  countsEl.textContent = DATA.protocols_total + ' protocols in the snapshot · ' + DATA.board_size +
    ' ranked pre-token rows · all ' + DATA.watchlist_size + ' watchlist protocols covered · ' +
    DATA.excluded_size + ' pre-token protocols excluded as wrapped, staked, bridged or exchange products · ' +
    DATA.live_size + ' live-token protocols set aside at market value · snapshot ' + DATA.as_of;

  var cats = [];
  DATA.rows.forEach(function (r) { if (r.category && cats.indexOf(r.category) < 0) cats.push(r.category); });
  cats.sort().forEach(function (c) { catEl.appendChild(el('option', { value: c, text: c })); });

  function filteredRows() {
    var q = state.q.trim().toLowerCase();
    return DATA.rows.filter(function (r) {
      if (state.category !== 'all' && r.category !== state.category) return false;
      if (!q) return true;
      return (r.name + ' ' + r.slug + ' ' + (r.chains || []).join(' ')).toLowerCase().indexOf(q) >= 0;
    });
  }
  function sortedRows(rows) {
    var key = state.sort, dir = state.dir;
    var val = function (r) {
      if (key === 'tvl') return r.tvl_usd;
      if (key === 'growth') return r.change_7d === null ? -9999 : r.change_7d;
      if (key === 'age') return r.age_days === null ? -1 : r.age_days;
      if (key === 'net') return r.farm_net_per_hour_usd;
      return r.implied_value_usd;
    };
    return rows.slice().sort(function (a, b) { return dir * (val(a) - val(b)) || (a.slug < b.slug ? -1 : 1); });
  }
  function renderDetail() {
    var row = null;
    if (state.selected) DATA.rows.forEach(function (r) { if (r.slug === state.selected) row = r; });
    if (!row) { detailEl.hidden = true; detailEl.innerHTML = ''; return; }
    detailEl.hidden = false;
    detailEl.innerHTML = '';
    var good = row.farm_net_per_hour_usd > 0;
    detailEl.appendChild(el('h2', { text: '#' + row.rank + ' ' + row.name + ' — detail' }));
    detailEl.appendChild(el('p', { html: '<b>Implied value ' + esc(fmtUsd(row.implied_value_usd)) + '</b> = TVL ' + esc(fmtUsd(row.tvl_usd)) +
      ' &times; category multiple ' + row.category_multiple + ' &times; growth ' + row.growth_multiplier +
      ' &times; maturity ' + row.maturity_multiplier + ' &times; token odds ' + row.token_odds +
      '. Category: ' + esc(row.category || 'none') + ' (' + row.category_peers + ' live peer' + (row.category_peers === 1 ? '' : 's') + ' fitted it). Age ' +
      esc(fmtAge(row.age_days)) + ', 7-day TVL ' + esc(fmtPct(row.change_7d)) + ', chains ' + esc((row.chains || []).join(', ') || 'none') + '.' }));
    var t = el('table');
    t.appendChild(el('tr', {}, el('th', { text: 'Term' }), el('th', { text: 'Value' }), el('th', { text: 'What it means' })));
    [['TVL', fmtUsd(row.tvl_usd), 'The protocol as it stands in the snapshot.'],
     ['Category multiple', String(row.category_multiple), 'Median mcap/TVL of live ' + (row.category || 'category') + ' peers, shrunk to the global 0.205.'],
     ['Token odds', String(row.token_odds), 'Shrunk share of the category that already has a token.'],
     ['Growth multiplier', String(row.growth_multiplier), 'From 7-day TVL change ' + fmtPct(row.change_7d) + ', clamped.'],
     ['Maturity multiplier', String(row.maturity_multiplier), 'From age ' + fmtAge(row.age_days) + '; older, longer-running protocols count for more.'],
     ['Implied value', fmtUsd(row.implied_value_usd), 'The board ranks on this number.']]
      .forEach(function (r) { t.appendChild(el('tr', {}, el('th', { text: r[0] }), el('td', { text: r[1] }), el('td', { text: r[2] }))); });
    detailEl.appendChild(t);
    detailEl.appendChild(el('h3', { text: 'Farm plan — 7 steps, costed' }));
    var ol = el('ol');
    (row.farm_steps || []).forEach(function (s) { ol.appendChild(el('li', { text: s })); });
    detailEl.appendChild(ol);
    detailEl.appendChild(el('p', { html: 'Capital $' + row.farm_capital_usd + ' &middot; gas $' + row.farm_gas_usd +
      ' &middot; time ' + row.farm_time_minutes + ' minutes over a ' + row.farm_hold_days + '-day hold &middot; ' +
      '<span class="verdict ' + (good ? 'good' : 'bad') + '">' + esc(row.farm_verdict) + '</span>' }));
    detailEl.appendChild(el('p', { 'class': 'note', text: '“Records no token” means the snapshot carries no token for it — never a claim that it has none. The net figure assumes a 5% airdrop pool shared pro-rata by capital over TVL, illustrative only.' }));
  }
  function renderTable() {
    wrap.innerHTML = '';
    if (state.tab === 'live') {
      var lt = el('table', { 'class': 'board' });
      lt.appendChild(el('tr', {}, el('th', { text: 'Protocol' }), el('th', { text: 'Category' }), el('th', { text: 'TVL' }), el('th', { text: 'Market cap (market value)' }), el('th', { text: '7-day' })));
      DATA.live.forEach(function (p) {
        lt.appendChild(el('tr', {}, el('td', { text: p.name }), el('td', { text: p.category || '—' }), moneyCell(p.tvl_usd), moneyCell(p.mcap_usd), el('td', { 'class': p.change_7d >= 0 ? 'pos' : 'neg', text: fmtPct(p.change_7d) })));
      });
      wrap.appendChild(el('p', { 'class': 'note', text: 'These ' + DATA.live.length + ' are the largest live-token protocols by market cap. They are shown at the market\u2019s own value and never enter the ranked board.' }));
      wrap.appendChild(lt);
      return;
    }
    if (state.tab === 'excluded') {
      var et = el('table', { 'class': 'board' });
      et.appendChild(el('tr', {}, el('th', { text: 'Protocol' }), el('th', { text: 'Category' }), el('th', { text: 'TVL' }), el('th', { text: 'Why it is not ranked' })));
      DATA.excluded.forEach(function (p) {
        et.appendChild(el('tr', {}, el('td', { text: p.name }), el('td', { text: p.category || '—' }), moneyCell(p.tvl_usd), el('td', { text: p.reason })));
      });
      wrap.appendChild(el('p', { 'class': 'note', text: 'These ' + DATA.excluded.length + ' record no token, but each is a wrapped, staked, bridged or exchange product of a token that already trades, so ranking it as a launch would be wrong.' }));
      wrap.appendChild(et);
      return;
    }
    var rows = sortedRows(filteredRows());
    var tb = el('table', { 'class': 'board' });
    tb.appendChild(el('tr', {}, th('#', 'implied'), th('Protocol', 'implied'), th('Category', 'implied'), th('TVL', 'tvl'), th('7-day', 'growth'), th('Age', 'age'), th('Cat. mult.', 'implied'), th('Odds', 'implied'), th('Implied value', 'implied'), th('Net $/h', 'net')));
    rows.forEach(function (r) {
      var tr = el('tr', { 'class': state.selected === r.slug ? 'selected' : '', onclick: function () { select(r.slug); } },
        el('td', { text: String(r.rank) }),
        el('td', {}, el('a', { href: '#detail-' + r.slug, text: r.name })),
        el('td', { text: r.category || '—' }),
        moneyCell(r.tvl_usd),
        el('td', { 'class': r.change_7d >= 0 ? 'pos' : 'neg', text: fmtPct(r.change_7d) }),
        el('td', { text: fmtAge(r.age_days) }),
        el('td', { text: String(r.category_multiple) }),
        el('td', { text: String(r.token_odds) }),
        (function () {
          var lo = Math.log10(DATA.rows[DATA.rows.length - 1].implied_value_usd);
          var hi = Math.log10(DATA.rows[0].implied_value_usd);
          var w = Math.max(4, Math.round(100 * (Math.log10(r.implied_value_usd) - lo) / (hi - lo)));
          var td = el('td');
          td.appendChild(el('div', { text: fmtUsd(r.implied_value_usd) }));
          td.appendChild(el('span', { 'class': 'bar', style: 'width:' + w + '%' }));
          return td;
        })(),
        el('td', { 'class': r.farm_net_per_hour_usd > 0 ? 'pos' : 'neg', text: (r.farm_net_per_hour_usd > 0 ? '+' : '') + '$' + r.farm_net_per_hour_usd.toFixed(2) }));
      tb.appendChild(tr);
    });
    wrap.appendChild(el('p', { 'class': 'note', text: rows.length + ' of ' + DATA.rows.length + ' ranked protocols shown. Click a row for its detail and farm plan.' }));
    wrap.appendChild(tb);
  }
  function select(slug) {
    state.selected = slug;
    if (slug) history.replaceState(null, '', '#detail-' + slug); else history.replaceState(null, '', '#board');
    renderDetail();
    renderTable();
  }
  function render() { renderDetail(); renderTable(); }
  document.querySelectorAll('.tabs button').forEach(function (b) {
    b.addEventListener('click', function () {
      state.tab = b.getAttribute('data-tab');
      document.querySelectorAll('.tabs button').forEach(function (x) { x.classList.toggle('active', x === b); });
      render();
    });
  });
  qEl.addEventListener('input', function () { state.q = qEl.value; renderTable(); });
  catEl.addEventListener('change', function () { state.category = catEl.value; renderTable(); });
  sortEl.addEventListener('change', function () { state.sort = sortEl.value; renderTable(); });
  function readHash() {
    var h = location.hash || '';
    if (h.indexOf('#detail-') === 0) state.selected = decodeURIComponent(h.slice(8));
    else if (h.indexOf('#filter-') === 0) { state.category = decodeURIComponent(h.slice(8)); catEl.value = state.category; }
  }
  window.addEventListener('hashchange', function () { readHash(); render(); });
  readHash();
  render();
})();
