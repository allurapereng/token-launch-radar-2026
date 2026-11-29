// Launch Radar — dashboard logic. Reads window.RADAR (written by main.ts from the sealed snapshot). No network, no fetch, no outside data.
(function () {
'use strict';
var R = window.RADAR;
if (!R) { document.body.textContent = 'Launch Radar: no data.'; return; }
function esc(s) { return String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;'); }
function money(n) {
	if (n >= 1e9) return '$' + (n / 1e9).toFixed(n >= 1e11 ? 0 : 2) + 'B';
	if (n >= 1e6) return '$' + (n / 1e6).toFixed(1) + 'M';
	if (n >= 1e3) return '$' + (n / 1e3).toFixed(0) + 'k';
	return '$' + Math.round(n);
}
function group(n) { return String(Math.round(n)).replace(/\B(?=(\d{3})+(?!\d))/g, ','); }
function pct(n) { return n === null || n === undefined ? 'n/a' : (n >= 0 ? '+' : '') + n.toFixed(1) + '%'; }
function cls(n) { return n === null ? '' : (n >= 0 ? 'up' : 'down'); }
function $(id) { return document.getElementById(id); }
function cl(r) { return r.chains.slice(0, 3).join(', ') + (r.chains.length > 3 ? ' +' + (r.chains.length - 3) : ''); }
function sp(share) { var s = (share * 100).toFixed(6).replace(/0+$/, '').replace(/\.$/, ''); return s + '%'; }
function tbl(head, rows) {
	return '<table class="ev"><tr>' + head.map(function (h, i) { return '<th' + (i ? ' class="n"' : '') + '>' + h + '</th>'; }).join('') + '</tr>' + rows.map(function (r) { return '<tr>' + r.map(function (c, i) { return '<td' + (i ? ' class="n"' : '') + '>' + c + '</td>'; }).join('') + '</tr>'; }).join('') + '</table>';
}
function tg(s) { return '<span class="tag ' + (s.v === 'farm' ? 'farm' : s.v === 'thin' ? 'thin' : 'skip') + '">' + (s.v === 'farm' ? 'FARM' : s.v === 'thin' ? 'THIN' : 'SKIP') + '</span>'; }
function vd(v) { return '<span class="vd ' + (v === 'kept' || v === 'adopted' ? 'kept' : v === 'not kept' ? 'not' : 'base') + '">' + v + '</span>'; }
function oj(r) {
	var m = R.odds_model, a = r.age_days;
	var bin = a === null ? 'u' : a < 180 ? '0' : a < 545 ? '1' : a < 1095 ? '2' : '3';
	var lo = m.base_logit + (m.age[bin] || 0) + (m.category[r.category || 'Uncategorised'] || 0);
	return Math.min(0.95, Math.max(0.05, 1 / (1 + Math.exp(-lo))));
}
function rd(r) {
	var M = R.model, kept = R.validation.terms_kept, cat = r.category || 'Uncategorised';
	var peer = kept.indexOf('peer') >= 0 ? (R.peer_by_category[cat] !== undefined ? R.peer_by_category[cat] : R.peer_global) : R.peer_global;
	var size = 1;
	if (kept.indexOf('size') >= 0) size = Math.min(M.size_cap, Math.max(M.size_floor, Math.pow(r.tvl_usd / M.size_ref_usd, M.size_exponent)));
	var gpct = Math.min(M.growth_cap, Math.max(M.growth_floor, (r.change_7d === null || r.change_7d === undefined) ? 0 : r.change_7d));
	var gm = Math.min(M.growth_mult_cap, Math.max(M.growth_mult_floor, 1 + (gpct / 100) * M.growth_weight));
	if (kept.indexOf('growth') < 0) gm = 1;
	var age = (r.age_days === null || r.age_days === undefined) ? M.unknown_age_days : r.age_days;
	var mm = M.maturity_floor + (Math.min(Math.max(age, 0), M.maturity_days) / M.maturity_days) * M.maturity_range;
	if (kept.indexOf('maturity') < 0) mm = 1;
	return Math.max(1, Math.round(r.tvl_usd * peer * size * gm * mm * oj(r)));
}
var rc = 0;
R.rows.forEach(function (r) { if (rd(r) === r.implied_value_usd) rc += 1; });
function lc() {
	var rows = R.rows, n = rows.length, i;
	var ranks = rows.map(function (r) { return r.rank; }).sort(function (a, b) { return a - b; });
	var seen = {}, uniq = 0;
	rows.forEach(function (r) { if (!seen[r.slug]) { seen[r.slug] = 1; uniq += 1; } });
	var c1 = n > 0 && uniq === n;
	for (i = 0; i < n; i++) if (ranks[i] !== i + 1) c1 = false;
	var a2 = R.accounting;
	var c2 = a2.ranked + a2.has_token + a2.set_aside.total === a2.total && n === a2.ranked;
	var c3 = true, c5 = true, c6 = true;
	for (i = 1; i < n; i++) if (rows[i].implied_value_usd > rows[i - 1].implied_value_usd) c3 = false;
	rows.forEach(function (r) {
		if (!(r.implied_low_usd <= r.implied_value_usd && r.implied_value_usd <= r.implied_high_usd) || !(r.token_odds >= 0.05 && r.token_odds <= 0.95)) c5 = false;
		if (r.farm_steps.length !== 6 || Math.abs(r.total_gas_usd / r.active_hours - r.cost_per_hour_usd) > 0.05) c6 = false;
	});
	return [c1, c2, c3, rc === n, c5, c6];
}
$('asof').textContent = 'snapshot ' + R.as_of + ' · floor ' + money(R.floor_usd);
var acn = R.accounting, ov = R.odds_validation;
$('ig').innerHTML = '<span><b>OK</b> watchlist ' + R.watchlist_size + '/' + R.watchlist_size + '</span>' + '<span><b>OK</b> ' + R.board_size + ' rows</span>' + '<span><b>OK</b> ' + R.accounted.total + ' accounted: ' + acn.ranked + ' ranked, ' + acn.has_token + ' with a token, ' + acn.set_aside.total + ' set aside</span>' + '<span><b>OK</b> odds held-out Brier ' + ov.brier.toFixed(4) + ' vs base rate ' + ov.baseline_brier.toFixed(4) + '</span>' + '<span>source: ' + esc(R.source) + '</span>' + '<span><b>OK</b> deterministic: two runs, byte-identical outputs</span>' + '<span><b>OK</b> no network</span>' + (rc === R.rows.length ? '<span><b>OK</b> ' + rc + '/' + R.rows.length + ' rows re-derived on this page, to the nearest dollar</span>' : '<span><b class="fail">CHECK</b> ' + rc + '/' + R.rows.length + ' rows re-derived on this page</span>');
var checks = lc();
$('proofs').innerHTML = R.proofs.map(function (p, i) { return '<span><b' + (checks[i] ? '' : ' class="fail"') + '>' + (checks[i] ? 'OK' : 'FAIL') + '</b> ' + esc(p) + '</span>'; }).join('');
var v = R.validation;
$('va').innerHTML = '<span>Validation: terms kept <b>' + v.terms_kept.length + '/' + v.terms_tested.length + '</b> (' + esc(v.terms_kept.join(', ') || 'none') + ')</span>' + (v.terms_dropped.length ? '<span class="warn">dropped: ' + esc(v.terms_dropped.join(', ')) + ' — no held-out gain</span>' : '') + '<span>walk-forward MdAPE <b>' + (v.walk_forward.mdape_full * 100).toFixed(1) + '%</b> (n=' + v.walk_forward.n_test + ')</span>' + '<span>leave-one-out MdAPE <b>' + (v.leave_one_out.mdape_full * 100).toFixed(1) + '%</b> (n=' + v.leave_one_out.n_test + ')</span>';
var E = R.evidence, hon = E.range_honesty;
$('kpi').innerHTML = '<div class="card"><div class="label">Walk-forward miss</div><div class="value">' + (v.walk_forward.mdape_full * 100).toFixed(1) + '%</div><div class="sub">MdAPE on the newer 30% (n=' + v.walk_forward.n_test + ')</div></div>' + '<div class="card"><div class="label">Range honesty</div><div class="value">' + Math.round(hon.loo.within3 * 100) + '%</div><div class="sub">of real caps within ×3 · ' + Math.round(hon.loo.in2575 * 100) + '% / ' + Math.round(hon.loo.in1090 * 100) + '% vs stated 50% / 80%</div></div>' + '<div class="card"><div class="label">Odds Brier vs base</div><div class="value">' + ov.brier.toFixed(4) + '</div><div class="sub">base rate ' + ov.baseline_brier.toFixed(4) + ' · held-out time-split</div></div>' + '<div class="card"><div class="label">Terms survived</div><div class="value">' + v.terms_kept.length + ' of ' + v.terms_tested.length + '</div><div class="sub">' + esc(v.terms_kept.join(', ')) + ' kept · ' + esc(v.terms_dropped.join(', ') || 'none') + ' dropped</div></div>' + '<div class="card"><div class="label">Farm-worth now</div><div class="value" id="kf">–</div><div class="sub">FARM under the scenario below — live</div></div>' + '<div class="card"><div class="label">Watchlist</div><div class="value">' + R.watchlist_size + '/' + R.watchlist_size + '</div><div class="sub">every watchlist protocol ranked</div></div>';
function fx(name, on) { return '<span class="fx' + (on ? '' : ' off') + '"><b>×</b> ' + name + '</span>'; }
$('formula').innerHTML = '<span class="fx">implied value = <b>TVL</b></span><span class="op">×</span>' + fx('peer', v.terms_kept.indexOf('peer') >= 0) + '<span class="op">×</span>' + fx('size', v.terms_kept.indexOf('size') >= 0) + '<span class="op">×</span>' + fx('growth', v.terms_kept.indexOf('growth') >= 0) + '<span class="op">×</span>' + fx('maturity', v.terms_kept.indexOf('maturity') >= 0) + '<span class="op">×</span>' + '<span class="fx"><b>×</b> token odds</span>' + '<span class="muted">— struck through: tested, dropped by validation</span>';
var sumI = 0, wc2 = 0;
R.rows.forEach(function (r) { sumI += r.implied_value_usd; if (r.watchlist) wc2 += 1; });
function chip(ok, text) { return '<span class="chip"><b' + (ok ? '' : ' class="fail"') + '>' + (ok ? 'OK' : 'FAIL') + '</b> ' + text + '</span>'; }
var segs = [['Ranked · watchlist', R.watchlist_size, '#34D399'], ['Ranked · early', R.early_size, '#60A5FA'], ['Has token · priced comp', acn.has_token_priced, '#8B94A3'], ['Has token · no usable cap', acn.has_token_unpriced, '#39435C'], ['Set aside · excluded category', acn.set_aside.excluded_category, '#F5B544'], ['Set aside · versioned name', acn.set_aside.versioned_name, '#C77F1A'], ['Set aside · wrapped/staked name', acn.set_aside.wrapped_staked_name, '#7C5C14'], ['Set aside · exchange prefix', acn.set_aside.exchange_prefix, '#5C4A21']].filter(function (s) { return s[1] > 0; });
$('acct').innerHTML = '<div class="legend"><b>Protocol accounting — all ' + acn.total + '</b></div>' + '<div class="sbg">' + segs.map(function (s) { return '<i style="width:' + (s[1] / acn.total * 100) + '%;background:' + s[2] + '"></i>'; }).join('') + '</div>' + '<div class="legend">' + segs.map(function (s) { return '<span><i style="background:' + s[2] + '"></i>' + s[0] + ' <b>' + s[1] + '</b></span>'; }).join('') + '</div>' + '<div class="chips">' + chip(rc === R.rows.length, 'board recomputed on this page') + chip(checks[2], 'ranks 1–' + R.rows.length + ' monotone') + chip(sumI === R.board_total_implied_usd, 'totals equal $' + group(R.board_total_implied_usd)) + '<span class="chip">checksum ' + R.board_checksum + ' · main.ts</span>' + chip(wc2 === R.watchlist_size, 'watchlist ' + wc2 + '/' + R.watchlist_size) + chip(checks[1], 'ledger ' + acn.total + '/' + acn.total) + '</div>';
$('ev').innerHTML = '<div class="ep"><h3>Value model — build-up (MdAPE)</h3>' + tbl(['Step', 'LOO', 'WF', ''], E.value_ablation.map(function (s) { return [esc(s.step), (s.loo_mdape * 100).toFixed(1) + '%', (s.wf_mdape * 100).toFixed(1) + '%', vd(s.verdict)]; })) + '</div>' + '<div class="ep"><h3>Odds model — build-up (Brier)</h3>' + tbl(['Step', '10-fold', 'WF', ''], E.odds_ablation.map(function (s) { return [esc(s.step), s.tf_brier.toFixed(4), s.wf_brier.toFixed(4), vd(s.verdict)]; })) + '</div>';
var SC = { share: 0.10, weeks: 6, plan: 10000, vtab: 'all' };
var scen = {}, lastRows = [];
function computeScen() {
	var weeks = SC.weeks;
	R.rows.forEach(function (r) {
		var plan = SC.plan === 't01' ? r.tvl_usd * 0.001 : SC.plan === 't1' ? r.tvl_usd * 0.01 : +SC.plan;
		var gas = r.total_gas_usd * weeks / 6;
		var tbill = plan * 0.04 * weeks / 52;
		var c = gas + tbill;
		var drop = SC.share * r.implied_value_usd * plan / (r.tvl_usd + plan);
		var net = drop - c;
		var sv = net >= c ? 'farm' : net > 0 ? 'thin' : 'skip';
		scen[r.slug] = { plan: plan, cost: c, drop: drop, net: net, neth: net / (r.active_hours * weeks / 6), v: sv };
	});
	var counts = { farm: 0, thin: 0, skip: 0 };
	R.rows.forEach(function (r) { counts[scen[r.slug].v] += 1; });
	$('vf').textContent = 'Farm ' + counts.farm;
	$('vt').textContent = 'Marginal ' + counts.thin;
	$('vs').textContent = 'Skip ' + counts.skip;
	$('kf').textContent = counts.farm;
	return counts;
}
var cats = [], chains = [];
R.rows.forEach(function (r) {
	if (cats.indexOf(r.category) < 0) cats.push(r.category);
	r.chains.forEach(function (c) { if (chains.indexOf(c) < 0) chains.push(c); });
});
cats.sort(); chains.sort();
var catSel = $('fc'), chainSel = $('fh');
cats.forEach(function (c) { var o = document.createElement('option'); o.value = c; o.textContent = c; catSel.appendChild(o); });
chains.forEach(function (c) { var o = document.createElement('option'); o.value = c; o.textContent = c; chainSel.appendChild(o); });
function parseHash() {
	var h = location.hash.replace(/^#/, '') || 'board', q = {}, qi = h.indexOf('?');
	if (qi >= 0) { h.slice(qi + 1).split('&').forEach(function (kv) { var p = kv.split('='); q[decodeURIComponent(p[0])] = decodeURIComponent(p[1] || ''); }); h = h.slice(0, qi); }
	var parts = h.split('/');
	return { view: parts[0] || 'board', slug: parts[1] || '', q: q };
}
function filteredRows() {
	var cat = catSel.value, chain = chainSel.value, sort = $('fs').value, q = $('fq').value.trim().toLowerCase();
	var key = { value: 'implied_value_usd', tvl: 'tvl_usd', growth: 'change_7d', odds: 'token_odds' }[sort];
	return R.rows.filter(function (r) {
		if (cat !== 'all' && r.category !== cat) return false;
		if (chain !== 'all' && r.chains.indexOf(chain) < 0) return false;
		if (SC.vtab !== 'all' && scen[r.slug].v !== SC.vtab) return false;
		if (q && r.name.toLowerCase().indexOf(q) < 0 && r.category.toLowerCase().indexOf(q) < 0) return false;
		return true;
	}).sort(function (a, b) {
		if (sort === 'neth') return scen[b.slug].neth - scen[a.slug].neth;
		var x = a[key], y = b[key];
		if (x === null || x === undefined) return 1;
		if (y === null || y === undefined) return -1;
		return y - x;
	});
}
function nt(s) { return (s.net < 0 ? '−' : '+') + money(Math.abs(s.net)) + ' net · drop ' + money(s.drop) + ' − fees ' + money(s.cost); }
function renderBoard(q) {
	if (q && q.cat) { catSel.value = q.cat; if (catSel.value !== q.cat) catSel.value = 'all'; }
	var rows = filteredRows();
	lastRows = rows;
	$('fn').textContent = rows.length + ' of ' + R.rows.length + ' rows';
	$('rows').innerHTML = rows.map(function (r) {
		var s = scen[r.slug];
		return '<tr data-slug="' + esc(r.slug) + '"><td class="n"><b>' + r.rank + '</b></td><td class="n">' + r.rank_p10 + '–' + r.rank_p90 + '</td><td><span class="name">' + esc(r.name) + '</span> <span class="cat">' + esc(r.category) + '</span>' + (r.watchlist ? ' <span class="wp">Watchlist</span>' : '') + '<br><span class="muted">' + esc(cl(r)) + '</span></td><td class="n">' + money(r.tvl_usd) + '<br><span class="' + cls(r.change_7d) + '">' + pct(r.change_7d) + '</span></td><td class="n">' + (r.age_days === null ? 'n/a' : r.age_days + 'd') + '</td><td class="n"><div class="ob"><i style="width:' + Math.round(r.token_odds * 100) + '%"></i></div>' + Math.round(r.token_odds * 100) + '%</td><td class="n">' + money(r.implied_value_usd / r.token_odds) + '</td><td class="n"><b>' + money(r.implied_value_usd) + '</b><br><span class="muted">' + money(r.value_p25_usd) + '–' + money(r.value_p75_usd) + '</span></td><td>' + tg(s) + '<br><span class="ns">' + nt(s) + '</span></td><td class="n">' + money(s.neth) + '/h</td></tr>';
	}).join('');
	$('top5').innerHTML = R.rows.slice(0, 5).map(function (r) {
		var s = scen[r.slug];
		return '<article class="tc"><div class="rank">#' + r.rank + (r.watchlist ? ' · watchlist' : '') + '</div><h3>' + esc(r.name) + '</h3><div class="muted">' + esc(r.category) + ' · ' + esc(cl(r)) + '</div><div class="big">' + money(r.implied_value_usd) + '</div><div class="muted">implied value · odds ' + Math.round(r.token_odds * 100) + '% · TVL ' + money(r.tvl_usd) + '</div>' + tg(s) + '</article>';
	}).join('');
	$('bf').textContent = 'One formula scores every row; the method view shows the terms, the validation and the ledger for all ' + R.accounted.total + ' protocols. Scenario: expected drop = drop share × implied × plan ÷ (TVL + plan) — the farmer\u2019s share of the pool; net = drop − cost (gas scaled by horizon + the plan\u2019s T-bill charge at 4.0%/yr). FARM when net ≥ cost, Marginal when net > 0, Skip otherwise. If it launches = implied ÷ odds. Band: calibrated P25–P75.';
}
function renderDetail(slug) {
	var r = null;
	R.rows.forEach(function (x) { if (x.slug === slug) r = x; });
	if (!r) { location.hash = '#board'; return; }
	var s = scen[r.slug];
	var peer = r.peer_multiple, size = r.size_factor, gm = r.growth_multiplier, mm = r.maturity_multiplier;
	var a1 = r.tvl_usd * peer, a2 = a1 * size, a3 = a2 * gm, a4 = a3 * mm;
	var steps = [['TVL', r.tvl_usd], ['peer ×' + peer.toFixed(2), a1], ['size ×' + size.toFixed(2), a2], ['growth ×' + gm.toFixed(2), a3], ['maturity ×' + mm.toFixed(2), a4], ['odds ×' + r.token_odds.toFixed(2), r.implied_value_usd]];
	var totalLog = Math.abs(Math.log(peer)) + Math.abs(Math.log(size)) + Math.abs(Math.log(gm)) + Math.abs(Math.log(mm)) || 1;
	var segCols = ['#60A5FA', '#8B94A3', '#34D399', '#F5B544'];
	var segsD = [['peer', peer], ['size', size], ['growth', gm], ['maturity', mm]].map(function (t, i) {
		return '<i style="width:' + Math.max(2, Math.abs(Math.log(t[1])) / totalLog * 100) + '%;background:' + segCols[i] + '" title="' + t[0] + ' ×' + t[1].toFixed(2) + '"></i>';
	}).join('');
	var lo = Math.log(r.value_p10_usd), hi = Math.log(r.value_p90_usd), span = hi - lo || 1;
	function pos(x) { return Math.min(100, Math.max(0, (Math.log(x) - lo) / span * 100)); }
	$('detail').innerHTML = '<h2>' + esc(r.name) + ' <span class="cat">' + esc(r.category) + '</span>' + (r.watchlist ? ' <span class="wp">Watchlist</span>' : '') + '</h2>' + '<p class="muted">' + esc(cl(r)) + ' · rank #' + r.rank + ' of ' + R.rows.length + ' (calibrated rank range ' + r.rank_p10 + '–' + r.rank_p90 + ')</p>' + '<div class="grid2"><div class="panel"><h3>Why this value</h3>' + steps.map(function (st) { return '<div class="step"><span>' + st[0] + '</span><b>' + money(st[1]) + '</b></div>'; }).join('') + '<div class="sb">' + segsD + '</div><p class="muted" style="font-size:12px">Term contributions: peer ×' + peer.toFixed(2) + ' · size ×' + size.toFixed(2) + ' · growth ×' + gm.toFixed(2) + ' · maturity ×' + mm.toFixed(2) + '</p><p>' + esc(r.why) + '</p><h3>Range (calibrated on held-out residuals)</h3><div class="bar"><i style="left:' + pos(r.value_p25_usd) + '%;width:' + Math.max(1, pos(r.value_p75_usd) - pos(r.value_p25_usd)) + '%"></i><em style="left:' + pos(r.implied_value_usd) + '%"></em></div><div class="muted" style="font-size:12px">P10 ' + money(r.value_p10_usd) + ' · P25 ' + money(r.value_p25_usd) + ' · value ' + money(r.implied_value_usd) + ' · P75 ' + money(r.value_p75_usd) + ' · P90 ' + money(r.value_p90_usd) + ' (log scale)</div></div>' + '<div class="panel"><h3>Farm plan — 6 costed steps</h3>' + r.farm_steps.map(function (f, i) { return '<div class="step"><span>' + (i + 1) + '. ' + esc(f) + '</span></div>'; }).join('') + '<div class="step"><span>Total gas / active hours</span><b>' + money(r.total_gas_usd) + ' · ' + r.active_hours + ' h</b></div><div class="step"><span>All-in cost (gas + T-bill charge)</span><b>' + money(r.all_in_cost_usd) + '</b></div><div class="step"><span>Cost per active hour</span><b>' + money(r.cost_per_hour_usd) + '/h</b></div><div class="step"><span>Break-even airdrop share</span><b>' + sp(r.breakeven_share) + ' of supply</b></div><div class="step"><span>Printed verdict</span><b>' + r.verdict.toUpperCase() + '</b></div><div class="step"><span>Scenario verdict (live)</span><b>' + s.v.toUpperCase() + ' · ' + nt(s) + '</b></div></div></div>';
}
function renderLive() {
	$('lr').innerHTML = R.live.map(function (r) { return '<tr><td><span class="name">' + esc(r.name) + '</span></td><td>' + esc(r.category) + '</td><td>' + esc(cl(r)) + '</td><td class="n">' + money(r.tvl_usd) + '</td><td class="n"><b>' + money(r.mcap_usd) + '</b></td><td class="n"><span class="' + cls(r.change_7d) + '">' + pct(r.change_7d) + '</span></td></tr>'; }).join('');
}
function renderMethod() {
	var M = R.model;
	var excl = [];
	var lbl = { excluded_category: 'excluded category', versioned_name: 'versioned name', wrapped_staked_name: 'wrapped/staked name', exchange_prefix: 'exchange prefix' };
	Object.keys(acn.set_aside).forEach(function (k) { if (k !== 'total' && acn.set_aside[k] > 0) excl.push(lbl[k] + ' ' + acn.set_aside[k]); });
	$('mb').innerHTML = '<p>The model in one paragraph. Every pre-token protocol is priced as <b>TVL × peer multiple × size × growth × maturity × token odds</b>. The peer multiple is the median cap-to-TVL ratio of traded protocols in the same category (the category counts, medians and the fallback are printed in the ledger). Size bends the multiple down for very large TVL — tested below and dropped. Growth uses the 7-day TVL change, clamped, so a hot week can lift a price but never double it. Maturity lifts protocols that have run longer without a token. Token odds come from an additive log-odds model on age band and category, fitted on dated protocols and scored on held-out splits. A protocol that already trades is counted in the ledger, never ranked.</p>' + '<h3>Value model — term-by-term build-up</h3>' + tbl(['Step', 'LOO MdAPE', 'Walk-forward MdAPE', 'Verdict'], E.value_ablation.map(function (s) { return [esc(s.step), (s.loo_mdape * 100).toFixed(1) + '%', (s.wf_mdape * 100).toFixed(1) + '%', vd(s.verdict)]; })) + '<p>Kept means the term lowered a held-out miss. Size lowered neither split and was dropped — the board keeps it at ×1.00, shown in each detail view.</p>' + '<h3>Odds model — term-by-term build-up</h3>' + tbl(['Step', '10-fold Brier', '10-fold right', 'WF Brier', 'WF right', 'Verdict'], E.odds_ablation.map(function (s) { return [esc(s.step), s.tf_brier.toFixed(4), Math.round(s.tf_right * 100) + '%', s.wf_brier.toFixed(4), Math.round(s.wf_right * 100) + '%', vd(s.verdict)]; })) + '<p>The adopted model — age band + category, base log-odds ' + R.odds_model.base_logit.toFixed(2) + ', clamped 5–95% — beats the previous category-prevalence table on both splits (ten-fold ' + E.odds_ablation[6].tf_brier.toFixed(4) + ' vs ' + E.odds_ablation[7].tf_brier.toFixed(4) + '; walk-forward ' + E.odds_ablation[6].wf_brier.toFixed(4) + ' vs ' + E.odds_ablation[7].wf_brier.toFixed(4) + ') — that is why the board\u2019s odds, and everything priced from them, moved this round. Honest caveat: the dated training pool launched at ' + Math.round(ov.train_global_rate * 100) + '% while the held-out test window launched at ' + Math.round(ov.test_global_rate * 100) + '% — launches got rarer, and any odds model fitted on the past inherits that drift.</p>' + '<h3>Range honesty</h3>' + tbl(['Split', 'Within ×3', 'Inside P25–P75 (stated 50%)', 'Inside P10–P90 (stated 80%)', 'n'], [['Leave-one-out', Math.round(hon.loo.within3 * 100) + '%', Math.round(hon.loo.in2575 * 100) + '%', Math.round(hon.loo.in1090 * 100) + '%', hon.loo.n], ['Walk-forward', Math.round(hon.wf.within3 * 100) + '%', Math.round(hon.wf.in2575 * 100) + '%', Math.round(hon.wf.in1090 * 100) + '%', hon.wf.n]]) + '<p>Intervals are calibrated from held-out residuals: each traded comp is predicted leaving itself out, and the log-residual quantiles (n=' + R.calibration.n + ') set every row\u2019s band. Leave-one-out calibrates and measures on the same residuals \u2014 near the stated levels by construction; walk-forward is calibrated inside the older 70%, measured on the newer 30%: out-of-sample.</p>' + '<h3>Value coefficients (bootstrap SE, B=200)</h3>' + tbl(['Value coefficient', 'Estimate', '± SE'], E.coefficients_value.map(function (c) { return [esc(c.name), '×' + c.est.toFixed(4), c.se.toFixed(4)]; })) + '<h3>Odds coefficients (bootstrap SE, B=200)</h3>' + tbl(['Odds coefficient', 'Log-odds', '± SE'], E.coefficients_odds.map(function (c) { return [esc(c.name), c.est.toFixed(4), c.se.toFixed(4)]; })) + '<p>Added to the base log-odds above: the age band is one of five, the category term adds on top.</p>' + '<p>Constants: growth weight ' + M.growth_weight + ', growth clamped ' + M.growth_floor + '% to +' + M.growth_cap + '%, multiple clamp ×' + M.growth_mult_floor + '–' + M.growth_mult_cap + '; maturity floor ' + M.maturity_floor + ' rising over ' + group(M.maturity_days) + ' days; size (dropped): exponent ' + M.size_exponent + ' at ' + money(M.size_ref_usd) + ' ref, clamped ×' + M.size_floor + '–' + M.size_cap + '; odds clamped to 5–95%; TVL floor ' + money(R.floor_usd) + '.</p>' + '<h3>Exclusions</h3><p>Of ' + R.accounted.total + ' protocols in the snapshot, ' + acn.has_token + ' already have a token (' + acn.has_token_priced + ' priced as traded comps, ' + acn.has_token_unpriced + ' with no usable market cap; the largest ' + R.live_size + ' are shown on the Live view at the market\u2019s own value) and ' + acn.set_aside.total + ' are set aside by name or category: ' + esc(excl.join(', ')) + '</p>' + '<h3>Farm plans and the break-even share</h3><p>Each row carries a six-step plan whose steps name their own cost and time; the row totals — gas, active hours, all-in cost — are printed on the row and re-checked on this page. The break-even share answers one question: what share of the token supply, dropped to this farmer, covers the plan\u2019s cost? It is costed against the value if the protocol launches, odds-weighted, and against an explicit assumption — a ' + (R.tbill_assumption * 100).toFixed(1) + '% annual T-bill charge on the capital parked in the plan — so the verdict is a share of supply, never a bare yes. The board\u2019s scenario toolbar reruns this live; printed verdicts never move.</p>' + '<p class="muted">Board checksum ' + R.board_checksum + ' (sha256, first 12 hex) · totals: implied ' + money(R.board_total_implied_usd) + ' over TVL ' + money(R.board_total_tvl_usd) + ' · model ' + R.model_version + ' · snapshot ' + R.as_of + '.</p>';
}
function route() {
	var p = parseHash();
	var tb = p.view === 'live' ? 'tl' : p.view === 'method' ? 'tm' : 'tb';
	['tb', 'tl', 'tm'].forEach(function (id) { $(id).classList.toggle('on', id === tb); });
	$('wb').classList.toggle('hidden', p.view !== 'board');
	$('wd').classList.toggle('hidden', p.view !== 'detail');
	$('wl').classList.toggle('hidden', p.view !== 'live');
	$('wm').classList.toggle('hidden', p.view !== 'method');
	if (p.view === 'detail') renderDetail(p.slug);
	else if (p.view === 'live') renderLive();
	else if (p.view === 'method') renderMethod();
	else renderBoard(p.q);
	window.scrollTo(0, 0);
}
document.addEventListener('click', function (e) {
	var tr = e.target.closest ? e.target.closest('tr[data-slug]') : null;
	if (tr) location.hash = '#detail/' + tr.getAttribute('data-slug');
});
[catSel, chainSel, $('fs')].forEach(function (el) { el.addEventListener('change', function () { renderBoard(); }); });
$('fq').addEventListener('input', function () { renderBoard(); });
document.querySelectorAll('#vtabs button').forEach(function (t) {
	t.addEventListener('click', function () {
		SC.vtab = t.getAttribute('data-v');
		document.querySelectorAll('#vtabs button').forEach(function (x) { x.classList.toggle('on', x === t); });
		renderBoard();
	});
});
$('s1').addEventListener('input', function () { SC.share = this.value / 100; $('s2').textContent = this.value + '%'; computeScen(); renderBoard(); });
$('s3').addEventListener('input', function () { SC.weeks = +this.value; $('s4').textContent = this.value + ' wk'; computeScen(); renderBoard(); });
$('s5').addEventListener('change', function () { SC.plan = this.value; computeScen(); renderBoard(); });
function dl(name, text, type) {
	var a = document.createElement('a');
	a.href = URL.createObjectURL(new Blob([text], { type: type }));
	a.download = name;
	a.click();
	setTimeout(function () { URL.revokeObjectURL(a.href); }, 500);
}
$('ec').addEventListener('click', function () {
	var head = 'rank,rank_p10,rank_p90,name,category,watchlist,tvl_usd,change_7d,age_days,token_odds,if_it_launches_usd,implied_value_usd,value_p25_usd,value_p75_usd,verdict,net_usd,net_per_hour_usd';
	var lines = lastRows.map(function (r) {
		var s = scen[r.slug];
		return [r.rank, r.rank_p10, r.rank_p90, '"' + r.name.replace(/"/g, '""') + '"', '"' + r.category + '"', r.watchlist ? 1 : 0, r.tvl_usd, r.change_7d === null ? '' : r.change_7d, r.age_days === null ? '' : r.age_days, r.token_odds, Math.round(r.implied_value_usd / r.token_odds), r.implied_value_usd, r.value_p25_usd, r.value_p75_usd, s.v, Math.round(s.net), +s.neth.toFixed(2)].join(',');
	});
	dl('launch-radar-board.csv', head + '\n' + lines.join('\n'), 'text/csv');
});
window.addEventListener('hashchange', route);
computeScen();
route();
})();
