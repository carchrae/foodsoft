// Recurring orders page (Vue 3): items a household wants on every order of a
// supplier. Plain ES5 on purpose (the production Uglifier is ES5 only).
//
// Mounted on #recurring-orders-app (app/views/recurring_orders/show.html.haml).
// The JSON at data-url (RecurringOrdersSerializer) has the household's items,
// a preview of what each open order would get, and the recent runs. All the
// matching happens on the server (RecurringMatch); this page only edits the
// items and words the results.
(function () {
  'use strict';

  var T = {
    title: 'Recurring orders',
    back: 'Dashboard',
    intro: 'Things you want on every order. When an order opens, each item looks for an article that fits its words, in your order of preference, and adds it to your order as long as the price is within your limit.',
    loading: 'Loading…',
    failed: 'This page could not be loaded.',
    retry: 'Try again',
    modeTitle: 'Add my items automatically',
    modeOff: 'Preview only. Nothing is added to any order; below you can see what each open order would get.',
    modeOn: 'On. Your items are added to the open orders now, and to each new order when it opens. You get an email each time, and you can change the order as usual.',
    defaultLimit: 'Skip an item when it costs more than',
    defaultLimitAfter: '% over its price when you set it up (you can change this for each item).',
    previewTitle: 'Open orders',
    noOpen: 'No order is open for the suppliers of your items. When one opens, what it would get appears here.',
    noItemsYet: 'Add an item to see what the open orders would get.',
    closes: function (o) { return o.ends_human ? 'closes ' + o.ends_human : ''; },
    openOrder: 'Open the order',
    addNow: 'Add these to the order now',
    adding: 'Adding…',
    wouldAdd: function (n, total) { return (n === 1 ? '1 item' : n + ' items') + ' to add, ' + total; },
    nothingToAdd: 'Nothing to add.',
    choiceChip: function (i) { return ['', '2nd choice', '3rd choice'][i] || (i + 1) + 'th choice'; },
    status: {
      add: 'Will be added', have: 'Already in your order', done: 'Was added before and removed since; not added again',
      paused: 'Paused', none: 'Nothing listed fits', price: 'Over your price limit',
      big: 'One unit is more than your maximum', unit: 'Sold in a unit that cannot be compared'
    },
    itemsTitle: 'Your items',
    noItems: 'You have no recurring items yet.',
    addItem: 'Add an item',
    edit: 'Edit', remove: 'Remove', pause: 'Pause', resume: 'Resume',
    confirmRemove: function (label) { return 'Remove the recurring item "' + label + '"?'; },
    then: 'then',
    logTitle: 'Recent',
    logAuto: 'added automatically', logManual: 'added',
    logSkipped: 'Not added: ',
    // editor
    editorNew: 'New recurring item', editorEdit: 'Edit recurring item',
    supplier: 'Supplier',
    searchArticle: 'Search for the article you usually order…',
    searching: 'Searching…',
    noArticles: 'No article of this supplier matches.',
    pickHint: 'Pick the article you usually order. It sets the amount and the price the item starts from; what the item looks for is up to you.',
    basedOn: 'Based on',
    change: 'change',
    inOpenOrder: 'in an open order',
    inCatalogue: 'in the catalogue',
    toAdd: 'from the catalogue, joins the order',
    lookFor: 'Look for',
    whichOrders: 'Which orders',
    whichOrdersHint: function (s) { return 'Leave empty for every order of ' + s + ', or give a word from the order\'s description to stick to one kind.'; },
    orderNotePlaceholder: 'every order',
    onlyOrders: function (w) { return 'only “' + w + '” orders'; },
    lookForHint: 'The first ticked word is the product. Tick the other words that matter to you, such as the variety, and add any word it must not have ("but not GREEN" for onions that are not green onions). Pack size and packaging are best left unticked: they change from order to order.',
    firstChoice: 'First choice', alternative: function (i) { return ['', 'Second choice', 'Third choice'][i] || (i + 1) + 'th choice'; },
    addWord: 'another word…',
    avoidWord: 'but not…',
    not: 'not',
    addAlternative: 'Add an alternative',
    alternativeHint: 'Used when nothing fits the choices above it, or what fits is over your price limit.',
    moveUp: 'Prefer this one', removeChoice: 'Remove',
    similarHint: function (supplier) { return 'Pick a similar item from ' + supplier + ', or'; }, typeInstead: 'type words instead',
    similarFilter: 'Filter the list…', similarNone: 'Nothing else like this was listed in the past year.', similarNoMatch: 'Nothing in the list matches.',
    similarMore: function (n, product) { return 'Show ' + n + ' more ' + product + '…'; },
    priceFrom: function (date) { return 'price from ' + date; },
    pickedFrom: 'Picked from', pickAnother: 'Pick another', pickItem: 'Pick from a list',
    amount: 'How much',
    atLeast: 'At least', upTo: 'Up to',
    amountWeight: function (lo, hi) { return lo === hi ? 'about ' + lo + ' lb' : 'about ' + lo + ' to ' + hi + ' lb'; },
    costNow: function (lo, hi) { return lo === hi ? 'Costs ' + lo + ' at the price now' : 'Costs ' + lo + ' to ' + hi + ' at the price now'; },
    costLimit: function (top, limit) { return ', and at most ' + top + ' at your price limit of ' + limit + '.'; },
    amountHint: 'When the pack is different, the amount is carried over by weight: at least the minimum when possible, never more than the maximum.',
    price: 'Price limit',
    priceNow: function (p, per) { return 'It costs ' + p + per + ' now.'; },
    priceRange: function (r, per, m) { return 'Over the past year (' + r.count + (r.count === 1 ? ' order' : ' orders') + ') what this item looks for cost ' + m(r.min) + ' to ' + m(r.max) + per + ', usually around ' + m(r.median) + per + ': ' + signed(r.min_pct) + '% to ' + signed(r.max_pct) + '% against the price now.'; },
    priceNoHistory: 'Nothing fitting was listed in the past year, so there is no price history.',
    suggested: function (pct) { return 'A limit of ' + pct + '% over would have let 9 in 10 of those through.'; },
    useSuggested: 'Use it',
    limitDefault: function (pct, amount) { return 'My default: ' + pct + '% over' + (amount ? ' (up to ' + amount + ')' : ''); },
    limitOwn: 'For this item:',
    limitPct: '% over the price now, which is up to $',
    limitHint: 'One limit, entered either way: change the percentage or the dollar amount and the other follows.',
    follow: 'Let the price follow each order',
    followHint: 'The limit is then measured against what the item cost at the previous order, so it skips sudden jumps but follows a slow change.',
    wouldHave: 'What it would have picked',
    wouldHaveHint: 'Each finished order of the past year that listed something fitting, with the amount, the price and what it would have cost.',
    histStatus: { add: '', price: 'skipped: over the limit', big: 'skipped: one unit is over the maximum', unit: 'skipped: unit cannot be compared' },
    save: 'Save item', cancel: 'Cancel', saving: 'Saving…',
    saved: 'Saved.',
    confirmOnTitle: 'Turn on automatic adding?',
    confirmOnNone: 'Nothing would be added to the open orders right now. From now on your items are added to each new order when it opens.',
    confirmOnSome: 'This adds the following to the open orders right away, and your items to each new order when it opens:',
    confirmOn: 'Turn on',
    appliedToast: function (entries) {
      var n = 0;
      entries.forEach(function (e) { n += e.added.length; });
      return n === 0 ? 'Nothing was added.' : (n === 1 ? '1 item was added to your order.' : n + ' items were added to your orders.');
    }
  };

  function signed(n) { return (n > 0 ? '+' : (n < 0 ? '−' : '')) + Math.abs(n); }
  function money(n) { return '$' + (Math.round(Number(n || 0) * 100) / 100).toFixed(2); }
  function trim(n) { var r = Math.round(n * 10) / 10; return String(r).replace(/\.0$/, ''); }
  function perLabel(per) { return per === 'lb' ? '/lb' : ' per ' + per; }

  function request(method, url, body) {
    var token = document.querySelector('meta[name="csrf-token"]');
    var options = {
      method: method, credentials: 'same-origin',
      headers: { 'Accept': 'application/json', 'X-CSRF-Token': token ? token.getAttribute('content') : '' }
    };
    if (body !== undefined) { options.headers['Content-Type'] = 'application/json'; options.body = JSON.stringify(body); }
    return fetch(url, options).then(function (r) {
      return r.json().then(function (json) { return { ok: r.ok, status: r.status, json: json }; },
        function () { return { ok: false, status: r.status, json: {} }; });
    });
  }

  // "Potatoes" typed by the member -> "POTATOES" (the server folds plurals)
  // a leading minus marks a word the article must not have ("-GREEN")
  function cleanWord(w) {
    w = String(w || '').toUpperCase();
    var avoid = /^[-!]/.test(w), word = w.replace(/[^A-Z0-9#%.\/]+/g, '');
    return word ? (avoid ? '-' + word : word) : '';
  }
  function isAvoid(w) { return String(w).charAt(0) === '-'; }
  function bare(w) { return isAvoid(w) ? String(w).slice(1) : String(w); }
  function sameWord(a, b) { return stem(a) === stem(b); }
  // mirrors RecurringMatch.stem closely enough to tick the right chip
  function stem(w) {
    w = String(w || '').toLowerCase();
    if (/\d|#/.test(w)) return w;
    if (w.length > 4) w = w.replace(/ies$/, 'y');
    w = w.replace(/oes$/, 'o').replace(/(ch|sh)es$/, '$1');
    if (w.length > 3 && /s$/.test(w) && !/ss$/.test(w)) w = w.slice(0, -1);
    return w === 'bagged' ? 'bag' : w;
  }

  // the words an item starts with when it is set up from an article:
  // the product, and the next word when there is one (usually the variety)
  function startWords(a) {
    var words = [];
    a.tokens.forEach(function (t) {
      if (t.kind === 'product' || (t.kind === 'word' && words.length === 1)) words.push(t.text);
    });
    if (!words.length && a.tokens.length) words.push(a.tokens[0].text);
    // bananas: the ripeness stage ("2/3", "4/5") is part of the variety
    if (words.length && stem(words[0]) === 'banana') {
      a.tokens.forEach(function (t) { if (/^\d\/\d$/.test(t.text) && words.indexOf(t.text) < 0) words.push(t.text); });
    }
    return words;
  }
  var MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  // "2026-11-02" -> "2 Nov 2026"
  function shortDate(iso) {
    var m = /^(\d{4})-(\d\d)-(\d\d)/.exec(String(iso || ''));
    return m ? Number(m[3]) + ' ' + MONTHS[Number(m[2]) - 1] + ' ' + m[1] : '';
  }
  // does the article's name have every word of the choice and none it avoids (RecurringMatch fits?)
  function fits(a, choice) {
    var has = function (w) { return a.tokens.some(function (t) { return sameWord(t.text, bare(w)); }); };
    var need = choice.filter(function (w) { return !isAvoid(w); });
    return need.length > 0 && need.every(has) && !choice.filter(isAvoid).some(has);
  }
  // what to search for to find every article of a product: "APPLES" -> "apple", "BERRIES" -> "berr"
  function searchStem(word) {
    var w = String(word || '').toLowerCase(), s = stem(w), n = 0;
    while (n < w.length && n < s.length && w.charAt(n) === s.charAt(n)) n++;
    return n >= 3 ? w.slice(0, n) : w;
  }
  var SIMILAR_SHOWN = 6;
  // what the editor keeps beside each choice: blank (added, nothing picked or typed yet: not saved),
  // picking (the list of similar items is open), from (the article it was picked from: its name gives the chips)
  function newMeta(blank) { return { blank: !!blank, picking: !!blank, from: null, filter: '', more: false }; }

  var App = {
    props: ['dataUrl', 'homeUrl'],
    data: function () {
      return {
        T: T, d: null, error: null, busy: false, toast: null, applying: null,
        confirmOn: false,
        editor: null   // {id, supplier_id, article, choices: [[WORD,...]], quantity, max, limit_type, limit_pct, limit_price, follow, paused}
      };
    },
    computed: {
      suppliersById: function () {
        var out = {};
        (this.d ? this.d.suppliers : []).forEach(function (s) { out[s.id] = s; });
        return out;
      },
      groups: function () {
        var self = this, order = [], by = {};
        this.d.items.forEach(function (item) {
          if (!by[item.supplier_id]) { by[item.supplier_id] = { supplier: self.suppliersById[item.supplier_id] || { name: 'Supplier ' + item.supplier_id }, items: [] }; order.push(item.supplier_id); }
          by[item.supplier_id].items.push(item);
        });
        return order.map(function (id) { return by[id]; });
      },
      pendingAdds: function () {
        var out = [];
        (this.d ? this.d.orders : []).forEach(function (o) {
          o.rows.forEach(function (r) { if (r.status === 'add') out.push({ order: o, row: r }); });
        });
        return out;
      },
      pendingTotal: function () {
        var t = 0;
        this.pendingAdds.forEach(function (p) { t += p.row.cost || 0; });
        return t;
      },
      // editor: chips of the first choice come from the article's name
      editorTokens: function () {
        return this.editor && this.editor.article ? this.editor.article.tokens : [];
      },
      editorSupplier: function () { return this.editor ? (this.suppliersById[this.editor.supplier_id] || { name: '', notes: [] }) : null; },
      editorPer: function () { return this.editor && this.editor.article ? perLabel(this.editor.article.per) : ''; },
      editorWeight: function () {
        var e = this.editor;
        if (!e || !e.article || !e.article.weight_lb) return null;
        return T.amountWeight(trim(e.quantity * e.article.weight_lb), trim(e.max * e.article.weight_lb));
      },
      // what the amount costs: at least x the price now, up to x the price now, and up to x the price limit
      editorCost: function () {
        var e = this.editor;
        if (!e || !e.article || !(e.article.price > 0)) return null;
        var a = e.article, limit = this.editorLimit;
        // the limit is per pound when the weight is known, else per unit
        var limitPerUnit = limit ? (a.per === 'lb' && a.weight_lb ? limit * a.weight_lb : limit) : null;
        return {
          now: T.costNow(money(e.quantity * a.price), money(e.max * a.price)),
          limit: limitPerUnit ? T.costLimit(money(e.max * limitPerUnit), money(limit) + perLabel(a.per)) : '.'
        };
      },
      editorLimit: function () {
        var e = this.editor;
        if (!e || !e.article) return null;
        var base = e.article.compare_price;
        var pct = e.limit_type === 'pct' ? Number(e.limit_pct) : Number(this.d.default_pct);
        return base > 0 && pct > -100 ? base * (1 + pct / 100) : null;
      },
      editorValid: function () {
        var e = this.editor;
        return !!(e && e.article && e.choices.length && e.choices[0].length && !isAvoid(e.choices[0][0]) && e.quantity >= 1 &&
          (e.limit_type !== 'pct' || (e.limit_pct !== '' && Number(e.limit_pct) > -100)));
      }
    },
    created: function () { this.load(); },
    methods: {
      money: money,
      perLabel: perLabel,
      load: function () {
        var self = this;
        this.error = null;
        request('GET', this.dataUrl).then(function (res) {
          if (res.ok) self.d = res.json; else self.error = T.failed;
        }, function () { self.error = T.failed; });
      },
      flash: function (text, bad) {
        var self = this;
        this.toast = { text: text, bad: !!bad };
        clearTimeout(this._toast);
        this._toast = setTimeout(function () { self.toast = null; }, bad ? 7000 : 3500);
      },
      // every save sends the whole list, like the ordering page sends the whole order
      payloadItem: function (item) {
        return {
          id: item.id, supplier_id: item.supplier_id, paused: !!item.paused, choices: item.choices,
          quantity: item.quantity, tolerance: item.tolerance, ref_article_id: item.ref_article_id,
          order_note: item.order_note || null,
          limit_type: item.limit_type, limit_value: item.limit_value, follow: !!item.follow
        };
      },
      put: function (body, done) {
        var self = this;
        this.busy = true;
        return request('PUT', this.d.urls.save, body).then(function (res) {
          self.busy = false;
          if (res.ok) {
            self.d = res.json;
            if (res.json.applied && res.json.applied.length) self.flash(T.appliedToast(res.json.applied));
            else self.flash(T.saved);
            if (done) done();
          } else {
            self.flash(res.json.message || T.failed, true);
          }
        }, function () { self.busy = false; self.flash(T.failed, true); });
      },
      saveItems: function (items, done) {
        return this.put({ items: items.map(this.payloadItem) }, done);
      },

      // ---- mode and default limit ----
      toggleAuto: function () {
        if (this.d.auto) this.put({ auto: false });
        else this.confirmOn = true;
      },
      turnOn: function () {
        var self = this;
        this.put({ auto: true }, function () { self.confirmOn = false; });
      },
      saveDefault: function (ev) {
        var pct = Number(ev.target.value);
        if (!(pct >= 0) || pct === this.d.default_pct) { ev.target.value = this.d.default_pct; return; }
        this.put({ default_pct: pct });
      },

      // ---- preview ----
      rowText: function (r) {
        if (!r.article) return '';
        var a = r.article, parts = [];
        if (r.quantity) {
          parts.push(r.quantity + ' × ' + a.unit + (r.tolerance ? ' (up to ' + (r.quantity + r.tolerance) + ')' : ''));
        }
        parts.push(a.name);
        return parts.join(' ');
      },
      rowDetail: function (r) {
        if (!r.article) return '';
        var a = r.article, parts = [];
        if (r.weight_lb && a.weight_lb && a.unit.toLowerCase().replace(/^1/, '') !== 'lb') parts.push('about ' + trim(r.weight_lb) + ' lb');
        parts.push(money(a.compare_price) + perLabel(r.per === 'lb' && a.weight_lb ? 'lb' : a.unit));
        if (r.status === 'price' && r.limit) parts.push('your limit is ' + money(r.limit) + perLabel(r.per));
        if (r.cost && (r.status === 'add' || r.status === 'have')) parts.push(money(r.cost));
        return parts.join(' · ');
      },
      addCount: function (o) { return o.rows.filter(function (r) { return r.status === 'add'; }).length; },
      applyNow: function (o) {
        var self = this;
        this.applying = o.id;
        request('POST', this.d.urls.apply, { order_id: o.id }).then(function (res) {
          self.applying = null;
          if (res.ok) { self.d = res.json; self.flash(T.appliedToast(res.json.applied || [])); }
          else self.flash(res.json.message || T.failed, true);
        }, function () { self.applying = null; self.flash(T.failed, true); });
      },

      // ---- item list ----
      amountText: function (item) {
        var unit = item.ref.unit, text = item.quantity + ' × ' + unit;
        if (item.tolerance) text += ', up to ' + (item.quantity + item.tolerance);
        if (item.ref.weight_lb && unit.toLowerCase().replace(/^1/, '') !== 'lb') {
          text += ' (' + T.amountWeight(trim(item.quantity * item.ref.weight_lb), trim((item.quantity + item.tolerance) * item.ref.weight_lb)) + ')';
        }
        return text;
      },
      limitText: function (item) {
        var per = perLabel(item.per);
        if (!item.limit) return 'no price limit';
        var text = 'up to ' + money(item.limit) + per;
        var pct = item.limit_type === 'pct' ? item.limit_value : this.d.default_pct;
        text += ' (' + (pct < 0 ? trim(-pct) + '% under ' : trim(pct) + '% over ') + money(item.compare_price) + per + (item.limit_type === 'pct' ? '' : ', your default') + ')';
        return text + (item.follow ? ', follows the price' : '');
      },
      togglePause: function (item) {
        var items = this.d.items.map(function (i) { return i.id === item.id ? Object.assign({}, i, { paused: !i.paused }) : i; });
        this.saveItems(items);
      },
      removeItem: function (item) {
        if (!window.confirm(T.confirmRemove(item.label))) return;
        this.saveItems(this.d.items.filter(function (i) { return i.id !== item.id; }));
      },

      // ---- editor ----
      newItem: function () {
        var open = this.d.suppliers.filter(function (s) { return s.open; })[0];
        var last = this.d.items.length ? this.d.items[this.d.items.length - 1].supplier_id : null;
        this.editor = {
          id: null, supplier_id: last || (open ? open.id : (this.d.suppliers[0] || {}).id), article: null, order_note: '',
          query: '', results: null, searching: false,
          choices: [], quantity: 1, max: 1, limit_type: 'default', limit_pct: this.d.default_pct, limit_price: '',   // limit_price mirrors limit_pct
          follow: false, paused: false, history: null, historyBusy: false, wordInput: {}, avoidInput: {},
          meta: [], similar: null, similarFor: null, similarBusy: false
        };
        this.search();
      },
      editItem: function (item) {
        this.editor = {
          id: item.id, supplier_id: item.supplier_id, order_note: item.order_note || '',
          article: { id: item.ref_article_id, name: item.ref.name, unit: item.ref.unit, price: item.ref.price,
                     weight_lb: item.ref.weight_lb, compare_price: item.compare_price, per: item.per, tokens: item.tokens },
          query: '', results: null, searching: false,
          choices: item.choices.map(function (c) { return c.slice(); }),
          quantity: item.quantity, max: item.quantity + item.tolerance,
          limit_type: item.limit_type, limit_pct: item.limit_type === 'pct' ? item.limit_value : this.d.default_pct,
          limit_price: '',
          follow: !!item.follow, paused: !!item.paused, history: null, historyBusy: false, wordInput: {}, avoidInput: {},
          meta: item.choices.map(function () { return newMeta(); }), similar: null, similarFor: null, similarBusy: false
        };
        this.priceFromPct();
        this.refreshHistory();
      },
      closeEditor: function () { this.editor = null; },
      search: function () {
        var self = this, e = this.editor;
        if (!e || !e.supplier_id) return;
        clearTimeout(this._search);
        this._search = setTimeout(function () {
          var stamp = self._stamp = Date.now();
          e.searching = true;
          request('GET', self.d.urls.articles + '?supplier_id=' + encodeURIComponent(e.supplier_id) + '&q=' + encodeURIComponent(e.query))
            .then(function (res) {
              if (self._stamp !== stamp || self.editor !== e) return;
              e.searching = false;
              e.results = res.ok ? res.json.articles : [];
            }, function () { e.searching = false; e.results = []; });
        }, 250);
      },
      pickArticle: function (a) {
        var e = this.editor;
        e.article = a;
        e.choices = [startWords(a)];
        e.meta = [newMeta()];
        e.similar = null;
        this.priceFromPct();
        this.refreshHistory();
      },
      changeArticle: function () {
        this.editor.article = null;
        this.editor.history = null;
        this.search();
      },
      isAvoid: isAvoid,
      // a price that is not from an open order (or the catalogue) is as old as the last order that listed the article
      priceDate: function (a) { return !a.open && a.last ? T.priceFrom(shortDate(a.last)) : ''; },
      bare: bare,
      hasWord: function (choice, text) { return choice.some(function (w) { return !isAvoid(w) && sameWord(w, text); }); },
      // the words of a choice that are not chips of the article's name
      extraWords: function (choice, index) {
        var tokens = this.tokensFor(index);
        return choice.filter(function (w) { return !isAvoid(w) && !tokens.some(function (t) { return sameWord(t.text, w); }); });
      },
      // the words the article must not have, without their minus
      avoidWords: function (choice) { return choice.filter(isAvoid).map(bare); },
      // keep the words in the order of the article's name, typed words after them, words to avoid last
      orderWords: function (choice, index) {
        var tokens = this.tokensFor(index), out = [], want = choice.filter(function (w) { return !isAvoid(w); });
        tokens.forEach(function (t) { if (want.some(function (w) { return sameWord(w, t.text); })) out.push(t.text); });
        want.forEach(function (w) { if (!out.some(function (o) { return sameWord(o, w); })) out.push(w); });
        choice.filter(isAvoid).forEach(function (w) {
          // a word cannot be both wanted and avoided: the newer one wins, see addWords
          if (!out.some(function (o) { return o === w; })) out.push(w);
        });
        return out;
      },
      toggleWord: function (index, text) {
        var e = this.editor, choice = e.choices[index];
        var next = this.hasWord(choice, text) ? choice.filter(function (w) { return isAvoid(w) || !sameWord(w, text); })
                                              : choice.filter(function (w) { return !(isAvoid(w) && sameWord(bare(w), text)); }).concat([text]);
        if (!next.some(function (w) { return !isAvoid(w); })) return;   // a choice needs a word to look for
        e.choices.splice(index, 1, this.orderWords(next, index));
        this.refreshHistory();
      },
      removeAvoid: function (index, text) {
        var e = this.editor;
        e.choices.splice(index, 1, e.choices[index].filter(function (w) { return !(isAvoid(w) && sameWord(bare(w), text)); }));
        this.refreshHistory();
      },
      // avoid: the words typed are ones the article must not have
      addWords: function (index, avoid) {
        var e = this.editor, box = avoid ? e.avoidInput : e.wordInput;
        var typed = String(box[index] || '').split(/\s+/).map(cleanWord).filter(function (w) { return w; });
        box[index] = '';
        if (!typed.length) return;
        if (avoid) typed = typed.map(function (w) { return '-' + bare(w); });
        var choice = e.choices[index].slice();
        typed.forEach(function (w) {
          // the word replaces its opposite, and is not added twice
          choice = choice.filter(function (c) { return !sameWord(bare(c), bare(w)); });
          choice.push(w);
        });
        if (!choice.some(function (w) { return !isAvoid(w); })) return;
        e.choices.splice(index, 1, this.orderWords(choice, index));
        e.meta[index].blank = false;
        this.refreshHistory();
      },
      // an alternative starts as a list of similar items to pick from
      addChoice: function () {
        var e = this.editor, product = this.productWord();
        e.choices.push(product ? [product] : []);
        e.meta.push(newMeta(true));
        this.loadSimilar();
      },
      removeChoice: function (index) {
        this.editor.choices.splice(index, 1);
        this.editor.meta.splice(index, 1);
        this.refreshHistory();
      },
      preferChoice: function (index) {
        var e = this.editor, c = e.choices.splice(index, 1)[0], m = e.meta.splice(index, 1)[0];
        e.choices.splice(index - 1, 0, c);
        e.meta.splice(index - 1, 0, m);
        this.refreshHistory();
      },

      // ---- picking an alternative from the similar items ----
      // the chips of a choice: the name of the article it was picked from, else of the item's own
      tokensFor: function (index) {
        var m = this.editor.meta[index];
        return m && m.from ? m.from.tokens : this.editorTokens;
      },
      productWord: function () {
        var first = (this.editor.choices[0] || []).filter(function (w) { return !isAvoid(w); })[0];
        return first || (this.editorTokens[0] || {}).text || null;
      },
      // everything of the supplier that has the product in its name, asked for once
      loadSimilar: function () {
        var self = this, e = this.editor, product = this.productWord();
        if (!e || e.similarBusy || (e.similar && e.similarFor === product)) return;
        if (!product) { e.similar = []; return; }
        e.similarBusy = true;
        request('GET', this.d.urls.articles + '?all=1&supplier_id=' + encodeURIComponent(e.supplier_id) + '&q=' + encodeURIComponent(searchStem(product)))
          .then(function (res) {
            if (self.editor !== e) return;
            e.similarBusy = false;
            e.similarFor = product;
            e.similar = res.ok ? res.json.articles : [];
          }, function () { e.similarBusy = false; e.similarFor = product; e.similar = []; });
      },
      // What choice `index` can be picked from: the same product, not already
      // covered by another choice, one row per variety (the pack nearest the
      // item's own first), narrowed by what is typed in the filter.
      similarList: function (index) {
        var e = this.editor, product = this.productWord(), unit = String(e.article.unit).toLowerCase();
        var others = e.choices.filter(function (c, j) { return j !== index && c.length > 1; });
        var rows = (e.similar || []).filter(function (a) {
          return a.tokens.length && sameWord(a.tokens[0].text, product) && !others.some(function (c) { return fits(a, c); });
        }).map(function (a, n) { return { a: a, n: n, rank: String(a.unit).toLowerCase() === unit ? 0 : 1 }; });
        rows.sort(function (x, y) { return x.rank - y.rank || x.n - y.n; });
        var seen = {}, all = [];
        rows.forEach(function (r) {
          var key = startWords(r.a).map(stem).join(' ');
          if (!seen[key]) { seen[key] = true; all.push(r.a); }
        });
        var m = e.meta[index], words = String(m.filter || '').toLowerCase().split(/\s+/).filter(function (w) { return w; });
        var found = all.filter(function (a) { var name = a.name.toLowerCase(); return words.every(function (w) { return name.indexOf(w) >= 0; }); });
        var shown = m.more || words.length ? found : found.slice(0, SIMILAR_SHOWN);
        return { total: all.length, shown: shown, hidden: found.length - shown.length, product: product };
      },
      pickSimilar: function (index, a) {
        var e = this.editor, m = e.meta[index];
        m.from = a; m.blank = false; m.picking = false; m.filter = ''; m.more = false;
        e.choices.splice(index, 1, startWords(a));
        this.refreshHistory();
      },
      openPicker: function (index) {
        this.editor.meta[index].picking = true;
        this.loadSimilar();
      },
      // back to the words: a variety the supplier has not listed
      typeWords: function (index) {
        var m = this.editor.meta[index];
        m.picking = false;
        if (m.blank) { m.blank = false; this.refreshHistory(); }
      },
      step: function (field, by) {
        var e = this.editor;
        if (field === 'quantity') {
          e.quantity = Math.max(1, e.quantity + by);
          if (e.max < e.quantity) e.max = e.quantity;
        } else {
          e.max = Math.max(e.quantity, e.max + by);
        }
        this.refreshHistory();
      },
      setLimitType: function (type) {
        this.editor.limit_type = type;
        this.refreshHistory();
      },
      // The item's own limit is one number, a percentage over the price now;
      // the dollar box shows the same limit and typing in either sets the other.
      priceFromPct: function () {
        var e = this.editor, base = e.article ? e.article.compare_price : 0, pct = Number(e.limit_pct);
        e.limit_price = base > 0 && e.limit_pct !== '' && pct > -100 ? (Math.round(base * (1 + pct / 100) * 100) / 100).toFixed(2) : '';
      },
      pctFromPrice: function () {
        var e = this.editor, base = e.article ? e.article.compare_price : 0, price = Number(e.limit_price);
        e.limit_pct = base > 0 && price > 0 ? Math.round((price / base - 1) * 10000) / 100 : '';
      },
      typedPct: function () { this.editor.limit_type = 'pct'; this.priceFromPct(); this.refreshHistory(); },
      typedPrice: function () { this.editor.limit_type = 'pct'; this.pctFromPrice(); this.refreshHistory(); },
      editorLimitFor: function (type) {
        var e = this.editor, base = e.article ? e.article.compare_price : 0;
        var pct = type === 'pct' ? Number(e.limit_pct) : Number(this.d.default_pct);
        return base > 0 ? base * (1 + pct / 100) : null;
      },
      setOrderNote: function (text) {
        this.editor.order_note = this.editor.order_note === text ? '' : text;
        this.refreshHistory();
      },
      useSuggested: function () {
        var e = this.editor;
        e.limit_type = 'pct';
        e.limit_pct = e.history.range.suggested_pct;
        this.priceFromPct();
        this.refreshHistory();
      },
      draft: function () {
        var e = this.editor;
        return {
          id: e.id, supplier_id: e.supplier_id, paused: e.paused,
          choices: e.choices.filter(function (c, i) { return !e.meta[i].blank && c.some(function (w) { return !isAvoid(w); }); }),
          quantity: e.quantity, tolerance: e.max - e.quantity, ref_article_id: e.article.id,
          order_note: String(e.order_note || '').trim() || null,
          limit_type: e.limit_type,
          limit_value: e.limit_type === 'pct' ? Number(e.limit_pct) : null,
          follow: e.follow
        };
      },
      refreshHistory: function () {
        var self = this, e = this.editor;
        if (!e || !e.article) return;
        clearTimeout(this._history);
        this._history = setTimeout(function () {
          if (self.editor !== e || !self.editorValid) return;
          var stamp = self._hstamp = Date.now();
          e.historyBusy = true;
          request('POST', self.d.urls.history, { item: self.draft() }).then(function (res) {
            if (self._hstamp !== stamp || self.editor !== e) return;
            e.historyBusy = false;
            if (res.ok) e.history = res.json;
          }, function () { e.historyBusy = false; });
        }, 300);
      },
      histAmount: function (r) {
        if (!r.quantity) return r.unit;
        return r.quantity + ' × ' + r.unit + (r.tolerance ? ' (up to ' + (r.quantity + r.tolerance) + ')' : '');
      },
      day: function (iso) {
        var m = /^(\d+)-(\d+)-(\d+)/.exec(iso || '');
        if (!m) return '';
        return Number(m[3]) + ' ' + ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'][Number(m[2]) - 1] + ' ' + m[1];
      },
      logDay: function (iso) { return this.day(iso); },
      saveEditor: function () {
        var self = this, e = this.editor, draft = this.draft();
        var items = this.d.items.map(this.payloadItem), found = false;
        items = items.map(function (i) { if (i.id === e.id && e.id) { found = true; return draft; } return i; });
        if (!found) items.push(draft);
        this.put({ items: items }, function () { self.editor = null; });
      }
    },
    template:
      '<div class="ro">' +
      '  <div class="ro-titlebar">' +
      '    <a class="ro-back" :href="homeUrl">‹ {{ T.back }}</a>' +
      '    <h1 class="ro-title">{{ T.title }}</h1>' +
      '  </div>' +
      '  <p class="ro-intro">{{ T.intro }}</p>' +
      '  <div v-if="error" class="alert alert-danger">{{ error }} <button class="btn btn-small" @click="load">{{ T.retry }}</button></div>' +
      '  <p v-else-if="!d" class="muted">{{ T.loading }}</p>' +
      '  <main v-else>' +

      // ---- mode ----
      '    <section class="ro-card ro-mode" :class="{\'ro-mode-on\': d.auto}">' +
      '      <label class="ro-switch">' +
      '        <button type="button" class="ro-toggle" :class="{on: d.auto}" role="switch" :aria-checked="d.auto ? \'true\' : \'false\'" :disabled="busy" @click="toggleAuto"><i></i></button>' +
      '        <span><strong>{{ T.modeTitle }}</strong><small>{{ d.auto ? T.modeOn : T.modeOff }}</small></span>' +
      '      </label>' +
      '      <div class="ro-default">{{ T.defaultLimit }} <input type="number" min="0" step="5" class="ro-num" :value="d.default_pct" :disabled="busy" @change="saveDefault">{{ T.defaultLimitAfter }}</div>' +
      '    </section>' +

      // ---- preview of the open orders ----
      '    <section>' +
      '      <h2 class="ro-h2">{{ T.previewTitle }}</h2>' +
      '      <p v-if="!d.items.length" class="ro-empty">{{ T.noItemsYet }}</p>' +
      '      <p v-else-if="!d.orders.length" class="ro-empty">{{ T.noOpen }}</p>' +
      '      <div v-for="o in d.orders" :key="o.id" class="ro-card ro-order">' +
      '        <div class="ro-order-head">' +
      '          <div><strong>{{ o.label }}</strong> <small>{{ T.closes(o) }}</small></div>' +
      '          <a :href="o.url">{{ T.openOrder }} ›</a>' +
      '        </div>' +
      '        <ul class="ro-rows">' +
      '          <li v-for="r in o.rows" :key="r.item_id" :class="\'ro-row ro-\' + r.status">' +
      '            <div class="ro-row-item">{{ r.label }}</div>' +
      '            <div class="ro-row-result">' +
      '              <span class="ro-chip" :class="\'ro-chip-\' + r.status">{{ T.status[r.status] || r.status }}</span>' +
      '              <span v-if="r.choice > 0 && r.article" class="ro-chip ro-chip-choice">{{ T.choiceChip(r.choice) }}</span>' +
      '              <span v-if="r.article && r.article.to_add" class="ro-chip ro-chip-choice">{{ T.toAdd }}</span>' +
      '              <div v-if="r.article" class="ro-row-article">{{ rowText(r) }}</div>' +
      '              <small v-if="r.article">{{ rowDetail(r) }}</small>' +
      '            </div>' +
      '          </li>' +
      '        </ul>' +
      '        <div class="ro-order-foot">' +
      '          <span v-if="addCount(o)">{{ T.wouldAdd(addCount(o), money(o.add_total)) }}</span>' +
      '          <span v-else class="muted">{{ T.nothingToAdd }}</span>' +
      '          <button v-if="addCount(o)" type="button" class="btn btn-success" :disabled="applying === o.id || busy" @click="applyNow(o)">{{ applying === o.id ? T.adding : T.addNow }}</button>' +
      '        </div>' +
      '      </div>' +
      '    </section>' +

      // ---- items ----
      '    <section>' +
      '      <div class="ro-h2-row"><h2 class="ro-h2">{{ T.itemsTitle }}</h2><button type="button" class="btn btn-primary" @click="newItem">+ {{ T.addItem }}</button></div>' +
      '      <p v-if="!d.items.length" class="ro-empty">{{ T.noItems }}</p>' +
      '      <div v-for="g in groups" :key="g.supplier.name" class="ro-group">' +
      '        <h3 class="ro-h3">{{ g.supplier.name }}</h3>' +
      '        <div v-for="item in g.items" :key="item.id" class="ro-card ro-item" :class="{\'ro-item-paused\': item.paused}">' +
      '          <div class="ro-item-main">' +
      '            <div class="ro-item-words">' +
      '              <template v-for="(c, i) in item.choices">' +
      '                <span v-if="i > 0" class="ro-then">{{ T.then }}</span>' +
      '                <span class="ro-words"><b v-for="w in c" :key="w" :class="{\'ro-avoid\': isAvoid(w)}">{{ isAvoid(w) ? T.not + \' \' + bare(w) : w }}</b></span>' +
      '              </template>' +
      '              <span v-if="item.paused" class="ro-chip ro-chip-paused">{{ T.status.paused }}</span>' +
      '            </div>' +
      '            <div class="ro-item-facts">{{ amountText(item) }} · {{ limitText(item) }}<template v-if="item.order_note"> · {{ T.onlyOrders(item.order_note) }}</template></div>' +
      '            <small>{{ T.basedOn }} {{ item.ref.name }}</small>' +
      '          </div>' +
      '          <div class="ro-item-actions">' +
      '            <button type="button" class="btn btn-small" @click="editItem(item)">{{ T.edit }}</button>' +
      '            <button type="button" class="btn btn-small" :disabled="busy" @click="togglePause(item)">{{ item.paused ? T.resume : T.pause }}</button>' +
      '            <button type="button" class="btn btn-small btn-link ro-remove" :disabled="busy" @click="removeItem(item)">{{ T.remove }}</button>' +
      '          </div>' +
      '        </div>' +
      '      </div>' +
      '    </section>' +

      // ---- recent runs ----
      '    <section v-if="d.log.length">' +
      '      <h2 class="ro-h2">{{ T.logTitle }}</h2>' +
      '      <ul class="ro-log">' +
      '        <li v-for="(e, i) in d.log" :key="i">' +
      '          <strong>{{ logDay(e.at) }}</strong> · {{ e.order }}<template v-if="e.added.length"> · {{ e.auto ? T.logAuto : T.logManual }}: {{ e.added.join(\'; \') }}</template>' +
      '          <small v-if="e.skipped && e.skipped.length">{{ T.logSkipped }}{{ e.skipped.join(\'; \') }}</small>' +
      '        </li>' +
      '      </ul>' +
      '    </section>' +
      '  </main>' +

      // ---- confirm turning on ----
      '  <div v-if="confirmOn" class="ro-backdrop" @click.self="confirmOn = false">' +
      '    <div class="ro-modal ro-modal-small">' +
      '      <h2 class="ro-h2">{{ T.confirmOnTitle }}</h2>' +
      '      <p v-if="!pendingAdds.length">{{ T.confirmOnNone }}</p>' +
      '      <template v-else>' +
      '        <p>{{ T.confirmOnSome }}</p>' +
      '        <ul class="ro-confirm-list"><li v-for="p in pendingAdds" :key="p.order.id + p.row.item_id">{{ rowText(p.row) }} <small>{{ money(p.row.cost) }} · {{ p.order.label }}</small></li></ul>' +
      '        <p><strong>{{ T.wouldAdd(pendingAdds.length, money(pendingTotal)) }}</strong></p>' +
      '      </template>' +
      '      <div class="ro-modal-foot">' +
      '        <button type="button" class="btn" @click="confirmOn = false">{{ T.cancel }}</button>' +
      '        <button type="button" class="btn btn-success" :disabled="busy" @click="turnOn">{{ busy ? T.saving : T.confirmOn }}</button>' +
      '      </div>' +
      '    </div>' +
      '  </div>' +

      // ---- editor ----
      '  <div v-if="editor" class="ro-backdrop">' +
      '    <div class="ro-modal">' +
      '      <div class="ro-modal-head"><h2 class="ro-h2">{{ editor.id ? T.editorEdit : T.editorNew }}</h2><button type="button" class="ro-close" @click="closeEditor" aria-label="Close">×</button></div>' +

      '      <template v-if="!editor.article">' +
      '        <p class="ro-hint">{{ T.pickHint }}</p>' +
      '        <div class="ro-pick-controls">' +
      '          <select class="ro-select" v-model="editor.supplier_id" :disabled="!!editor.id" @change="search" :aria-label="T.supplier">' +
      '            <option v-for="s in d.suppliers" :key="s.id" :value="s.id">{{ s.name }}</option>' +
      '          </select>' +
      '          <input type="search" class="ro-search" v-model="editor.query" :placeholder="T.searchArticle" @input="search">' +
      '        </div>' +
      '        <p v-if="editor.searching && !editor.results" class="muted">{{ T.searching }}</p>' +
      '        <p v-else-if="editor.results && !editor.results.length" class="ro-empty">{{ T.noArticles }}</p>' +
      '        <ul v-if="editor.results" class="ro-results">' +
      '          <li v-for="a in editor.results" :key="a.id"><button type="button" @click="pickArticle(a)">' +
      '            <span class="ro-result-name">{{ a.name }} <i v-if="a.open" class="ro-chip ro-chip-add">{{ T.inOpenOrder }}</i><i v-else-if="a.catalogue" class="ro-chip ro-chip-choice">{{ T.inCatalogue }}</i></span>' +
      '            <small>{{ a.unit }} · {{ money(a.price) }}<template v-if="a.per === \'lb\' && a.unit.toLowerCase() !== \'lb\'"> · {{ money(a.compare_price) }}/lb</template><template v-if="priceDate(a)"> · {{ priceDate(a) }}</template></small>' +
      '          </button></li>' +
      '        </ul>' +
      '      </template>' +

      '      <template v-else>' +
      '        <div class="ro-based">{{ T.basedOn }} <strong>{{ editor.article.name }}</strong> · {{ editor.article.unit }} · {{ money(editor.article.price) }}' +
      '          <template v-if="editor.article.per === \'lb\'"> · {{ money(editor.article.compare_price) }}/lb</template>' +
      '          <a href="#" @click.prevent="changeArticle">{{ T.change }}</a></div>' +

      '        <h3 class="ro-h3">{{ T.lookFor }}</h3>' +
      '        <p class="ro-hint">{{ T.lookForHint }}</p>' +
      '        <div v-for="(c, i) in editor.choices" :key="i" class="ro-choice">' +
      '          <div class="ro-choice-head"><span>{{ i === 0 ? T.firstChoice : T.alternative(i) }}</span>' +
      '            <span v-if="editor.choices.length > 1" class="ro-choice-tools">' +
      '              <a v-if="i > 0 && !editor.meta[i].picking && !editor.meta[i].from" href="#" @click.prevent="openPicker(i)">{{ T.pickItem }}</a>' +
      '              <a v-if="i > 0 && !editor.meta[i].blank" href="#" @click.prevent="preferChoice(i)">↑ {{ T.moveUp }}</a>' +
      '              <a href="#" @click.prevent="removeChoice(i)">{{ T.removeChoice }}</a>' +
      '            </span></div>' +
      '          <div v-if="editor.meta[i].picking" class="ro-similar">' +
      '            <p class="ro-hint">{{ T.similarHint(editorSupplier.name) }} <a href="#" @click.prevent="typeWords(i)">{{ T.typeInstead }}</a>.</p>' +
      '            <p v-if="!editor.similar" class="muted">{{ T.searching }}</p>' +
      '            <div v-else><template v-for="list in [similarList(i)]" :key="0">' +
      '              <p v-if="!list.total" class="ro-empty">{{ T.similarNone }}</p>' +
      '              <template v-else>' +
      '                <input type="search" class="ro-search ro-similar-filter" v-model="editor.meta[i].filter" :placeholder="T.similarFilter">' +
      '                <p v-if="!list.shown.length" class="ro-empty">{{ T.similarNoMatch }}</p>' +
      '                <ul class="ro-results">' +
      '                  <li v-for="a in list.shown" :key="a.id"><button type="button" @click="pickSimilar(i, a)">' +
      '                    <span class="ro-result-name">{{ a.name }} <i v-if="a.open" class="ro-chip ro-chip-add">{{ T.inOpenOrder }}</i><i v-else-if="a.catalogue" class="ro-chip ro-chip-choice">{{ T.inCatalogue }}</i></span>' +
      '                    <small>{{ a.unit }} · {{ money(a.price) }}<template v-if="a.per === \'lb\' && a.unit.toLowerCase() !== \'lb\'"> · {{ money(a.compare_price) }}/lb</template><template v-if="priceDate(a)"> · {{ priceDate(a) }}</template></small>' +
      '                  </button></li>' +
      '                  <li v-if="list.hidden > 0"><button type="button" class="ro-similar-more" @click="editor.meta[i].more = true">{{ T.similarMore(list.hidden, list.product) }}</button></li>' +
      '                </ul>' +
      '              </template>' +
      '            </template></div>' +
      '          </div>' +
      '          <p v-if="!editor.meta[i].picking && editor.meta[i].from" class="ro-picked">{{ T.pickedFrom }} <strong>{{ editor.meta[i].from.name }}</strong> · {{ editor.meta[i].from.unit }} · {{ money(editor.meta[i].from.price) }}<template v-if="priceDate(editor.meta[i].from)"> ({{ priceDate(editor.meta[i].from) }})</template> <a href="#" @click.prevent="openPicker(i)">{{ T.pickAnother }}</a></p>' +
      '          <div v-if="!editor.meta[i].picking" class="ro-chips">' +
      '            <button v-for="t in tokensFor(i)" :key="t.key" type="button" class="ro-word" :class="[\'ro-word-\' + t.kind, {on: hasWord(c, t.text)}]" @click="toggleWord(i, t.text)">{{ t.text }}</button>' +
      '            <button v-for="w in extraWords(c, i)" :key="\'x\' + w" type="button" class="ro-word ro-word-extra on" @click="toggleWord(i, w)">{{ w }} ×</button>' +
      '            <input type="text" class="ro-word-input" v-model="editor.wordInput[i]" :placeholder="T.addWord" @keydown.enter.prevent="addWords(i)" @blur="addWords(i)">' +
      '            <button v-for="w in avoidWords(c)" :key="\'n\' + w" type="button" class="ro-word ro-word-avoid on" @click="removeAvoid(i, w)">{{ T.not }} {{ w }} ×</button>' +
      '            <input type="text" class="ro-word-input ro-avoid-input" v-model="editor.avoidInput[i]" :placeholder="T.avoidWord" @keydown.enter.prevent="addWords(i, true)" @blur="addWords(i, true)">' +
      '          </div>' +
      '        </div>' +
      '        <p><button type="button" class="btn btn-small" @click="addChoice">+ {{ T.addAlternative }}</button> <small>{{ T.alternativeHint }}</small></p>' +

      '        <h3 class="ro-h3">{{ T.whichOrders }}</h3>' +
      '        <p class="ro-hint">{{ T.whichOrdersHint(editorSupplier.name) }}</p>' +
      '        <div class="ro-chips">' +
      '          <input type="text" class="ro-word-input ro-note-input" v-model="editor.order_note" :placeholder="T.orderNotePlaceholder" maxlength="60" @input="refreshHistory">' +
      '          <button v-for="n in editorSupplier.notes" :key="n" type="button" class="ro-word" :class="{on: editor.order_note === n}" @click="setOrderNote(n)">{{ n }}</button>' +
      '        </div>' +
      '        <h3 class="ro-h3">{{ T.amount }}</h3>' +
      '        <div class="ro-amounts">' +
      '          <div class="ro-stepper"><label>{{ T.atLeast }}</label><div><button type="button" @click="step(\'quantity\', -1)">−</button><b>{{ editor.quantity }}</b><button type="button" @click="step(\'quantity\', 1)">+</button></div></div>' +
      '          <div class="ro-stepper"><label>{{ T.upTo }}</label><div><button type="button" @click="step(\'max\', -1)">−</button><b>{{ editor.max }}</b><button type="button" @click="step(\'max\', 1)">+</button></div></div>' +
      '          <div class="ro-amount-unit">× {{ editor.article.unit }}<small v-if="editorWeight">{{ editorWeight }}</small></div>' +
      '        </div>' +
      '        <p v-if="editorCost" class="ro-cost">{{ editorCost.now }}{{ editorCost.limit }}</p>' +
      '        <p class="ro-hint">{{ T.amountHint }}</p>' +

      '        <h3 class="ro-h3">{{ T.price }}</h3>' +
      '        <p class="ro-price-facts">{{ T.priceNow(money(editor.article.compare_price), editorPer) }}' +
      '          <template v-if="editor.history"> {{ editor.history.range ? T.priceRange(editor.history.range, editorPer, money) : T.priceNoHistory }}</template></p>' +
      '        <p v-if="editor.history && editor.history.range" class="ro-suggest">{{ T.suggested(editor.history.range.suggested_pct) }} <button type="button" class="btn btn-mini" @click="useSuggested">{{ T.useSuggested }}</button></p>' +
      '        <div class="ro-limits">' +
      '          <label><input type="radio" value="default" :checked="editor.limit_type === \'default\'" @change="setLimitType(\'default\')"> {{ T.limitDefault(d.default_pct, editorLimitFor(\'default\') ? money(editorLimitFor(\'default\')) + editorPer : \'\') }}</label>' +
      '          <label class="ro-own"><input type="radio" value="pct" :checked="editor.limit_type === \'pct\'" @change="setLimitType(\'pct\')"> {{ T.limitOwn }} <input type="number" step="5" class="ro-num ro-num-wide" v-model="editor.limit_pct" @input="typedPct">{{ T.limitPct }}<input type="number" min="0" step="0.05" class="ro-num ro-num-wide" v-model="editor.limit_price" @input="typedPrice">{{ editorPer }}<small>{{ T.limitHint }}</small></label>' +
      '          <label class="ro-follow"><input type="checkbox" v-model="editor.follow"> {{ T.follow }}<small>{{ T.followHint }}</small></label>' +
      '        </div>' +

      '        <h3 class="ro-h3">{{ T.wouldHave }} <small v-if="editor.historyBusy">…</small></h3>' +
      '        <p class="ro-hint">{{ T.wouldHaveHint }}</p>' +
      '        <table v-if="editor.history && editor.history.rows.length" class="ro-history">' +
      '          <tr v-for="r in editor.history.rows" :key="r.order_id" :class="\'ro-hr-\' + r.status">' +
      '            <td class="ro-h-day">{{ day(r.day) }}</td>' +
      '            <td>{{ r.name }} <span v-if="r.choice > 0" class="ro-chip ro-chip-choice">{{ T.choiceChip(r.choice) }}</span><small v-if="T.histStatus[r.status]">{{ T.histStatus[r.status] }}</small></td>' +
      '            <td class="ro-h-amount">{{ r.status === \'add\' ? histAmount(r) : \'\' }}</td>' +
      '            <td class="ro-h-price">{{ money(r.compare_price) }}{{ editorPer }}</td>' +
      '            <td class="ro-h-cost">{{ r.status === \'add\' && r.cost !== null ? money(r.cost) : \'\' }}</td>' +
      '          </tr>' +
      '        </table>' +
      '        <p v-else-if="editor.history" class="ro-empty">{{ T.priceNoHistory }}</p>' +
      '      </template>' +

      '      <div class="ro-modal-foot">' +
      '        <button type="button" class="btn" @click="closeEditor">{{ T.cancel }}</button>' +
      '        <button v-if="editor.article" type="button" class="btn btn-success" :disabled="!editorValid || busy" @click="saveEditor">{{ busy ? T.saving : T.save }}</button>' +
      '      </div>' +
      '    </div>' +
      '  </div>' +

      '  <div v-if="toast" class="ro-toast" :class="{\'ro-toast-bad\': toast.bad}">{{ toast.text }}</div>' +
      '</div>'
  };

  function ready(fn) {
    if (document.readyState !== 'loading') fn(); else document.addEventListener('DOMContentLoaded', fn);
  }

  ready(function () {
    var el = document.getElementById('recurring-orders-app');
    if (!el) return;
    if (!window.Vue) {
      el.innerHTML = '<div class="alert alert-danger">Vue failed to load.</div>';
      return;
    }
    Vue.createApp(App, { dataUrl: el.getAttribute('data-url'), homeUrl: el.getAttribute('data-home') }).mount(el);
  });
})();
