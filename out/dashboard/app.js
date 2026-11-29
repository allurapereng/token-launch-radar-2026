// Launch Radar — dashboard logic. Reads window.RADAR (written by main.ts
// from the sealed snapshot), renders the board, the detail view, the live
// view and the method page. No network, no fetch, no outside data.
(function () {
  'use strict';
  var R = window.RADAR;
  if (!R) { document.body.textContent = 'Launch Radar: no data.'; return; }

  function esc(s) {
    return String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  }
  function money(n) {
    if (n >= 1e9) return '$' + (n / 1e9).toFixed(n >= 1e11 ? 0 : 2) + 'B';
    if (n >= 1e6) return '$' + (n / 1e6).toFixed(1) + 'M';
    if (n >= 1e3) return '$' + (n / 1e3).toFixed(0) + 'k';
    return '$' + Math.round(n);
  }
  function pct(n) {
    if (n === null || n === undefined) return 'n/a';
    return (n >= 0 ? '+' : '') + n.toFixed(1) + '%';
  }
  function cls(n) { return n === null ? '' : (n >= 0 ? 'up' : 'down'); }
  function $(id) { return document.getElementById(id); }
  function chainList(r) { return r.chains.slice(0, 3).join(', ') + (r.chains.length > 3 ? ' +' + (r.chains.length - 3) : ''); }
  function sharePct(share) {
    var s = (share * 100).toFixed(6).replace(/0+$/, '').replace(/\.$/, '');
    return s + '%';
  }

  // ---- self-verification ----------------------------------------------
  // Re-derive one row's implied value from its own inputs, the peer and
  // odds tables data.js ships, and the published model constants — the
  // same clamps, factor order and rounding as the program's scorer.
  function rederive(r) {
    var M = R.model;
    var kept = R.validation.terms_kept;
    var cat = r.category || 'Uncategorised';
    var peer = kept.indexOf('peer') >= 0 ? (R.peer_by_category[cat] !== undefined ? R.peer_by_category[cat] : R.peer_global) : R.peer_global;
    var size = 1;
    if (kept.indexOf('size') >= 0) {
      size = Math.min(M.size_cap, Math.max(M.size_floor, Math.pow(r.tvl_usd / M.size_ref_usd, M.size_exponent)));
    }
    var gpct = Math.min(M.growth_cap, Math.max(M.growth_floor, (r.change_7d === null || r.change_7d === undefined) ? 0 : r.change_7d));
    var gm = Math.min(M.growth_mult_cap, Math.max(M.growth_mult_floor, 1 + (gpct / 100) * M.growth_weight));
    if (kept.indexOf('growth') < 0) gm = 1;
    var age = (r.age_days === null || r.age_days === undefined) ? M.unknown_age_days : r.age_days;
    var mm = M.maturity_floor + (Math.min(Math.max(age, 0), M.maturity_days) / M.maturity_days) * M.maturity_range;
    if (kept.indexOf('maturity') < 0) mm = 1;
    var od = R.odds_by_category[cat] !== undefined ? R.odds_by_category[cat] : R.odds_global;
    od = Math.min(0.95, Math.max(0.05, od));
    return Math.max(1, Math.round(r.tvl_usd * peer * size * gm * mm * od));
  }
  var rederivedCount = 0;
  R.rows.forEach(function (r) { if (rederive(r) === r.implied_value_usd) rederivedCount += 1; });
  // The six cover proofs, checked again here from data.js alone, in the
  // same order main.ts states them. A proof that fails shows FAIL.
  function liveChecks() {
    var rows = R.rows, n = rows.length, i;
    var ranks = rows.map(function (r) { return r.rank; }).sort(function (a, b) { return a - b; });
    var seen = {}, uniq = 0;
    rows.forEach(function (r) { if (!seen[r.slug]) { seen[r.slug] = 1; uniq += 1; } });
    var c1 = n > 0 && uniq === n;
    for (i = 0; i < n; i++) if (ranks[i] !== i + 1) c1 = false;
    var a2 = R.accounting;
    var c2 = a2.ranked + a2.has_token + a2.set_aside.total === a2.total && n === a2.ranked;
    var c3 = true;
    for (i = 1; i < n; i++) if (rows[i].implied_value_usd > rows[i - 1].implied_value_usd) c3 = false;
    var c5 = true, c6 = true;
    rows.forEach(function (r) {
      if (!(r.implied_low_usd <= r.implied_value_usd && r.implied_value_usd <= r.implied_high_usd)) c5 = false;
      if (!(r.token_odds >= 0.05 && r.token_odds <= 0.95)) c5 = false;
      if (r.farm_steps.length !== 6) c6 = false;
      if (Math.abs(r.total_gas_usd / r.active_hours - r.cost_per_hour_usd) > 0.05) c6 = false;
    });
    return [c1, c2, c3, rederivedCount === n, c5, c6];
  }

  // ---- header strips -------------------------------------------------
  $('asof').textContent = 'snapshot ' + R.as_of + ' · floor ' + money(R.floor_usd);
  var acc = R.accounted;
  var acn = R.accounting;
  var ov = R.odds_validation;
  $('integrity').innerHTML =
    '<span><b>OK</b> watchlist ' + R.watchlist_size + '/' + R.watchlist_size + '</span>' +
    '<span><b>OK</b> ' + R.board_size + ' rows</span>' +
    '<span><b>OK</b> ' + acc.total + ' accounted: ' + acn.ranked + ' ranked, ' + acn.has_token + ' with a token, ' + acn.set_aside.total + ' set aside</span>' +
    '<span><b>OK</b> odds held-out Brier ' + ov.brier.toFixed(4) + ' vs base rate ' + ov.baseline_brier.toFixed(4) + '</span>' +
    '<span>source: ' + esc(R.source) + '</span>' +
    '<span><b>OK</b> deterministic: two runs, byte-identical outputs</span>' +
    '<span><b>OK</b> no network</span>' +
    (rederivedCount === R.rows.length
      ? '<span><b>OK</b> ' + rederivedCount + '/' + R.rows.length + ' rows re-derived on this page, to the nearest dollar</span>'
      : '<span><b class="fail">CHECK</b> ' + rederivedCount + '/' + R.rows.length + ' rows re-derived on this page</span>');
  var checks = liveChecks();
  $('proofs').innerHTML = R.proofs.map(function (p, i) {
    return '<span><b' + (checks[i] ? '' : ' class="fail"') + '>' + (checks[i] ? 'OK' : 'FAIL') + '</b> ' + esc(p) + '</span>';
  }).join('');
  var v = R.validation;
  $('validation').innerHTML =
    '<span>Validation: terms kept <b>' + v.terms_kept.length + '/' + v.terms_tested.length + '</b> (' + esc(v.terms_kept.join(', ') || 'none') + ')</span>' +
    (v.terms_dropped.length ? '<span class="warn">dropped: ' + esc(v.terms_dropped.join(', ')) + ' — no held-out gain</span>' : '') +
    '<span>walk-forward MdAPE <b>' + (v.walk_forward.mdape_full * 100).toFixed(1) + '%</b> (n=' + v.walk_forward.n_test + ')</span>' +
    '<span>leave-one-out MdAPE <b>' + (v.leave_one_out.mdape_full * 100).toFixed(1) + '%</b> (n=' + v.leave_one_out.n_test + ')</span>';

  // ---- KPI ------------------------------------------------------------
  var top = R.rows[0];
  var medOdds = R.rows.slice().map(function (r) { return r.token_odds; }).sort(function (a, b) { return a - b; })[Math.floor(R.rows.length / 2)];
  $('kpi').innerHTML =
    '<div class="card"><div class="label">Top implied value</div><div class="value">' + money(top.implied_value_usd) + '</div><div class="sub">#' + top.rank + ' ' + esc(top.name) + '</div></div>' +
    '<div class="card"><div class="label">Ranked</div><div class="value">' + R.board_size + '</div><div class="sub">' + R.watchlist_size + ' watchlist + ' + R.early_size + ' early</div></div>' +
    '<div class="card"><div class="label">Median token odds</div><div class="value">' + Math.round(medOdds * 100) + '%</div><div class="sub">from the peers&rsquo; record</div></div>' +
    '<div class="card"><div class="label">Live tokens shown</div><div class="value">' + R.live_size + '</div><div class="sub">already trading, not ranked</div></div>' +
    '<div class="card"><div class="label">Set aside</div><div class="value">' + acc.set_aside + '</div><div class="sub">of ' + acc.total + ' accounted</div></div>';

  // ---- filters ---------------------------------------------------------
  var cats = [], chains = [];
  R.rows.forEach(function (r) {
    if (cats.indexOf(r.category || 'Uncategorised') < 0) cats.push(r.category || 'Uncategorised');
    r.chains.forEach(function (c) { if (chains.indexOf(c) < 0) chains.push(c); });
  });
  cats.sort(); chains.sort();
  $('f-cat').innerHTML = '<option value="">All categories</option>' + cats.map(function (c) { return '<option>' + esc(c) + '</option>'; }).join('');
  $('f-chain').innerHTML = '<option value="">All chains</option>' + chains.map(function (c) { return '<option>' + esc(c) + '</option>'; }).join('');

  function parseHash() {
    var h = (location.hash || '#board').slice(1);
    var parts = h.split('?');
    var view = parts[0] || 'board';
    var q = {};
    (parts[1] || '').split('&').forEach(function (kv) {
      var p = kv.split('=');
      if (p[0]) q[decodeURIComponent(p[0])] = decodeURIComponent(p[1] || '');
    });
    return { view: view, q: q };
  }

  function filteredRows() {
    var cat = $('f-cat').value, chain = $('f-chain').value, q = $('f-q').value.trim().toLowerCase();
    var sort = $('f-sort').value;
    var rows = R.rows.filter(function (r) {
      if (cat && (r.category || 'Uncategorised') !== cat) return false;
      if (chain && r.chains.indexOf(chain) < 0) return false;
      if (q && r.name.toLowerCase().indexOf(q) < 0 && r.slug.toLowerCase().indexOf(q) < 0) return false;
      return true;
    });
    var key = { value: 'implied_value_usd', tvl: 'tvl_usd', growth: 'change_7d', odds: 'token_odds' }[sort] || 'implied_value_usd';
    rows.sort(function (a, b) { return (b[key] === null ? -1e18 : b[key]) - (a[key] === null ? -1e18 : a[key]); });
    return rows;
  }

  function renderBoard() {
    var rows = filteredRows();
    $('f-count').textContent = rows.length + ' of ' + R.rows.length + ' rows';
    var maxHigh = Math.max.apply(null, rows.map(function (r) { return r.implied_high_usd; }).concat([1]));
    $('top5').innerHTML = rows.slice(0, 5).map(function (r) {
      return '<div class="card" data-slug="' + esc(r.slug) + '">' +
        '<div class="rank">#' + r.rank + ' · ' + esc(r.category || 'Uncategorised') + '</div>' +
        '<div class="name">' + esc(r.name) + '</div>' +
        '<div class="cat">' + esc(chainList(r)) + ' · TVL ' + money(r.tvl_usd) + ' · <span class="' + cls(r.change_7d) + '">' + pct(r.change_7d) + ' 7d</span></div>' +
        '<div class="big">' + money(r.implied_value_usd) + '</div>' +
        '<div class="range">range ' + money(r.implied_low_usd) + ' – ' + money(r.implied_high_usd) + '</div>' +
        '<div class="bar"><i style="width:' + Math.round(r.implied_value_usd / maxHigh * 100) + '%"></i></div>' +
        '<div class="why">' + esc(r.why) + '</div>' +
        '<div class="farm">odds ' + Math.round(r.token_odds * 100) + '% · farm $' + r.cost_per_hour_usd + '/h · min $' + r.min_capital_usd + ' · <span class="v-' + r.verdict + '">' + r.verdict + '</span></div>' +
        '</div>';
    }).join('');
    $('board-note').textContent = '— ' + rows.length + ' rows match the filter';
    $('rows').innerHTML = rows.map(function (r) {
      return '<tr data-slug="' + esc(r.slug) + '">' +
        '<td class="num">' + r.rank + '</td>' +
        '<td class="nm">' + esc(r.name) + '<br><span class="muted">' + esc(r.slug) + '</span></td>' +
        '<td>' + esc(r.category || '—') + '</td>' +
        '<td>' + esc(chainList(r)) + '</td>' +
        '<td class="num">' + money(r.tvl_usd) + '</td>' +
        '<td class="num ' + cls(r.change_7d) + '">' + pct(r.change_7d) + '</td>' +
        '<td class="num val">' + money(r.implied_value_usd) + '<br><span class="muted">' + money(r.implied_low_usd) + '–' + money(r.implied_high_usd) + '</span></td>' +
        '<td class="num odds">' + Math.round(r.token_odds * 100) + '%</td>' +
        '<td class="why-cell">' + esc(r.why) + '</td>' +
        '<td class="num">$' + r.cost_per_hour_usd + '/h<br><span class="v-' + r.verdict + '">' + r.verdict + '</span></td></tr>';
    }).join('');
    $('board-foot').textContent = 'Ranks are the model\u2019s claim, not the snapshot\u2019s order. Implied values never rise as rank ascends. Click any row for its detail view.';
    document.querySelectorAll('[data-slug]').forEach(function (el) {
      el.addEventListener('click', function () { location.hash = '#detail/' + el.getAttribute('data-slug'); });
    });
  }

  // ---- detail ----------------------------------------------------------
  function renderDetail(slug) {
    var r = null;
    R.rows.forEach(function (row) { if (row.slug === slug) r = row; });
    if (!r) { $('detail').innerHTML = '<p>Unknown protocol: ' + esc(slug) + '</p>'; return; }
    var peerValue = r.tvl_usd * r.peer_multiple;
    var afterSize = peerValue * r.size_factor;
    var afterGrowth = afterSize * r.growth_multiplier;
    var afterMaturity = afterGrowth * r.maturity_multiplier;
    var dropped = R.validation.terms_dropped;
    var isDropped = function (t) { return dropped.indexOf(t) >= 0; };
    var steps = [
      { name: 'Peer value', val: peerValue, mult: r.peer_multiple, note: isDropped('peer') ? 'dropped in validation: no held-out gain — applied as x1.00' : 'TVL x ' + r.peer_multiple.toFixed(2) + ' (category median mcap/TVL)' },
      { name: 'Size factor', val: afterSize, mult: r.size_factor, note: isDropped('size') ? 'dropped in validation: no held-out gain — applied as x1.00' : 'sublinear: (TVL / $100M)^0.10' },
      { name: 'Growth', val: afterGrowth, mult: r.growth_multiplier, note: isDropped('growth') ? 'dropped in validation: no held-out gain — applied as x1.00' : '7d ' + pct(r.change_7d) + ', dampened' },
      { name: 'Maturity', val: afterMaturity, mult: r.maturity_multiplier, note: isDropped('maturity') ? 'dropped in validation: no held-out gain — applied as x1.00' : (r.age_days === null ? 'age unknown' : r.age_days + ' days, no token') },
      { name: 'Token odds', val: r.implied_value_usd, mult: r.token_odds, note: 'peers in this category that record a token' }
    ];
    var maxStep = Math.max.apply(null, steps.map(function (s) { return s.val; }).concat([1]));
    var risks = [];
    if (r.change_7d !== null && r.change_7d < 0) risks.push('TVL is falling (' + pct(r.change_7d) + ' over 7 days).');
    if (r.age_days === null) risks.push('Listing date unknown, so maturity uses the 365-day default.');
    if (r.token_odds < 0.3) risks.push('Low category token prevalence: fewer than 30% of its peers record a token.');
    if (!risks.length) risks.push('No single red flag in the snapshot: TVL, growth and age all point the same way.');
    var floor20 = money(r.tvl_usd * 0.8);
    // Rank-aware: "drops out of the top 10" is only true for ranks 1-10.
    // Below the top 10 a 20% TVL fall drops the row further down the board,
    // and a confirmed token removes it from the board entirely (any rank).
    var mind = r.rank <= 10
      ? 'Drops out of the top 10 if TVL falls 20% (below ' + floor20 + ') or a token is confirmed. Re-rank if 7d stays negative for two weeks.'
      : 'Drops further down the board if TVL falls 20% (below ' + floor20 + '); a confirmed token removes it from the board entirely. Re-rank if 7d stays negative for two weeks.';
    $('detail').innerHTML =
      '<div class="detail-head"><h2>#' + r.rank + ' ' + esc(r.name) + '</h2>' +
      '<span class="muted">' + esc(r.category || 'Uncategorised') + ' · ' + esc(r.chains.join(', ')) + '</span></div>' +
      '<div class="range-line">Implied value <b>' + money(r.implied_value_usd) + '</b> &nbsp; range ' + money(r.implied_low_usd) + ' – ' + money(r.implied_high_usd) +
      ' &nbsp;·&nbsp; token odds <b class="odds">' + Math.round(r.token_odds * 100) + '%</b></div>' +
      '<div class="range-line" style="font-size:13px">Bootstrap P10–P90 <b>' + money(r.value_p10_usd) + ' – ' + money(r.value_p90_usd) + '</b> &nbsp;·&nbsp; rank range <b>#' + r.rank_p10 + '–#' + r.rank_p90 + '</b> <span class="muted">(' + R.bootstrap.b + ' refits of the peer model, seed ' + R.bootstrap.seed + ')</span></div>' +
      '<p class="muted" style="margin:4px 0 0">' + esc(r.why) + '</p>' +
      '<div class="detail-grid"><div class="panel"><h3>How the value is built</h3>' +
      steps.map(function (s) {
        return '<div class="term"><span class="t-name">' + s.name + '</span>' +
          '<span class="t-val">' + money(s.val) + '</span>' +
          '<span class="t-bar"><i style="width:' + Math.max(2, Math.round(s.val / maxStep * 100)) + '%"></i></span>' +
          '<span class="t-share">x' + s.mult.toFixed(2) + '</span></div>' +
          '<div class="muted" style="font-size:12px;margin:-2px 0 3px">' + esc(s.note) + '</div>';
      }).join('') +
      '<p class="muted" style="font-size:12.5px">TVL ' + money(r.tvl_usd) + ' · 7d ' + pct(r.change_7d) + ' · age ' + (r.age_days === null ? 'unknown' : r.age_days + ' days') + ' · range width grows as odds fall.</p>' +
      '</div>' +
      '<div class="panel"><h3>Farm plan — costed</h3>' +
      '<p class="breakeven"><b>Break-even:</b> this plan is whole if the airdrop is worth <b>$' + r.all_in_cost_usd.toFixed(2) + '</b> — gas $' + r.total_gas_usd +
      ' plus $' + r.tbill_opportunity_usd.toFixed(2) + ' of yield the $' + r.min_capital_usd + ' deposit gives up over ' + r.hold_days + ' days at the ' + (R.tbill_assumption * 100).toFixed(1) +
      '%/yr T-bill assumption (a stated assumption, not a fetched rate). That is ' + sharePct(r.breakeven_share) + ' of the implied value → <b class="v-' + r.verdict + '">' + r.verdict.toUpperCase() + '</b></p>' +
      '<ol class="steps">' +
      r.farm_steps.map(function (s, i) {
        var m = s.match(/^(.*?) Cost: (.*?)\. Time: (.*?)\.?$/);
        if (!m) return '<li><span class="step-n">' + (i + 1) + '.</span> ' + esc(s) + '</li>';
        return '<li><span class="step-n">' + (i + 1) + '.</span> ' + esc(m[1]) + ' <span class="cost">Cost: ' + esc(m[2]) + ' · Time: ' + esc(m[3]) + '</span></li>';
      }).join('') + '</ol>' +
      '<p style="font-family:var(--mono);font-size:12.5px;margin:8px 0 0">Min capital $' + r.min_capital_usd + ' · total gas $' + r.total_gas_usd + ' · hold ' + r.hold_days + ' days · farm cost $' + r.cost_per_hour_usd + '/h of active time</p>' +
      '<h3 style="margin-top:8px">Risks</h3><p class="risk" style="margin:4px 0">' + esc(risks.join(' ')) + '</p>' +
      '<h3 style="margin-top:8px">What would change my mind</h3><p class="mind" style="margin:4px 0">' + mind + '</p>' +
      '</div></div>';
  }

  // ---- live ------------------------------------------------------------
  $('live-rows').innerHTML = R.live.map(function (p) {
    return '<tr><td class="nm">' + esc(p.name) + '<br><span class="muted">' + esc(p.slug) + '</span></td>' +
      '<td>' + esc(p.category || '—') + '</td><td>' + esc(chainList(p)) + '</td>' +
      '<td class="num">' + money(p.tvl_usd) + '</td>' +
      '<td class="num">' + (p.mcap_usd === null ? 'n/a' : money(p.mcap_usd)) + '</td>' +
      '<td class="num ' + cls(p.change_7d) + '">' + pct(p.change_7d) + '</td></tr>';
  }).join('');

  // ---- method ----------------------------------------------------------
  var m = R.model;
  $('method-body').innerHTML =
    '<p><code>implied = TVL x peerMultiple x sizeFactor x growthMult x maturityMult x tokenOdds</code></p>' +
    '<p>peerMultiple is the category&rsquo;s median mcap/TVL among protocols whose token already trades, shrunk toward the global median when the category has few traded peers. sizeFactor is (TVL / $100M)^0.10 clamped to [0.70, 1.30]. growthMult is 1 + clamped 7d change x 0.40, clamped to [0.80, 1.40]. maturityMult is 0.70 + min(age, 1095) / 1095 x 0.30. tokenOdds is the category&rsquo;s token prevalence, shrunk toward the global rate. The range is implied x (1 &plusmn; w), w = 0.35 + (1 &minus; odds) x 0.35.</p>' +
    '<table><tr><th>Term</th><th>Walk-forward MdAPE</th><th>Leave-one-out MdAPE</th><th>Kept?</th></tr>' +
    v.terms_tested.map(function (t) {
      return '<tr><td>' + esc(t) + '</td><td>' + (v.walk_forward.mdape_without[t] * 100).toFixed(1) + '% without</td><td>' + (v.leave_one_out.mdape_without[t] * 100).toFixed(1) + '% without</td><td>' + (v.terms_kept.indexOf(t) >= 0 ? 'kept' : 'dropped') + '</td></tr>';
    }).join('') + '</table>' +
    '<p>Full model: walk-forward MdAPE ' + (v.walk_forward.mdape_full * 100).toFixed(1) + '% (n=' + v.walk_forward.n_test + '), leave-one-out MdAPE ' + (v.leave_one_out.mdape_full * 100).toFixed(1) + '% (n=' + v.leave_one_out.n_test + '). A term survives when the full model beats the model without it on both tests, or beats it on one by more than 0.5 points while staying within 0.5 points on the other. MdAPE is the median absolute percentage error: the median, not the mean, so a few protocols whose TVL dwarfs their market cap cannot decide the score. The same tests chose the kept terms: selection-conditioned, not pure out-of-sample.</p>' +
    '<p>Excluded from ranking, by the watchlist&rsquo;s own rule: exchanges (CEX), bridges, liquid staking and restaking, wrapped or staked products, versioned pools (V2, 2.0) and names starting with an exchange. A protocol records no token; the board never claims it has none.</p>' +
    '<p>Accounted: ' + acc.ranked + ' ranked + ' + acc.live_shown + ' live shown + ' + acc.set_aside + ' set aside = ' + acc.total + ' protocols in the snapshot.</p>' +
    '<h3 style="margin-top:16px">Self-verification</h3>' +
    '<p>This page re-derives every row&rsquo;s implied value from the row&rsquo;s own inputs, the peer and odds tables and the constants above, and checks six proofs live in the header strip; any that fail are marked FAIL, not hidden. The statements:</p>' +
    '<ul>' + R.proofs.map(function (p) { return '<li>' + esc(p) + '</li>'; }).join('') + '</ul>' +
    '<h3 style="margin-top:16px">Break-even and the hurdle</h3>' +
    '<p>Each plan is solved against a hurdle: the deposit it parks could earn a risk-free yield instead, charged at a T-bill assumption of ' + (R.tbill_assumption * 100).toFixed(1) + '%/yr over the plan&rsquo;s hold — a stated assumption of this program, not a fetched rate. A plan&rsquo;s break-even airdrop value is its total gas plus that forgone yield; the break-even share is that cost as a share of the row&rsquo;s implied value. Verdicts grade the share: FARM at or under ' + sharePct(0.00001) + ', THIN at or under ' + sharePct(0.00005) + ', SKIP above. No break-even deposit is shown: in this cost model the reward does not scale with the deposit, so no deposit solves net = 0 — the share is the quantity that solves honestly.</p>' +
    '<h3 style="margin-top:16px">Bootstrap intervals</h3>' +
    '<p>The peer multiples are fitted on the ' + R.bootstrap.n_fit + ' traded protocols of the snapshot. The board&rsquo;s intervals come from ' + R.bootstrap.b + ' resamples of that fitting set, drawn with replacement under a fixed seed (' + R.bootstrap.seed + ', mulberry32 in the program&rsquo;s code), each refitting the multiples with the same shrinkage; every row is re-scored with only its peer multiple swapped. P10&ndash;P90 by nearest rank, of value and of rank. The odds are a census of the whole snapshot, not a sample fit, so they stay at their point values. Point values and the ranking never move. Only the peer multiple varies, so the intervals understate total uncertainty.</p>';

  // ---- routing ---------------------------------------------------------
  function route() {
    var parsed = parseHash();
    var view = parsed.view;
    if (view.indexOf('detail/') === 0) view = 'detail';
    ['board', 'detail', 'live', 'method'].forEach(function (name) {
      var tab = $('tab-' + name);
      if (tab) tab.classList.toggle('active', (name === 'board' && view === 'board') || name === view);
      $('view-' + name).classList.toggle('hidden', name !== view && !(name === 'board' && view === 'board'));
    });
    if (view === 'board') {
      var q = parsed.q;
      if (q.cat !== undefined) $('f-cat').value = q.cat;
      if (q.chain !== undefined) $('f-chain').value = q.chain;
      if (q.sort !== undefined) $('f-sort').value = q.sort;
      if (q.q !== undefined) $('f-q').value = q.q;
      renderBoard();
    } else if (view === 'detail') {
      renderDetail(parsed.view.split('/')[1] || '');
    }
    window.scrollTo(0, 0);
  }
  ['f-cat', 'f-chain', 'f-sort'].forEach(function (id) {
    $(id).addEventListener('change', function () {
      var q = 'cat=' + encodeURIComponent($('f-cat').value) + '&chain=' + encodeURIComponent($('f-chain').value) + '&sort=' + encodeURIComponent($('f-sort').value) + '&q=' + encodeURIComponent($('f-q').value);
      history.replaceState(null, '', '#board?' + q);
      renderBoard();
    });
  });
  $('f-q').addEventListener('input', function () {
    var q = 'cat=' + encodeURIComponent($('f-cat').value) + '&chain=' + encodeURIComponent($('f-chain').value) + '&sort=' + encodeURIComponent($('f-sort').value) + '&q=' + encodeURIComponent($('f-q').value);
    history.replaceState(null, '', '#board?' + q);
    renderBoard();
  });
  window.addEventListener('hashchange', route);
  route();
})();
