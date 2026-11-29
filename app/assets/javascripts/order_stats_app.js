// Order statistics page (Vue 3): how past orders went per supplier and which
// articles tend to fill their cases. Plain ES5 on purpose (the production
// Uglifier is ES5 only).
//
// Mounted on #order-stats-app (app/views/order_stats/show.html.haml). The JSON
// at data-url (OrderStatsSerializer) has, per supplier, every past order and
// every article with how often its case was filled, partly filled or missed.
// The bucketing into certain / likely / unlikely happens here.
(function () {
  'use strict';

  // fewer orders than this say too little about an article; less over a short period
  function minTimes(months) { return months <= 1 ? 1 : (months <= 3 ? 2 : 3); }
  // Two questions per article: does a case arrive at all (members received some),
  // and was it enough to cover everything wanted (they received all of it)?
  // The groups go by the first; the second is shown beside it.
  var CERTAIN = 0.9;      // a case arrived at least this often: certain
  var LIKELY = 0.5;       // at least this often: likely; anything below is unlikely
  var SHORT = 0.5;        // covered everyone less often than this: worth ordering early
  var HISTORY_MAX = 60;   // most recent orders drawn in the history strip

  var T = {
    title: 'Order statistics',
    back: 'Dashboard',
    intro: 'Two things matter for each article: whether a case arrives at all, and whether it is enough for everyone who wanted some. When a case arrives but does not cover everyone, those who ordered first get theirs, so ordering early makes sure you get some.',
    loading: 'Loading…',
    failed: 'The statistics could not be loaded.',
    retry: 'Try again',
    empty: 'No finished orders in this period.',
    supplier: 'Supplier',
    period: function (m) { return m === 1 ? 'Last month' : 'Last ' + m + ' months'; },
    search: 'Search for an article…',
    sortLabel: 'Sort each group',
    sorts: [
      { key: 'name', label: 'Sort: A to Z' },
      { key: 'arrived', label: 'Sort: a case arrived most often' },
      { key: 'covered', label: 'Sort: enough for everyone most often' },
      { key: 'times', label: 'Sort: ordered most often' },
      { key: 'recent', label: 'Sort: ordered most recently' }
    ],
    summary: function (t) { return t.orders + (t.orders === 1 ? ' order' : ' orders') + ' with ' + t.times + ' wanted items: a case arrived for ' + t.arrivedPct + '%, and it was enough for everyone for ' + t.pct + '%.'; },
    tileShare: function (p) { return p + '% of articles'; },
    breakdownNote: function (n, min) { return 'Of the ' + n + ' articles sold by the case' + (min > 1 ? ' and ordered ' + min + ' times or more.' : '.'); },
    compare: 'Compared with the same time in earlier years',
    compareCols: { period: 'Period', orders: 'Orders', items: 'Wanted items', arrived: 'A case arrived', covered: 'Enough for everyone' },
    thisPeriod: 'This period',
    yearsEarlier: function (n) { return n === 1 ? 'A year earlier' : n + ' years earlier'; },
    noOrders: 'no orders',
    earlierLine: function (label, e) { return label + ': a case arrived ' + (e.filled + e.partly) + ' of ' + e.times + ', enough for everyone ' + e.filled + ' of ' + e.times; },
    history: 'Wanted items that arrived, order by order',
    historyRange: function (from, to) { return from + ' to ' + to; },
    historyTip: function (o) { return o.day_human + ': of ' + o.times + ' wanted items, ' + o.filled + ' had enough for everyone, ' + o.partly + ' arrived but not enough for all, ' + o.missed + ' had no case'; },
    historyOlder: function (n) { return 'the ' + n + ' most recent orders'; },
    certain: 'Certain',
    certainHint: 'a case arrived at least 9 times out of 10',
    likely: 'Likely',
    likelyHint: 'a case arrived at least half the time',
    unlikely: 'Unlikely',
    unlikelyHint: 'a case arrived less than half the time',
    few: 'Not enough history',
    fewHint: function (min) { return 'ordered fewer than ' + min + ' times in this period'; },
    single: 'Sold singly',
    singleHint: 'no case to fill, members get what they order',
    show: 'Show', hide: 'Hide',
    noMatch: 'No articles match your search.',
    caseOf: function (n) { return 'case of ' + n; },
    arrived: 'a case arrived',
    covered: 'enough for everyone',
    ofTimes: function (n, times) { return n + ' of ' + times; },
    early: 'Order early',
    earlyTitle: 'A case usually arrives but often does not cover everyone: those who order first get theirs.',
    undelivered: function (n) { return n + ' not sent by the supplier'; },
    wanted: function (cases) { return 'wanted ' + cases + ' of a case on average'; },
    wantedCases: function (cases) { return 'wanted ' + cases + ' cases on average'; },
    households: function (n) { return n + (n === 1 ? ' household' : ' households'); },
    last: function (day) { return 'last ordered ' + day; },
    legendFilled: 'enough for everyone', legendPartly: 'a case arrived, not enough for all', legendMissed: 'no case'
  };

  function normalize(s) { return String(s == null ? '' : s).toLowerCase(); }

  function humanDay(iso) {
    if (!iso) return '';
    var p = String(iso).split('-');
    var d = new Date(+p[0], +p[1] - 1, +p[2]);
    if (isNaN(d.getTime())) return iso;
    return d.toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' });
  }

  function pct(part, whole) { return whole ? Math.round(100 * part / whole) : 0; }

  function round1(x) { return Math.abs(x - Math.round(x)) < 0.05 ? String(Math.round(x)) : x.toFixed(1); }

  var OrderStatsApp = {
    props: { dataUrl: String, homeUrl: String },

    data: function () {
      return {
        T: T,
        loading: true,
        error: false,
        months: null,
        from: null,
        to: null,
        periods: [],
        suppliers: [],
        supplierId: null,
        search: '',
        sort: 'name',          // within each group: name | arrived | covered | times | recent
        open: {}               // collapsible sections the member opened, by key
      };
    },

    computed: {
      supplier: function () {
        var id = this.supplierId;
        return this.suppliers.filter(function (s) { return s.id === id; })[0] || null;
      },

      // every article with its rate and bucket
      articles: function () {
        if (!this.supplier) return [];
        var MIN_TIMES = this.minTimes, earlier = this.supplier.earlier || [];
        return this.supplier.articles.map(function (a) {
          var arrived = a.filled + a.partly;
          var rate = a.times ? arrived / a.times : 0;          // a case arrived
          var cover = a.times ? a.filled / a.times : 0;        // ...and covered everyone
          // sold one at a time: there is no case to fill, so it says nothing about filling
          var bucket = !(a.case_size > 1) ? 'single' : a.times < MIN_TIMES ? 'few' : (rate >= CERTAIN ? 'certain' : (rate >= LIKELY ? 'likely' : 'unlikely'));
          var early = a.case_size > 1 && a.times >= MIN_TIMES && rate >= LIKELY && cover < SHORT;
          // the same article at the same time in earlier years, where it was wanted then
          var before = [];
          earlier.forEach(function (w) {
            var e = w.articles[a.key];
            if (e && e.times) before.push(T.earlierLine(T.yearsEarlier(w.years), e));
          });
          return { a: a, arrived: arrived, rate: rate, cover: cover, bucket: bucket, early: early, before: before };
        });
      },

      minTimes: function () { return minTimes(this.months); },

      // this period and the same dates in earlier years, one row each
      comparison: function () {
        if (!this.supplier) return [];
        var t = this.totals;
        function row(label, from, to, w) {
          return {
            label: label, range: T.historyRange(humanDay(from), humanDay(to)), orders: w.orders, times: w.times,
            arrived: w.times ? pct(w.filled + w.partly, w.times) + '%' : '—',
            covered: w.times ? pct(w.filled, w.times) + '%' : '—'
          };
        }
        var rows = [row(T.thisPeriod, this.from, this.to, t)];
        (this.supplier.earlier || []).forEach(function (w) { rows.push(row(T.yearsEarlier(w.years), w.from, w.to, w)); });
        return rows;
      },

      // the orders' overall figures
      totals: function () {
        var t = { orders: 0, times: 0, filled: 0, partly: 0, missed: 0 };
        if (!this.supplier) return t;
        this.supplier.orders.forEach(function (o) {
          t.orders++; t.times += o.times; t.filled += o.filled; t.partly += o.partly; t.missed += o.missed;
        });
        t.pct = pct(t.filled, t.times);
        t.arrivedPct = pct(t.filled + t.partly, t.times);
        return t;
      },

      counts: function () {
        var c = { certain: 0, likely: 0, unlikely: 0, few: 0, single: 0 };
        this.articles.forEach(function (r) { c[r.bucket]++; });
        c.known = c.certain + c.likely + c.unlikely;
        return c;
      },

      history: function () {
        if (!this.supplier) return [];
        var orders = this.supplier.orders.filter(function (o) { return o.times > 0; });
        return orders.slice(-HISTORY_MAX).map(function (o) {
          o.day_human = humanDay(o.day);
          return { id: o.id, filled: 100 * o.filled / o.times, partly: 100 * o.partly / o.times, tip: T.historyTip(o) };
        });
      },

      historyCaption: function () {
        if (!this.supplier || !this.history.length) return '';
        var orders = this.supplier.orders.filter(function (o) { return o.times > 0; });
        var shown = orders.slice(-HISTORY_MAX);
        var range = T.historyRange(humanDay(shown[0].day), humanDay(shown[shown.length - 1].day));
        return orders.length > shown.length ? range + ' (' + T.historyOlder(shown.length) + ')' : range;
      },

      // [{key, title, hint, rows}] after the search, each group in the chosen order (by name unless changed)
      sections: function () {
        var words = normalize(this.search).split(/\s+/).filter(Boolean);
        var rows = this.articles.filter(function (r) {
          var hay = normalize(r.a.name);
          return words.every(function (w) { return hay.indexOf(w) !== -1; });
        });
        function pick(bucket, order) {
          return rows.filter(function (r) { return r.bucket === bucket; }).sort(order);
        }
        function byName(x, y) { return x.a.name.localeCompare(y.a.name); }
        var order = {
          name: byName,
          arrived: function (x, y) { return y.rate - x.rate || y.cover - x.cover || byName(x, y); },
          covered: function (x, y) { return y.cover - x.cover || y.rate - x.rate || byName(x, y); },
          times: function (x, y) { return y.a.times - x.a.times || byName(x, y); },
          recent: function (x, y) { return String(y.a.last_day).localeCompare(String(x.a.last_day)) || byName(x, y); }
        }[this.sort] || byName;
        return [
          { key: 'certain', title: T.certain, hint: T.certainHint, rows: pick('certain', order) },
          { key: 'likely', title: T.likely, hint: T.likelyHint, rows: pick('likely', order) },
          { key: 'unlikely', title: T.unlikely, hint: T.unlikelyHint, rows: pick('unlikely', order) },
          { key: 'few', title: T.few, hint: T.fewHint(this.minTimes), rows: pick('few', order), collapsible: true },
          { key: 'single', title: T.single, hint: T.singleHint, rows: pick('single', order), collapsible: true }
        ].filter(function (s) { return s.rows.length; });
      }
    },

    created: function () { this.load(); },

    methods: {
      load: function (months) {
        var self = this;
        this.loading = true;
        this.error = false;
        var url = this.dataUrl + (months ? '?months=' + months : '');
        fetch(url, { credentials: 'same-origin', headers: { Accept: 'application/json' } })
          .then(function (r) { if (!r.ok) throw new Error('HTTP ' + r.status); return r.json(); })
          .then(function (json) {
            self.suppliers = json.suppliers || [];
            self.months = json.months;
            self.from = json.from;
            self.to = json.to;
            self.periods = json.periods || [];
            // keep the chosen supplier across a period change when it still has orders
            var keep = self.suppliers.some(function (s) { return s.id === self.supplierId; });
            if (!keep) self.supplierId = self.suppliers.length ? self.suppliers[0].id : null;
            self.loading = false;
          })
          .catch(function () { self.loading = false; self.error = true; });
      },

      changePeriod: function (e) { this.load(+e.target.value); },

      share: function (n) { return pct(n, this.counts.known); },

      visible: function (s) { return !s.collapsible || !!this.open[s.key] || !!this.search; },
      toggle: function (s) { this.open[s.key] = !this.open[s.key]; },

      pctOf: function (n, a) { return a.times ? (100 * n / a.times) : 0; },
      asPct: function (x) { return Math.round(x * 100); },

      demand: function (a) {
        if (a.avg_cases == null || !a.case_size || a.case_size <= 1) return null;
        return a.avg_cases >= 1 ? T.wantedCases(round1(a.avg_cases)) : T.wanted(Math.round(a.avg_cases * 100) + '%');
      },
      householdsText: function (a) {
        return a.avg_households == null ? null : T.households(Math.round(a.avg_households));
      },
      lastText: function (a) { return T.last(humanDay(a.last_day)); },
      barTip: function (a) {
        return a.filled + ' ' + T.legendFilled + ', ' + a.partly + ' ' + T.legendPartly + ', ' + a.missed + ' ' + T.legendMissed;
      }
    },

    template:
      '<div class="os">' +
      '  <header class="os-head">' +
      '    <div class="os-titlebar">' +
      '      <a class="os-back" :href="homeUrl">‹ {{ T.back }}</a>' +
      '      <h1 class="os-title">{{ T.title }}</h1>' +
      '    </div>' +
      '    <p class="os-intro">{{ T.intro }}</p>' +
      '    <div class="os-controls" v-if="suppliers.length">' +
      '      <select class="os-select" v-model="supplierId" :aria-label="T.supplier">' +
      '        <option v-for="s in suppliers" :key="s.id" :value="s.id">{{ s.name }} ({{ s.orders.length }})</option>' +
      '      </select>' +
      '      <select class="os-select os-period" :value="months" @change="changePeriod">' +
      '        <option v-for="m in periods" :key="m" :value="m">{{ T.period(m) }}</option>' +
      '      </select>' +
      '      <select class="os-select os-sort" v-model="sort" :aria-label="T.sortLabel">' +
      '        <option v-for="o in T.sorts" :key="o.key" :value="o.key">{{ o.label }}</option>' +
      '      </select>' +
      '      <input class="os-search" type="search" autocomplete="off" :placeholder="T.search" v-model.trim="search">' +
      '    </div>' +
      '  </header>' +
      '  <p class="os-state" v-if="loading">{{ T.loading }}</p>' +
      '  <p class="os-state os-error" v-else-if="error">{{ T.failed }} <a href="#" @click.prevent="load(months)">{{ T.retry }}</a></p>' +
      '  <p class="os-state" v-else-if="!supplier">{{ T.empty }}</p>' +
      '  <main v-else>' +
      '    <div class="os-tiles">' +
      '      <a class="os-tile certain" href="#os-certain"><strong>{{ counts.certain }}</strong><span>{{ T.certain }}</span><small>{{ T.tileShare(share(counts.certain)) }}</small></a>' +
      '      <a class="os-tile likely" href="#os-likely"><strong>{{ counts.likely }}</strong><span>{{ T.likely }}</span><small>{{ T.tileShare(share(counts.likely)) }}</small></a>' +
      '      <a class="os-tile unlikely" href="#os-unlikely"><strong>{{ counts.unlikely }}</strong><span>{{ T.unlikely }}</span><small>{{ T.tileShare(share(counts.unlikely)) }}</small></a>' +
      '    </div>' +
      '    <p class="os-summary">{{ T.breakdownNote(counts.known, minTimes) }} {{ T.summary(totals) }}</p>' +
      '    <section class="os-card os-history" v-if="history.length > 1">' +
      '      <h2>{{ T.history }}</h2>' +
      '      <div class="os-chart">' +
      '        <div class="os-axis"><span>100%</span><span>50%</span><span>0%</span></div>' +
      '        <div class="os-bars">' +
      '          <div class="os-col" v-for="o in history" :key="o.id" :title="o.tip" tabindex="0" :aria-label="o.tip">' +
      '            <div class="os-col-partly" v-if="o.partly" :style="{ height: o.partly + \'%\' }"></div>' +
      '            <div class="os-col-fill" v-if="o.filled" :style="{ height: o.filled + \'%\' }"></div>' +
      '          </div>' +
      '        </div>' +
      '      </div>' +
      '      <p class="os-caption">{{ historyCaption }}</p>' +
      '    </section>' +
      '    <section class="os-card os-compare" v-if="comparison.length > 1">' +
      '      <h2>{{ T.compare }}</h2>' +
      '      <table>' +
      '        <thead><tr><th>{{ T.compareCols.period }}</th><th>{{ T.compareCols.orders }}</th><th>{{ T.compareCols.items }}</th><th>{{ T.compareCols.arrived }}</th><th>{{ T.compareCols.covered }}</th></tr></thead>' +
      '        <tbody>' +
      '          <tr v-for="(c, i) in comparison" :key="i" :class="{ current: i === 0 }">' +
      '            <th>{{ c.label }}<small>{{ c.range }}</small></th>' +
      '            <td v-if="c.orders">{{ c.orders }}</td><td v-else class="none" colspan="4">{{ T.noOrders }}</td>' +
      '            <td v-if="c.orders">{{ c.times }}</td><td v-if="c.orders">{{ c.arrived }}</td><td v-if="c.orders">{{ c.covered }}</td>' +
      '          </tr>' +
      '        </tbody>' +
      '      </table>' +
      '    </section>' +
      '    <p class="os-legend">' +
      '      <span><i class="os-key filled"></i>{{ T.legendFilled }}</span>' +
      '      <span><i class="os-key partly"></i>{{ T.legendPartly }}</span>' +
      '      <span><i class="os-key missed"></i>{{ T.legendMissed }}</span>' +
      '    </p>' +
      '    <p class="os-state" v-if="!sections.length">{{ T.noMatch }}</p>' +
      '    <section class="os-section" v-for="s in sections" :key="s.key" :class="s.key" :id="\'os-\' + s.key">' +
      '      <h2>{{ s.title }} <b>{{ s.rows.length }}</b>' +
      '        <small>{{ s.hint }}</small>' +
      '        <button type="button" class="os-toggle" v-if="s.collapsible && !search" @click="toggle(s)">{{ open[s.key] ? T.hide : T.show }}</button>' +
      '      </h2>' +
      '      <ul class="os-list" v-if="visible(s)">' +
      '        <li class="os-row" v-for="r in s.rows" :key="r.a.name">' +
      '          <div class="os-name">' +
      '            <strong>{{ r.a.name }} <em class="os-early" v-if="r.early" :title="T.earlyTitle">{{ T.early }}</em></strong>' +
      '            <small>' +
      '              <span v-if="r.a.case_size > 1">{{ T.caseOf(r.a.case_size) }}<template v-if="r.a.unit"> × {{ r.a.unit }}</template></span>' +
      '              <span v-if="demand(r.a)">{{ demand(r.a) }}</span>' +
      '              <span v-if="householdsText(r.a)">{{ householdsText(r.a) }}</span>' +
      '              <span>{{ lastText(r.a) }}</span>' +
      '            </small>' +
      '          </div>' +
      '          <div class="os-result">' +
      '            <div class="os-figures">' +
      '              <div class="os-figure"><strong>{{ asPct(r.rate) }}%</strong> <span>{{ T.arrived }}</span><small>{{ T.ofTimes(r.arrived, r.a.times) }}</small></div>' +
      '              <div class="os-figure"><strong>{{ asPct(r.cover) }}%</strong> <span>{{ T.covered }}</span><small>{{ T.ofTimes(r.a.filled, r.a.times) }}</small></div>' +
      '            </div>' +
      '            <div class="os-meter" :title="barTip(r.a)">' +
      '              <i class="filled" v-if="r.a.filled" :style="{ width: pctOf(r.a.filled, r.a) + \'%\' }"></i>' +
      '              <i class="partly" v-if="r.a.partly" :style="{ width: pctOf(r.a.partly, r.a) + \'%\' }"></i>' +
      '              <i class="missed" v-if="r.a.missed" :style="{ width: pctOf(r.a.missed, r.a) + \'%\' }"></i>' +
      '            </div>' +
      '            <small class="os-notes" v-if="r.a.undelivered">{{ T.undelivered(r.a.undelivered) }}</small>' +
      '            <small class="os-notes os-before" v-for="(b, i) in r.before" :key="i">{{ b }}</small>' +
      '          </div>' +
      '        </li>' +
      '      </ul>' +
      '    </section>' +
      '  </main>' +
      '</div>'
  };

  function ready(fn) {
    if (document.readyState !== 'loading') fn(); else document.addEventListener('DOMContentLoaded', fn);
  }

  ready(function () {
    var el = document.getElementById('order-stats-app');
    if (!el) return;
    if (!window.Vue) {
      el.innerHTML = '<div class="alert alert-danger">Vue failed to load.</div>';
      return;
    }
    Vue.createApp(OrderStatsApp, { dataUrl: el.getAttribute('data-url'), homeUrl: el.getAttribute('data-home') }).mount(el);
  });
})();
