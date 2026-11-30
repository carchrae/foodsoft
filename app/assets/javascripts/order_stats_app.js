// Order statistics page (Vue 3): how past orders went per supplier and which
// articles tend to fill their cases. Plain ES5 on purpose (the production
// Uglifier is ES5 only).
//
// Mounted on #order-stats-app (app/views/order_stats/show.html.haml). The JSON
// at data-url (OrderStatsSerializer) has, per supplier, every past order and
// every article with how often a case arrived and how many of the households that wanted some got some.
// The bucketing into certain / likely / unlikely happens here.
(function () {
  'use strict';

  // fewer orders than this say too little about an article; less over a short period
  function minTimes(months) { return months <= 1 ? 1 : (months <= 3 ? 2 : 3); }
  // Two questions per article: does a case arrive at all (members received some),
  // and of the people who wanted some, how many got some (over all its orders)?
  // The groups go by the first; the second is shown beside it.
  var CERTAIN = 0.9;      // a case arrived at least this often: certain
  var LIKELY = 0.5;       // at least this often: likely; anything below is unlikely
  var SHORT = 0.85;       // when a case arrived, fewer people than this got some: worth ordering early
  // most recent orders drawn in the history chart; fewer on a phone, where two bars per order need the room
  var NARROW = (window.innerWidth || 1000) < 640;
  var HISTORY_MAX = NARROW ? 20 : 60;

  var T = {
    title: 'Order statistics',
    back: 'Dashboard',
    intro: 'Two things matter for each article: whether a case arrives at all, and how many of the people who wanted some got some. When a case arrives but does not cover everyone, those who ordered first get theirs, so ordering early makes sure you get some.',
    loading: 'Loading…',
    failed: 'The statistics could not be loaded.',
    retry: 'Try again',
    empty: 'No finished orders in this period.',
    supplier: 'Supplier',
    // "Discovery Organics: Produce"; the supplier as a whole is marked when it is also listed by kind
    entry: function (s) { return s.kind ? s.name + ': ' + s.kind : (String(s.id).indexOf(':') === -1 && s.split ? s.name + ': all orders' : s.name); },
    period: function (m) { return m === 1 ? 'Last month' : 'Last ' + m + ' months'; },
    search: 'Search for an article…',
    sortLabel: 'Sort each group',
    sorts: [
      { key: 'name', label: 'Sort: A to Z' },
      { key: 'arrived', label: 'Sort: a case arrived most often' },
      { key: 'covered', label: 'Sort: most people got some' },
      { key: 'times', label: 'Sort: ordered most often' },
      { key: 'recent', label: 'Sort: ordered most recently' }
    ],
    summary: function (t) { return t.orders + (t.orders === 1 ? ' order' : ' orders') + ' with ' + t.times + ' wanted items: a case arrived for ' + t.arrivedPct + '%, and ' + t.pct + '% of the people who wanted something got some of it.'; },
    tileShare: function (p) { return p + '% of articles'; },
    breakdownNote: function (n, min) { return 'Of the ' + n + ' articles sold by the case' + (min > 1 ? ' and ordered ' + min + ' times or more.' : '.'); },
    compare: 'Compared with the same time in earlier years',
    compareCols: { period: 'Period', orders: 'Orders', items: 'Wanted items', arrived: 'A case arrived', covered: 'People who got some' },
    thisPeriod: 'This period',
    yearsEarlier: function (n) { return n === 1 ? 'A year earlier' : n + ' years earlier'; },
    noOrders: 'no orders',
    yearsAgo: function (n) { return n === 1 ? '1 yr ago' : n + ' yrs ago'; },
    history: 'Order by order',
    keyArrived: 'wanted items a case arrived for',
    keyPeople: 'people who got some',
    keyHouseholds: 'households that ordered (right axis)',
    historyRange: function (from, to) { return from + ' to ' + to; },
    historyTip: function (o) { return o.day_human + ': a case arrived for ' + (o.filled + o.partly) + ' of ' + o.times + ' wanted items (' + pct(o.filled + o.partly, o.times) + '%); of ' + o.people + ' requests (one per household and item), ' + o.served + ' got some (' + pct(o.served, o.people) + '%)' + (o.households ? '; ' + o.households + (o.households === 1 ? ' household' : ' households') + ' ordered' : ''); },
    historyOlder: function (n) { return 'the ' + n + ' most recent orders'; },
    hh: {
      title: 'How households fare',
      intro: 'Of the items a household ordered, how often it got some. An item is one article wanted on one order. A miss is either too little demand to fill a case, or a case that ran out before the household\'s turn. Items the supplier was out of stock on are counted apart and do not affect the percentage.',
      cols: [
        { key: 'rank', label: '#', tip: 'Rank by the share of items ordered that the household got some of' },
        { key: 'name', label: 'Household' },
        { key: 'share', label: 'Got some', tip: 'Share of the items ordered that the household received some of' },
        { key: 'requests', label: 'Items ordered', tip: 'Articles wanted, counted once per order (without those the supplier was out of)' },
        { key: 'no_case', label: 'Case not filled', tip: 'Too little demand to fill a case, so none was ordered' },
        { key: 'short', label: 'Ran out', tip: 'A case came but ran out before the household\'s turn' },
        { key: 'out', label: 'Supplier out', tip: 'A case was ordered but the supplier did not send it. Not counted in the percentage.' },
        { key: 'orders', label: 'Orders', tip: 'Orders the household ordered something on, of all the orders in the period' },
        { key: 'got_per_order', label: 'Received / order', tip: 'Items the household received some of per order, on average' },
        { key: 'per_order', label: 'Ordered / order', tip: 'Items the household asked for per order, on average' },
        { key: 'avg_value', label: 'Avg order', tip: 'What the household\'s orders came to on average: the value of what it received' }
      ],
      yours: 'yours',
      regular: function (g) { return g.min_requests + ' items or more' + (g.min_orders > 1 ? ' on at least ' + g.min_orders + ' orders' : ''); },
      note: function (g) {
        return g.ranked + ' households are ranked (' + this.regular(g) + ')' + (g.median == null ? '.' : '; the one in the middle got some of ' + g.median + '% of its items.') +
          (g.list.length > g.ranked ? ' The others ordered too little to rank.' : '');
      }
    },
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
    covered: 'of people got some',
    // a request is one household wanting the article on one order, so a regular counts once per order
    ofPeople: function (n, people) { return n + ' of ' + people + ' requests, ' + (people - n) + ' got none'; },
    ofOrders: function (n, times) { return n + ' of ' + times + ' orders'; },
    early: 'Order early',
    earlyTitle: 'A case usually arrives but does not always cover everyone: those who order first get theirs.',
    demand: 'avg demand',
    demandTip: 'What members wanted per order on average, and in brackets how much of a case that is',
    // "7 LB", but "14 × 3LB" when the unit itself starts with a number
    units: function (n, unit) { return !unit ? String(n) : n + (/^[\d.]/.test(unit) ? ' × ' : ' ') + unit; },
    households: function (n) { return n + (n === 1 ? ' household' : ' households'); },
    last: function (day) { return 'last ordered ' + day; },
    arrivedTip: function (n, times) { return 'A case arrived on ' + n + ' of ' + times + ' orders'; },
    peopleTip: function (n, people) { return 'Over these orders a household asked for it ' + people + ' times and got some ' + n + ' times'; }
  };

  function normalize(s) { return String(s == null ? '' : s).toLowerCase(); }

  function humanDay(iso) {
    if (!iso) return '';
    var p = String(iso).split('-');
    var d = new Date(+p[0], +p[1] - 1, +p[2]);
    if (isNaN(d.getTime())) return iso;
    return d.toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' });
  }

  // "Dec 2025"
  function shortMonth(iso) {
    var p = String(iso || '').split('-');
    var d = new Date(+p[0], +p[1] - 1, 1);
    return isNaN(d.getTime()) ? '' : d.toLocaleDateString(undefined, { month: 'short', year: 'numeric' });
  }

  function pct(part, whole) { return whole ? Math.round(100 * part / whole) : 0; }

  // 1st, 2nd, 3rd, 4th, 11th, 21st
  function ordinal(n) {
    var t = n % 100, o = n % 10;
    return n + (t >= 11 && t <= 13 ? 'th' : (o === 1 ? 'st' : (o === 2 ? 'nd' : (o === 3 ? 'rd' : 'th'))));
  }

  function round1(x) { return Math.abs(x - Math.round(x)) < 0.05 ? String(Math.round(x)) : x.toFixed(1); }

  var OrderStatsApp = {
    props: { dataUrl: String, homeUrl: String },

    data: function () {
      return {
        T: T,
        loading: true,
        error: false,
        months: null,
        currency: '',
        from: null,
        to: null,
        periods: [],
        suppliers: [],
        supplierId: null,
        search: '',
        hhSort: 'rank',        // households table: column and direction
        hhDesc: false,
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
          var cover = a.people ? a.served / a.people : 0;      // people who wanted some and got some
          var whenArrived = a.people_arrived ? a.served / a.people_arrived : 1;
          // sold one at a time: there is no case to fill, so it says nothing about filling
          var bucket = !(a.case_size > 1) ? 'single' : a.times < MIN_TIMES ? 'few' : (rate >= CERTAIN ? 'certain' : (rate >= LIKELY ? 'likely' : 'unlikely'));
          var early = a.case_size > 1 && a.times >= MIN_TIMES && rate >= LIKELY && whenArrived < SHORT;
          // the same article at the same time in earlier years, where it was wanted then
          // one short line under each figure: "1 yr ago 100% · 2 yrs ago 80%"
          var before = { arrived: [], people: [] };
          earlier.forEach(function (w) {
            var e = w.articles[a.key];
            if (!e || !e.times) return;
            before.arrived.push(T.yearsAgo(w.years) + ' ' + pct(e.filled + e.partly, e.times) + '%');
            before.people.push(T.yearsAgo(w.years) + ' ' + pct(e.served, e.people) + '%');
          });
          before.arrived = before.arrived.join(' · ');
          before.people = before.people.join(' · ');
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
            covered: w.people ? pct(w.served, w.people) + '%' : '—'
          };
        }
        var rows = [row(T.thisPeriod, this.from, this.to, t)];
        (this.supplier.earlier || []).forEach(function (w) { rows.push(row(T.yearsEarlier(w.years), w.from, w.to, w)); });
        return rows;
      },

      // the orders' overall figures
      totals: function () {
        var t = { orders: 0, times: 0, filled: 0, partly: 0, missed: 0, people: 0, served: 0 };
        if (!this.supplier) return t;
        this.supplier.orders.forEach(function (o) {
          t.orders++; t.times += o.times; t.filled += o.filled; t.partly += o.partly; t.missed += o.missed; t.people += o.people; t.served += o.served;
        });
        t.pct = pct(t.served, t.people);
        t.arrivedPct = pct(t.filled + t.partly, t.times);
        return t;
      },

      counts: function () {
        var c = { certain: 0, likely: 0, unlikely: 0, few: 0, single: 0 };
        this.articles.forEach(function (r) { c[r.bucket]++; });
        c.known = c.certain + c.likely + c.unlikely;
        return c;
      },

      // every household, ranked ones first; a click on a column heading re-sorts
      households: function () {
        var g = this.supplier && this.supplier.households;
        if (!g || !g.list) return [];
        var key = this.hhSort, dir = this.hhDesc ? -1 : 1;
        var rows = g.list.map(function (h, i) {
          return { h: h, i: i, per_order: h.orders ? h.requests / h.orders : 0, got_per_order: h.orders ? h.served / h.orders : 0, share: h.requests ? h.served / h.requests : 0, top: h.rank === 1, bottom: h.rank && h.rank === g.ranked && g.ranked > 1 };
        });
        if (key === 'rank' && !this.hhDesc) return rows;
        function val(r) { return key === 'share' || key === 'per_order' || key === 'got_per_order' ? r[key] : (key === 'rank' ? r.i : r.h[key]); }
        return rows.sort(function (x, y) {
          var a = val(x), b = val(y);
          return dir * (key === 'name' ? String(a).localeCompare(String(b)) : a - b) || x.i - y.i;
        });
      },
      householdsNote: function () {
        var g = this.supplier && this.supplier.households;
        return g ? T.hh.note(g) : '';
      },

      history: function () {
        if (!this.supplier) return [];
        var orders = this.supplier.orders.filter(function (o) { return o.times > 0; });
        var shown = orders.slice(-HISTORY_MAX);
        // dates under the pairs: as many as fit without touching (a label needs about 56px)
        var plot = NARROW ? 290 : 880, col = Math.min(37, plot / Math.max(shown.length, 1));
        // the month ("Dec 2025") under the first order of each month, where the last label leaves room
        var every = Math.max(1, Math.ceil(56 / col));
        var last = -every, month = null;
        return shown.map(function (o, i) {
          var m = String(o.day).slice(0, 7), starts = m !== month;
          month = m;
          var label = '';
          if (starts && i - last >= every && (every === 1 || shown.length - i > every / 2)) {
            label = shortMonth(o.day);
            last = i;
          }
          o.day_human = humanDay(o.day);
          return { id: o.id, households: o.households || 0, pct: 100 * (o.filled + o.partly) / o.times, people: o.people ? 100 * o.served / o.people : 0, tip: T.historyTip(o),
            label: label };
        });
      },

      // the households that ordered, as a line over the bars on its own scale (right axis):
      // {max, ticks, points, viewBox, style}; the scale tops out at a number whose quarters are whole
      householdLine: function () {
        var h = this.history, n = h.length;
        var most = Math.max.apply(null, h.map(function (o) { return o.households; }).concat([0]));
        if (!most || n < 2) return null;
        var step = most <= 40 ? 4 : (most <= 100 ? 20 : 40), max = Math.ceil(most / step) * step;
        var points = h.map(function (o, i) { return (i + 0.5) + ',' + (100 - 100 * o.households / max).toFixed(1); }).join(' ');
        // the columns stop growing at 34px (plus the 3px gap), and the line must stop with them
        return { max: max, ticks: [max, max * 3 / 4, max / 2, max / 4, 0], points: points, viewBox: '0 0 ' + n + ' 100', style: { maxWidth: (n * 37 - 3) + 'px' } };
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
            // mark the whole-supplier entry of a supplier that is also listed by kind
            self.suppliers.forEach(function (s) {
              s.split = !s.kind && self.suppliers.some(function (o) { return o.kind && o.name === s.name; });
            });
            self.months = json.months;
            self.currency = json.currency || '';
            self.from = json.from;
            self.to = json.to;
            self.periods = json.periods || [];
            // keep the chosen supplier across a period change when it still has orders
            var keep = self.suppliers.some(function (s) { return s.id === self.supplierId; });
            // otherwise the produce order of the busiest supplier when it has one, else the first entry
            if (!keep) {
              var first = self.suppliers[0], produce = first && self.suppliers.filter(function (s) {
                return s.name === first.name && /produce/i.test(s.kind || '');
              })[0];
              self.supplierId = produce ? produce.id : (first ? first.id : null);
            }
            self.loading = false;
          })
          .catch(function () { self.loading = false; self.error = true; });
      },

      // a first click sorts numbers from the highest down, names and rank from the top
      sortHouseholds: function (key) {
        if (this.hhSort === key) { this.hhDesc = !this.hhDesc; return; }
        this.hhSort = key;
        this.hhDesc = key !== 'rank' && key !== 'name';
      },

      changePeriod: function (e) { this.load(+e.target.value); },

      share: function (n) { return pct(n, this.counts.known); },

      visible: function (s) { return !s.collapsible || !!this.open[s.key] || !!this.search; },
      toggle: function (s) { this.open[s.key] = !this.open[s.key]; },

      perOrder: function (x) { return x.toFixed(1); },
      money: function (v) { return v == null ? '' : this.currency + Number(v).toFixed(2); },

      asPct: function (x) { return Math.round(x * 100); },

      // what members want per order on average: "7 LB (41%)", the share being of a case
      demandFigure: function (a) {
        var units = T.units(round1(a.times ? a.wanted_units / a.times : 0), a.unit);
        if (!(a.case_size > 1) || a.avg_cases == null) return units;
        return units + ' (' + Math.round(a.avg_cases * 100) + '%)';
      },
      demandNote: function (a) {
        return a.avg_households == null ? '' : T.households(Math.round(a.avg_households));
      },
      lastText: function (a) { return T.last(humanDay(a.last_day)); },
      width: function (x) { return { width: Math.round(x * 100) + '%' }; }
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
      '        <option v-for="s in suppliers" :key="s.id" :value="s.id">{{ T.entry(s) }} ({{ s.orders.length }})</option>' +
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
      '        <div class="os-axis"><span>100%</span><span>75%</span><span>50%</span><span>25%</span><span>0%</span></div>' +
      '        <div class="os-plot">' +
      '        <div class="os-bars">' +
      '          <div class="os-col" v-for="o in history" :key="o.id" :title="o.tip" tabindex="0" :aria-label="o.tip">' +
      '            <div class="os-col-fill" :style="{ height: o.pct + \'%\' }"></div>' +
      '            <div class="os-col-fill people" :style="{ height: o.people + \'%\' }"></div>' +
      '          </div>' +
      '          <svg class="os-line" v-if="householdLine" :viewBox="householdLine.viewBox" :style="householdLine.style" preserveAspectRatio="none" aria-hidden="true"><polyline :points="householdLine.points"></polyline></svg>' +
      '        </div>' +
      '        <div class="os-dates" aria-hidden="true"><span v-for="o in history" :key="o.id"><i v-if="o.label">{{ o.label }}</i></span></div>' +
      '        </div>' +
      '        <div class="os-axis right" v-if="householdLine" aria-hidden="true"><span v-for="t in householdLine.ticks" :key="t">{{ t }}</span></div>' +
      '      </div>' +
      '      <p class="os-caption">' +
      '        <span class="os-key"><i></i>{{ T.keyArrived }}</span>' +
      '        <span class="os-key people"><i></i>{{ T.keyPeople }}</span>' +
      '        <span class="os-key line" v-if="householdLine"><i></i>{{ T.keyHouseholds }}</span>' +
      '        <span>{{ historyCaption }}</span>' +
      '      </p>' +
      '    </section>' +
      '    <section class="os-card os-households" v-if="households.length">' +
      '      <h2>{{ T.hh.title }}</h2>' +
      '      <p class="os-caption">{{ T.hh.intro }}</p>' +
      '      <div class="os-hh-wrap"><table>' +
      '        <thead><tr>' +
      '          <th v-for="c in T.hh.cols" :key="c.key" :class="[\'c-\' + c.key, { sorted: hhSort === c.key }]" :title="c.tip" @click="sortHouseholds(c.key)">{{ c.label }}<b v-if="hhSort === c.key">{{ hhDesc ? \'▾\' : \'▴\' }}</b></th>' +
      '        </tr></thead>' +
      '        <tbody>' +
      '          <tr v-for="r in households" :key="r.h.name" :class="{ mine: r.h.mine, unranked: !r.h.rank, top: r.top, bottom: r.bottom }">' +
      '            <td class="c-rank">{{ r.h.rank || \'–\' }}</td>' +
      '            <th class="c-name">{{ r.h.name }} <em v-if="r.h.mine">{{ T.hh.yours }}</em></th>' +
      '            <td class="c-share"><strong>{{ r.h.requests ? asPct(r.share) + \'%\' : \'–\' }}</strong><div class="os-meter"><i :style="width(r.share)"></i></div></td>' +
      '            <td class="c-requests">{{ r.h.requests }}</td>' +
      '            <td class="c-no_case">{{ r.h.no_case || \'\' }}</td>' +
      '            <td class="c-short">{{ r.h.short || \'\' }}</td>' +
      '            <td class="c-out">{{ r.h.out || \'\' }}</td>' +
      '            <td class="c-orders">{{ r.h.orders }} <small>of {{ supplier.households.orders }}</small></td>' +
      '            <td class="c-got_per_order">{{ perOrder(r.got_per_order) }}</td>' +
      '            <td class="c-per_order">{{ perOrder(r.per_order) }}</td>' +
      '            <td class="c-avg_value">{{ money(r.h.avg_value) }}</td>' +
      '          </tr>' +
      '        </tbody>' +
      '      </table></div>' +
      '      <p class="os-caption">{{ householdsNote }}</p>' +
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
      '              <span>{{ lastText(r.a) }}</span>' +
      '            </small>' +
      '          </div>' +
      '          <div class="os-result">' +
      '            <div class="os-figures">' +
      '              <div class="os-figure os-demand" :title="T.demandTip">' +
      '                <strong>{{ demandFigure(r.a) }}</strong> <span>{{ T.demand }}</span>' +
      '                <small>{{ demandNote(r.a) }}</small>' +
      '              </div>' +
      '              <div class="os-figure" :title="T.arrivedTip(r.arrived, r.a.times)">' +
      '                <strong>{{ asPct(r.rate) }}%</strong> <span>{{ T.arrived }}</span>' +
      '                <div class="os-meter"><i :style="width(r.rate)"></i></div>' +
      '                <small>{{ T.ofOrders(r.arrived, r.a.times) }}</small>' +
      '                <small class="os-before" v-if="r.before.arrived">{{ r.before.arrived }}</small>' +
      '              </div>' +
      '              <div class="os-figure" :title="T.peopleTip(r.a.served, r.a.people)">' +
      '                <strong>{{ asPct(r.cover) }}%</strong> <span>{{ T.covered }}</span>' +
      '                <div class="os-meter"><i :style="width(r.cover)"></i></div>' +
      '                <small>{{ T.ofPeople(r.a.served, r.a.people) }}</small>' +
      '                <small class="os-before" v-if="r.before.people">{{ r.before.people }}</small>' +
      '              </div>' +
      '            </div>' +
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
