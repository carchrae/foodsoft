// Pickup help page (Vue 3): a household that cannot collect its order asks for
// someone to do it and offers an amount. Plain ES5 on purpose (the production
// Uglifier is ES5 only).
//
// Mounted on #pickup-help-app (app/views/pickup_help/show.html.haml). The JSON
// at data-url (PickupHelpSerializer) has the days the household could ask for,
// the open requests of others, and its own requests and offers; every action
// answers with that same structure. The rules live in PickupRequest.
(function () {
  'use strict';

  var T = {
    title: 'Pickup help',
    back: 'Dashboard',
    intro: function (days) { return 'Cannot make it on pickup day? Ask for someone to collect your order and offer them something for it. The amount moves from your account to theirs once you confirm the order arrived, or ' + days + ' days after the pickup day if you do not answer.'; },
    loading: 'Loading…', failed: 'This page could not be loaded.', retry: 'Try again',
    askTitle: 'Ask for help',
    noDays: 'You have no order with a pickup day coming up, so there is nothing to ask for yet.',
    allAsked: 'You have already asked for every pickup day you have an order for.',
    day: 'Pickup day', amount: 'You offer', note: 'Note for whoever picks it up',
    notePlaceholder: 'Where to leave it, when you are home, anything fragile…',
    handover: 'After the pickup',
    handoverDeliver: 'Bring it to my address',
    handoverCar: 'Keep it in your car, I will come and get it from you',
    handoverOther: 'Other (described below)',
    noteOther: 'What should happen after the pickup',
    otherLine: 'After the pickup: see the note.',
    address: 'Address', addressPlaceholder: 'Where to bring it',
    saveAddress: function (has) { return has ? 'Also change my household\'s address to this' : 'Save this as my household\'s address'; },
    deliverTo: 'Bring it to: ',
    carLine: function (r) { return r.mine ? 'They keep it in their car; you go to them for it.' : 'No delivery: keep it in your car, ' + r.household + ' comes to you for it.'; },
    post: 'Post request', posting: 'Posting…',
    alreadyAsked: 'already asked',
    credit: function (c) { return 'Your credit is ' + c + '.'; },
    openTitle: 'Requests you could help with',
    noOpen: 'Nobody is asking for help right now.',
    mineTitle: 'Your requests',
    helpingTitle: 'Pickups you are doing',
    offer: 'I will do it', withdraw: 'I cannot do it after all', cancel: 'Cancel request',
    delivered: 'Yes, I have it', notDelivered: 'No, I did not get it',
    confirmQuestion: function (r) { return 'Did you get your order? ' + r.helper + ' gets ' + money(r.amount) + ' when you confirm.'; },
    confirmTake: function (r) {
      var after = r.handover === 'car' ? ' You keep it in your car and they come to you for it.' :
        r.handover === 'other' ? ' After the pickup: “' + (r.note || '') + '”.' : ' You bring it to ' + r.address + '.';
      return 'Offer to pick up the order of ' + r.household + ' on ' + r.pickup_human + ' for ' + money(r.amount) + '?' + after + ' You will get a reminder that morning.';
    },
    confirmCancel: 'Cancel this request?',
    confirmWithdraw: 'Step back from this pickup? The request goes back to open and the household is told.',
    confirmNo: 'Report that you did not get the order? Nothing is paid, and both of you get an email to sort it out.',
    forHousehold: function (r) { return 'for ' + r.household; },
    orders: 'Orders: ',
    contact: 'Reach them: ',
    status: {
      open: 'Waiting for someone', taken: 'Arranged', paid: 'Paid', disputed: 'Reported as not delivered', cancelled: 'Cancelled',
      expired: 'Nobody took it'
    },
    statusLine: function (r) {
      if (r.status === 'open') return r.past ? '' : 'Nobody has offered yet.';
      if (r.status === 'taken') {
        var who = r.mine ? r.helper + ' will pick it up.' : 'You are picking it up.';
        return who + (r.past || r.can.confirm ? ' Counts as delivered after ' + r.confirm_by_human + ' if there is no answer.' : '');
      }
      if (r.status === 'paid') return money(r.amount) + (r.mine ? ' paid to ' + r.helper : ' paid to you') + (r.auto ? ' (no answer in time, so it counted as delivered).' : '.');
      if (r.status === 'disputed') return 'Nothing was paid. Please get in touch with each other.';
      return '';
    },
    done: { created: 'Your request is posted.', taken: 'Thank you! The household has been told.', withdrawn: 'The request is open again.',
            cancelled: 'The request is cancelled.', paid: 'Confirmed and paid.', disputed: 'Reported. Nothing was paid.' }
  };

  function money(n) { return '$' + (Math.round(Number(n || 0) * 100) / 100).toFixed(2); }

  function request(method, url, body) {
    var token = document.querySelector('meta[name="csrf-token"]');
    var options = { method: method, credentials: 'same-origin',
                    headers: { 'Accept': 'application/json', 'X-CSRF-Token': token ? token.getAttribute('content') : '' } };
    if (body !== undefined) { options.headers['Content-Type'] = 'application/json'; options.body = JSON.stringify(body); }
    return fetch(url, options).then(function (r) {
      return r.json().then(function (json) { return { ok: r.ok, json: json }; }, function () { return { ok: false, json: {} }; });
    });
  }

  var RequestCard = {
    props: ['r', 'busy', 'highlight'],
    emits: ['act'],
    data: function () { return { T: T }; },
    computed: {
      chip: function () { return this.r.status === 'open' && this.r.past ? 'expired' : this.r.status; }
    },
    methods: { money: money },
    template:
      '<div class="ph-card ph-request" :class="[\'ph-\' + chip, {\'ph-highlight\': highlight}]" :id="\'request-\' + r.id">' +
      '  <div class="ph-request-main">' +
      '    <div class="ph-request-head"><strong>{{ r.pickup_human }}</strong> <span v-if="!r.mine">{{ T.forHousehold(r) }}</span>' +
      '      <span class="ph-chip" :class="\'ph-chip-\' + chip">{{ T.status[chip] }}</span></div>' +
      '    <div class="ph-request-line">{{ T.statusLine(r) }}</div>' +
      '    <small v-if="r.orders.length">{{ T.orders }}{{ r.orders.join(\', \') }}</small>' +
      '    <small v-if="r.handover === \'car\'">{{ T.carLine(r) }}</small>' +
      '    <small v-else-if="r.handover === \'other\'">{{ T.otherLine }}</small>' +
      '    <small v-else-if="r.address">{{ T.deliverTo }}{{ r.address }}</small>' +
      '    <small v-if="r.note" class="ph-note">“{{ r.note }}”</small>' +
      '    <small v-if="r.contact && (r.contact.emails.length || r.contact.phone) && (r.status === \'taken\' || r.status === \'disputed\')">{{ T.contact }}{{ r.contact.emails.concat(r.contact.phone ? [r.contact.phone] : []).join(\', \') }}</small>' +
      '    <div v-if="r.can.confirm" class="ph-confirm">' +
      '      <p>{{ T.confirmQuestion(r) }}</p>' +
      '      <button type="button" class="btn btn-success" :disabled="busy" @click="$emit(\'act\', r, \'confirm\', {delivered: true})">{{ T.delivered }}</button>' +
      '      <button type="button" class="btn" :disabled="busy" @click="$emit(\'act\', r, \'confirm\', {delivered: false}, T.confirmNo)">{{ T.notDelivered }}</button>' +
      '    </div>' +
      '  </div>' +
      '  <div class="ph-request-side">' +
      '    <div class="ph-amount">{{ money(r.amount) }}</div>' +
      '    <button v-if="r.can.take" type="button" class="btn btn-success" :disabled="busy" @click="$emit(\'act\', r, \'take\', {}, T.confirmTake(r))">{{ T.offer }}</button>' +
      '    <button v-if="r.can.withdraw" type="button" class="btn btn-small" :disabled="busy" @click="$emit(\'act\', r, \'withdraw\', {}, T.confirmWithdraw)">{{ T.withdraw }}</button>' +
      '    <button v-if="r.can.cancel" type="button" class="btn btn-small" :disabled="busy" @click="$emit(\'act\', r, \'cancel\', {}, T.confirmCancel)">{{ T.cancel }}</button>' +
      '  </div>' +
      '</div>'
  };

  var App = {
    components: { RequestCard: RequestCard },
    props: ['dataUrl', 'homeUrl', 'focus'],
    data: function () {
      return { T: T, d: null, error: null, busy: false, toast: null, form: { pickup: '', amount: '', note: '', handover: 'deliver', address: null, save_address: false } };
    },
    computed: {
      freeDays: function () { return this.d.days.filter(function (x) { return !x.asked; }); },
      // the typed address is not the one on file
      addressChanged: function () {
        var typed = String(this.form.address || '').trim();
        return !!typed && typed !== (this.d.address || '');
      },
      canPost: function () {
        var f = this.form;
        return !!f.pickup && Number(f.amount) > 0 && Number(f.amount) <= this.d.max_amount &&
          (f.handover === 'deliver' ? !!String(f.address || '').trim() : f.handover !== 'other' || !!String(f.note || '').trim());
      }
    },
    created: function () { this.load(); },
    methods: {
      money: money,
      take: function (json) {
        this.d = json;
        // the household's address, until the member types another
        if (this.form.address === null) {
          this.form.address = json.address || '';
          this.form.save_address = !json.address;   // none on file yet: keep what they type
        }
        var free = this.freeDays;
        if (!free.some(function (x) { return x.date === this.form.pickup; }, this)) this.form.pickup = free.length ? free[0].date : '';
      },
      load: function () {
        var self = this;
        this.error = null;
        request('GET', this.dataUrl).then(function (res) {
          if (!res.ok) { self.error = T.failed; return; }
          self.take(res.json);
          if (self.focus) setTimeout(function () {
            var el = document.getElementById('request-' + self.focus);
            if (el && el.scrollIntoView) el.scrollIntoView({ block: 'center' });
          }, 50);
        }, function () { self.error = T.failed; });
      },
      flash: function (text, bad) {
        var self = this;
        this.toast = { text: text, bad: !!bad };
        clearTimeout(this._toast);
        this._toast = setTimeout(function () { self.toast = null; }, bad ? 7000 : 3500);
      },
      send: function (url, body, after) {
        var self = this;
        this.busy = true;
        request('POST', url, body).then(function (res) {
          self.busy = false;
          if (res.json.days) self.take(res.json);   // refusals carry fresh data too
          if (res.ok) { self.flash(T.done[res.json.done] || ''); if (after) after(); }
          else self.flash(res.json.message || T.failed, true);
        }, function () { self.busy = false; self.flash(T.failed, true); });
      },
      post: function () {
        var self = this;
        this.send(this.d.urls.create, { pickup: this.form.pickup, amount: this.form.amount, note: this.form.note,
                                      handover: this.form.handover, address: this.form.address,
                                      save_address: this.form.handover === 'deliver' && this.addressChanged && this.form.save_address },
          function () { self.form.amount = ''; self.form.note = ''; });
      },
      act: function (r, action, body, question) {
        if (question && !window.confirm(question)) return;
        this.send(this.d.urls.action + r.id + '/' + action, body || {});
      }
    },
    template:
      '<div class="ph">' +
      '  <div class="ph-titlebar"><a class="ph-back" :href="homeUrl">‹ {{ T.back }}</a><h1 class="ph-title">{{ T.title }}</h1></div>' +
      '  <div v-if="error" class="alert alert-danger">{{ error }} <button class="btn btn-small" @click="load">{{ T.retry }}</button></div>' +
      '  <p v-else-if="!d" class="muted">{{ T.loading }}</p>' +
      '  <main v-else>' +
      '    <p class="ph-intro">{{ T.intro(d.confirm_days) }}</p>' +

      '    <section v-if="d.helping.length">' +
      '      <h2 class="ph-h2">{{ T.helpingTitle }}</h2>' +
      '      <request-card v-for="r in d.helping" :key="r.id" :r="r" :busy="busy" :highlight="r.id === focus" @act="act"></request-card>' +
      '    </section>' +

      '    <section v-if="d.mine.length">' +
      '      <h2 class="ph-h2">{{ T.mineTitle }}</h2>' +
      '      <request-card v-for="r in d.mine" :key="r.id" :r="r" :busy="busy" :highlight="r.id === focus" @act="act"></request-card>' +
      '    </section>' +

      '    <section>' +
      '      <h2 class="ph-h2">{{ T.openTitle }}</h2>' +
      '      <p v-if="!d.open.length" class="ph-empty">{{ T.noOpen }}</p>' +
      '      <request-card v-for="r in d.open" :key="r.id" :r="r" :busy="busy" :highlight="r.id === focus" @act="act"></request-card>' +
      '    </section>' +

      '    <section>' +
      '      <h2 class="ph-h2">{{ T.askTitle }}</h2>' +
      '      <p v-if="!freeDays.length" class="ph-empty">{{ d.days.length ? T.allAsked : T.noDays }}</p>' +
      '      <form v-else class="ph-card ph-form" @submit.prevent="post">' +
      '        <label><span>{{ T.day }}</span>' +
      '          <select v-model="form.pickup"><option v-for="x in freeDays" :key="x.date" :value="x.date">{{ x.human }} · {{ x.orders.join(\', \') }}</option></select></label>' +
      '        <label><span>{{ T.amount }}</span>' +
      '          <span class="ph-money">$<input type="number" min="1" :max="d.max_amount" step="1" v-model="form.amount" inputmode="decimal"></span>' +
      '          <small>{{ T.credit(money(d.credit)) }}</small></label>' +
      '        <div class="ph-wide ph-handover"><span class="ph-label">{{ T.handover }}</span>' +
      '          <label class="ph-radio"><input type="radio" value="deliver" v-model="form.handover"> {{ T.handoverDeliver }}</label>' +
      '          <input v-if="form.handover === \'deliver\'" type="text" class="ph-address" maxlength="255" v-model="form.address" :placeholder="T.addressPlaceholder" :aria-label="T.address">' +
      '          <label v-if="form.handover === \'deliver\' && addressChanged" class="ph-radio ph-save-address"><input type="checkbox" v-model="form.save_address"> {{ T.saveAddress(!!d.address) }}</label>' +
      '          <label class="ph-radio"><input type="radio" value="car" v-model="form.handover"> {{ T.handoverCar }}</label>' +
      '          <label class="ph-radio"><input type="radio" value="other" v-model="form.handover"> {{ T.handoverOther }}</label>' +
      '        </div>' +
      '        <label class="ph-wide"><span>{{ form.handover === \'other\' ? T.noteOther : T.note }}</span><textarea v-model="form.note" rows="2" maxlength="500" :required="form.handover === \'other\'" :placeholder="form.handover === \'other\' ? \'\' : T.notePlaceholder"></textarea></label>' +
      '        <div class="ph-wide"><button type="submit" class="btn btn-primary" :disabled="!canPost || busy">{{ busy ? T.posting : T.post }}</button></div>' +
      '      </form>' +
      '    </section>' +
      '  </main>' +
      '  <div v-if="toast" class="ph-toast" :class="{\'ph-toast-bad\': toast.bad}">{{ toast.text }}</div>' +
      '</div>'
  };

  function ready(fn) {
    if (document.readyState !== 'loading') fn(); else document.addEventListener('DOMContentLoaded', fn);
  }

  ready(function () {
    var el = document.getElementById('pickup-help-app');
    if (!el) return;
    if (!window.Vue) { el.innerHTML = '<div class="alert alert-danger">Vue failed to load.</div>'; return; }
    Vue.createApp(App, { dataUrl: el.getAttribute('data-url'), homeUrl: el.getAttribute('data-home'),
                         focus: Number(el.getAttribute('data-request')) || 0 }).mount(el);
  });
})();
