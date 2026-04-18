(function () {
    'use strict';

    var API = 'https://fapi.binance.com';
    var params = window.DASHBOARD_PARAMS || {};
    var TOP_N = params.topN || 10;
    var REFRESH_MS = (params.refreshSec || 60) * 1000;
    var QUOTE = params.quote || 'USDT';

    var state = {
        rows: [],
        sortKey: 'oi1h',
        sortDir: 'desc',
        favorites: loadFavorites()
    };

    function loadFavorites() {
        try {
            return new Set(JSON.parse(localStorage.getItem('dashFavs') || '[]'));
        } catch (e) {
            return new Set();
        }
    }

    function saveFavorites() {
        localStorage.setItem('dashFavs', JSON.stringify(Array.from(state.favorites)));
    }

    function fetchJSON(path) {
        return fetch(API + path).then(function (r) {
            if (!r.ok) throw new Error('HTTP ' + r.status);
            return r.json();
        });
    }

    function topSymbolsByVolume(n) {
        return fetchJSON('/fapi/v1/ticker/24hr').then(function (tickers) {
            return tickers
                .filter(function (t) {
                    return t.symbol.endsWith(QUOTE) && !t.symbol.includes('_');
                })
                .sort(function (a, b) {
                    return parseFloat(b.quoteVolume) - parseFloat(a.quoteVolume);
                })
                .slice(0, n);
        });
    }

    function pct(now, then) {
        if (now == null || then == null || !isFinite(now) || !isFinite(then) || then === 0) return null;
        return ((now - then) / then) * 100;
    }

    function buildRow(ticker) {
        var symbol = ticker.symbol;
        var klinesP = fetchJSON('/fapi/v1/klines?symbol=' + symbol + '&interval=1h&limit=25');
        var oiP = fetchJSON('/futures/data/openInterestHist?symbol=' + symbol + '&period=1h&limit=25');

        return Promise.all([klinesP, oiP]).then(function (res) {
            var klines = res[0];
            var oiHist = res[1];

            var closes = klines.map(function (k) { return parseFloat(k[4]); });
            var pNow = closes[closes.length - 1];
            var p1 = closes[closes.length - 2];
            var p4 = closes[closes.length - 5];
            var p24 = closes[0];

            var oi = oiHist.map(function (o) { return parseFloat(o.sumOpenInterest); });
            var oiNow = oi[oi.length - 1];
            var oi1 = oi[oi.length - 2];
            var oi4 = oi[oi.length - 5];
            var oi24 = oi[0];

            return {
                symbol: symbol,
                price: pNow,
                p1h: pct(pNow, p1),
                p4h: pct(pNow, p4),
                p24h: pct(pNow, p24),
                oi1h: pct(oiNow, oi1),
                oi4h: pct(oiNow, oi4),
                oi24h: pct(oiNow, oi24)
            };
        }).catch(function (e) {
            return { symbol: symbol, error: e.message };
        });
    }

    function colorStyle(v) {
        if (v == null || !isFinite(v)) return '';
        var clamped = Math.max(-15, Math.min(15, v));
        var alpha = Math.abs(clamped) / 15;
        if (clamped >= 0) {
            return 'background-color: rgba(22, 163, 74, ' + alpha.toFixed(3) + ')';
        }
        return 'background-color: rgba(220, 38, 38, ' + alpha.toFixed(3) + ')';
    }

    function fmtPct(v) {
        if (v == null || !isFinite(v)) return '—';
        var s = v >= 0 ? '+' : '';
        return s + v.toFixed(2) + '%';
    }

    function fmtPrice(v) {
        if (v == null || !isFinite(v)) return '—';
        var digits = v >= 1000 ? 2 : v >= 1 ? 4 : 6;
        return '$' + v.toLocaleString(undefined, {
            minimumFractionDigits: 2,
            maximumFractionDigits: digits
        });
    }

    function escape(s) {
        return String(s).replace(/[&<>"']/g, function (c) {
            return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
        });
    }

    function sortedRows() {
        var rows = state.rows.slice();
        var key = state.sortKey;
        var dir = state.sortDir === 'asc' ? 1 : -1;
        rows.sort(function (a, b) {
            var af = state.favorites.has(a.symbol) ? 1 : 0;
            var bf = state.favorites.has(b.symbol) ? 1 : 0;
            if (af !== bf) return bf - af;
            var av = a[key], bv = b[key];
            var aN = typeof av === 'number' && isFinite(av);
            var bN = typeof bv === 'number' && isFinite(bv);
            if (!aN && !bN) return 0;
            if (!aN) return 1;
            if (!bN) return -1;
            return (av - bv) * dir;
        });
        return rows;
    }

    function render() {
        var tbody = document.getElementById('dash-tbody');
        if (!tbody) return;
        var rows = sortedRows();
        if (!rows.length) {
            tbody.innerHTML = '<tr><td colspan="10" class="dash-loading">加载中…</td></tr>';
            return;
        }
        var html = rows.map(function (r, i) {
            if (r.error) {
                return '<tr><td class="dash-fav" data-sym="' + escape(r.symbol) + '">★</td>' +
                    '<td>' + (i + 1) + '</td>' +
                    '<td class="dash-sym">' + escape(r.symbol) + '</td>' +
                    '<td colspan="7" class="dash-err">' + escape(r.error) + '</td></tr>';
            }
            var fav = state.favorites.has(r.symbol);
            return '<tr>' +
                '<td class="dash-fav ' + (fav ? 'on' : '') + '" data-sym="' + escape(r.symbol) + '">★</td>' +
                '<td>' + (i + 1) + '</td>' +
                '<td class="dash-sym">' + escape(r.symbol) + '</td>' +
                '<td class="dash-num">' + fmtPrice(r.price) + '</td>' +
                '<td class="dash-num" style="' + colorStyle(r.p1h) + '">' + fmtPct(r.p1h) + '</td>' +
                '<td class="dash-num" style="' + colorStyle(r.p4h) + '">' + fmtPct(r.p4h) + '</td>' +
                '<td class="dash-num" style="' + colorStyle(r.p24h) + '">' + fmtPct(r.p24h) + '</td>' +
                '<td class="dash-num" style="' + colorStyle(r.oi1h) + '">' + fmtPct(r.oi1h) + '</td>' +
                '<td class="dash-num" style="' + colorStyle(r.oi4h) + '">' + fmtPct(r.oi4h) + '</td>' +
                '<td class="dash-num" style="' + colorStyle(r.oi24h) + '">' + fmtPct(r.oi24h) + '</td>' +
                '</tr>';
        }).join('');
        tbody.innerHTML = html;

        var headers = document.querySelectorAll('#dash-table th[data-key]');
        for (var i = 0; i < headers.length; i++) {
            headers[i].classList.remove('sort-asc', 'sort-desc');
            if (headers[i].dataset.key === state.sortKey) {
                headers[i].classList.add(state.sortDir === 'asc' ? 'sort-asc' : 'sort-desc');
            }
        }
        var ts = document.getElementById('dash-updated');
        if (ts) ts.textContent = new Date().toLocaleTimeString();
    }

    function refresh() {
        var status = document.getElementById('dash-status');
        if (status) status.textContent = '加载中…';
        return topSymbolsByVolume(TOP_N).then(function (tickers) {
            return Promise.all(tickers.map(buildRow));
        }).then(function (rows) {
            state.rows = rows;
            render();
            if (status) status.textContent = '';
        }).catch(function (e) {
            if (status) status.textContent = '错误: ' + e.message;
        });
    }

    function bind() {
        var headers = document.querySelectorAll('#dash-table th[data-key]');
        for (var i = 0; i < headers.length; i++) {
            (function (th) {
                th.addEventListener('click', function () {
                    var k = th.dataset.key;
                    if (state.sortKey === k) {
                        state.sortDir = state.sortDir === 'asc' ? 'desc' : 'asc';
                    } else {
                        state.sortKey = k;
                        state.sortDir = 'desc';
                    }
                    render();
                });
            })(headers[i]);
        }

        var tbody = document.getElementById('dash-tbody');
        if (tbody) {
            tbody.addEventListener('click', function (e) {
                var t = e.target;
                if (t && t.classList.contains('dash-fav')) {
                    var sym = t.dataset.sym;
                    if (!sym) return;
                    if (state.favorites.has(sym)) state.favorites.delete(sym);
                    else state.favorites.add(sym);
                    saveFavorites();
                    render();
                }
            });
        }

        var btn = document.getElementById('dash-refresh');
        if (btn) btn.addEventListener('click', refresh);
    }

    function init() {
        if (!document.getElementById('dash-table')) return;
        bind();
        refresh();
        setInterval(refresh, REFRESH_MS);
    }

    if (document.readyState === 'loading') {
        document.addEventListener('DOMContentLoaded', init);
    } else {
        init();
    }
})();
