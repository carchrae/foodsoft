# Recurring orders: items a household wants on every order of a supplier.
#
# Each item says what to look for (RecurringMatch: words in order of
# preference), how much (quantity + tolerance in units of the article it was
# set up from) and a price limit. When an order opens, RecurringOrder finds the
# matching article and puts it in the household's order, through the same
# GroupOrder#save_ordering_changes! the ordering pages use.
#
# Only articles that are in the order are matched, whatever "user-can-add" in
# its note lets members do by hand. An order with "user-can-add-recurring" in
# its note also offers the catalogue articles members could add
# (OrderCatalogueSerializer.addable): a pick among those is added to the order
# first. For suppliers whose orders start with part of the catalogue (Purity),
# not for lists that are the whole offer (Discovery produce).
#
# Two modes per household: preview (the default; the page only shows what
# would be added to the open orders) and automatic ("auto": items are added to
# the open orders now and to each new order when it opens).
#
# Everything is kept in the ordergroup's settings (settings.recurring_orders),
# so there is no table and no migration:
#
#   {'auto' => false, 'default_pct' => 30,
#    'items' => [{'id', 'supplier_id', 'paused', 'choices' => [['POTATO', 'RUSSET'], ['ONION', '-GREEN']],  # "-" = not this word
#                 'order_note' => 'Produce',   # optional: only orders whose note contains this
#                 'quantity', 'tolerance',
#                 'ref' => {'article_id', 'name', 'unit', 'order_number', 'weight_lb', 'price'},
#                 'limit_type' => 'default' | 'pct', 'limit_value' => percent over ref price, 'follow'}],
#                 # one stored limit: the page also shows and takes it in dollars (ref price x (1 + percent))
#    'applied' => {order id => [item ids]},   # an item is added to an order once
#    'log' => [{'at', 'order_id', 'order', 'auto', 'added' => [...], 'skipped' => [...]}]}
#
# A plain Ruby class on purpose (see doc/modern-ui.md): the only existing code
# it touches is the one-line hook in Order.
class RecurringOrder
  KEY = 'recurring_orders'.freeze
  DEFAULT_PCT = 30
  HISTORY_MONTHS = 12
  LOG_SIZE = 12
  # gives the coordinator a moment to fix the article list of a new order
  ORDER_OPENED_DELAY = 2.minutes
  # share of the past year's prices the suggested limit lets through
  SUGGEST_SHARE = 0.9
  # the order's note lets recurring items add catalogue articles to the order
  CAN_ADD_NOTE = /user-can-add-recurring/i
  CATALOGUE_ROWS = 1000
  ORDER_SAVED_MESSAGE = 'Your order has been saved.  Here is a copy for your records.'.freeze

  class Invalid < StandardError; end

  attr_reader :ordergroup

  def initialize(ordergroup)
    @ordergroup = ordergroup
    stored = ordergroup.settings[KEY]
    @data = stored.is_a?(Hash) ? stored.deep_dup : {}
    @data['auto'] = !!@data['auto']
    @data['default_pct'] = (@data['default_pct'] || DEFAULT_PCT).to_f
    @data['items'] = Array(@data['items'])
    @data['applied'] ||= {}
    @data['log'] = Array(@data['log'])
  end

  def auto?
    @data['auto']
  end

  def default_pct
    @data['default_pct']
  end

  def items
    @data['items']
  end

  def log
    @data['log']
  end

  def save!
    @ordergroup.settings[KEY] = @data
  end

  # ---- editing ---------------------------------------------------------------------

  # params: {'auto', 'default_pct', 'items' => [...]} as sent by the page. Raises Invalid.
  def update!(params)
    params = params.to_h.with_indifferent_access
    @data['auto'] = [true, 'true', 1, '1'].include?(params[:auto]) if params.key?(:auto)
    if params.key?(:default_pct)
      pct = params[:default_pct].to_f
      raise Invalid, 'The default price limit must be between 0% and 1000%.' unless pct >= 0 && pct <= 1000
      @data['default_pct'] = pct
    end
    if params.key?(:items)
      list = params[:items]
      list = list.values if list.is_a?(Hash)
      stored = items.index_by { |i| i['id'] }
      @data['items'] = Array(list).map { |raw| clean_item(raw.to_h.with_indifferent_access, stored) }
    end
    save!
  end

  # the reference an item stores about the article it was set up from
  def self.reference_for(article)
    {
      'article_id' => article.id, 'name' => article.name.to_s.gsub(RecurringMatch::UNAVAILABLE, '').squish,
      'unit' => article.unit.to_s, 'order_number' => article.order_number.to_s,
      'weight_lb' => RecurringMatch.article_weight_lb(article).try(:round, 4),
      'price' => article.fc_price.to_f.round(2),
    }
  end

  # ---- what an order would get -----------------------------------------------------

  # One row per item of the order's supplier, in the member's order:
  #   status 'add'    would be / was added: article, quantity, tolerance
  #          'have'   the household's order already has an article that fits
  #          'done'   was added to this order before (and removed since)
  #          'paused', 'none', 'price', 'big', 'unit': not added, with the article that came closest
  def plan(order)
    mine_items = items.select { |i| self.class.for_order?(i, order) }
    candidates = self.class.candidates(order) + self.class.catalogue_candidates(order, mine_items.reject { |i| i['paused'] })
    group_order = order.group_orders.where(ordergroup_id: @ordergroup.id).first
    mine = {}
    if group_order
      group_order.group_order_articles.each { |goa| mine[goa.order_article_id] = goa if goa.quantity > 0 || goa.tolerance > 0 }
    end
    done = Array(@data['applied'][order.id.to_s])
    taken = []
    mine_items.map do |item|
      next row(item, 'paused') if item['paused']
      reference = self.class.reference(item)
      choices = item['choices'].map { |c| RecurringMatch.choice(c, reference.first_key) }
      have = candidates.find { |c| c.payload && mine[c.payload.id] && choices.any? { |choice| c.fits?(choice) } }
      if have
        goa = mine[have.payload.id]
        next row(item, 'have', have, quantity: goa.quantity, tolerance: goa.tolerance)
      end
      pick = RecurringMatch.pick(reference, {choices: choices, quantity: item['quantity'], tolerance: item['tolerance'],
                                             limit: limit_for(item)}, candidates, taken)
      taken << pick.candidate if pick.status == :add
      status = pick.status.to_s
      status = 'done' if status == 'add' && done.include?(item['id'])
      row(item, status, pick.candidate, quantity: pick.quantity, tolerance: pick.tolerance, choice: pick.choice)
    end
  end

  # Puts the 'add' rows of the plan in the household's order. Returns the log entry, nil when there was nothing to do.
  def apply!(order, user, auto: false)
    return nil unless order.open? && !order.stockit? && order.starts <= Time.now
    rows = plan(order)
    adds = rows.select { |r| r[:status] == 'add' }
    update_followed_prices(rows) if auto
    skipped = rows.select { |r| %w[none price big unit].include?(r[:status]) }
    if adds.empty?
      save! if auto
      return nil
    end

    group_order = order.group_orders.where(ordergroup_id: @ordergroup.id).first ||
                  order.group_orders.build(ordergroup: @ordergroup)
    group_order.order = order
    # catalogue articles go into the order first; one that cannot (no price, gone since) is left out
    created = []
    unlisted = adds.reject { |r| list_article(order, r, created) }
    adds -= unlisted
    failed = []
    begin
      save_rows(group_order, adds, user) if adds.any?
    rescue GroupOrder::InsufficientFunds
      # not enough credit for everything: take the items one at a time, in the member's order
      group_order = order.group_orders.where(ordergroup_id: @ordergroup.id).first ||
                    order.group_orders.build(ordergroup: @ordergroup)
      group_order.order = order
      adds.each do |r|
        begin
          save_rows(group_order, [r], user)
          group_order = GroupOrder.find(group_order.id)
          group_order.order = order
        rescue GroupOrder::InsufficientFunds
          failed << r
          group_order = order.group_orders.where(ordergroup_id: @ordergroup.id).first ||
                        order.group_orders.build(ordergroup: @ordergroup)
          group_order.order = order
        end
      end
    end
    added = adds - failed
    # a catalogue article put in the order for an item that then was not ordered
    created.each do |order_article|
      begin
        order_article.destroy unless GroupOrderArticle.where(order_article_id: order_article.id).exists?
      rescue StandardError => e
        Rails.logger.error("RecurringOrder#apply!: removing order article #{order_article.id}: #{e.class}: #{e.message}")
      end
    end

    @data['applied'][order.id.to_s] = (Array(@data['applied'][order.id.to_s]) + added.map { |r| r[:item_id] }).uniq
    prune_applied
    entry = {
      'at' => Time.now.iso8601, 'order_id' => order.id, 'order' => OrderCatalogueSerializer.order_label(order), 'auto' => auto,
      # both by name, as they are read in the email and the log
      'added' => added.sort_by { |r| r[:article][:name].to_s.downcase }
                      .map { |r| "#{r[:quantity]} x #{r[:article][:name]} (#{r[:article][:unit]})" },
      'skipped' => (skipped.map { |r| "#{r[:label]}: #{self.class.reason(r)}" } +
                    failed.map { |r| "#{r[:label]}: not enough credit" } +
                    unlisted.map { |r| "#{r[:label]}: #{r[:article][:name]} could not be added to the order" })
                   .sort_by(&:downcase),
    }
    # a retry that fails the same way (still not enough credit) is not worth a second line
    last = log.first
    repeat = added.empty? && last && last['order_id'] == order.id && last['added'].empty? && last['skipped'] == entry['skipped']
    @data['log'] = ([entry] + log).first(LOG_SIZE) unless repeat
    save!
    announce(order, entry) if added.any?
    entry
  end

  # ---- price history and what an item would have matched ---------------------------

  # For a draft item: every finished order of the supplier in the past year
  # that listed something fitting, with the article picked and its price; the
  # price range; and the limit that would have let SUGGEST_SHARE of them through.
  def history(item)
    item = clean_item(item.to_h.with_indifferent_access, items.index_by { |i| i['id'] })
    reference = self.class.reference(item)
    choices = item['choices'].map { |c| RecurringMatch.choice(c, reference.first_key) }
    limit = limit_for(item)
    orders = Order.where(supplier_id: item['supplier_id'], state: %w[finished closed])
                  .where('orders.ends > ?', HISTORY_MONTHS.months.ago).reorder('orders.ends DESC').to_a
                  .select { |order| self.class.for_order?(item, order) }
    # narrow the rows in SQL by the start of each product word (folded plurals share it)
    patterns = choices.map { |choice| "#{choice[:leading] ? '' : '%'}#{choice[:need].first.to_s[0, 4]}%" }.uniq
    name_sql = patterns.map { 'articles.name ILIKE ?' }.join(' OR ')
    by_order = OrderArticle.unscoped.includes(:article, :article_price).joins(:article)
                           .where(order_id: orders.map(&:id)).where(name_sql, *patterns)
                           .group_by(&:order_id)
    rows = orders.map do |order|
      candidates = (by_order[order.id] || []).map { |oa| self.class.candidate(oa) }.compact
      pick = RecurringMatch.pick(reference, {choices: choices, quantity: item['quantity'], tolerance: item['tolerance'], limit: nil}, candidates)
      next nil if pick.status == :none
      c = pick.candidate
      {
        order_id: order.id, day: (order.pickup || order.ends).try(:to_date).try(:iso8601),
        status: (pick.status == :add && limit && c.compare_price > limit + 0.0001) ? 'price' : pick.status.to_s,
        choice: pick.choice, name: c.name.gsub(RecurringMatch::UNAVAILABLE, '').squish, unit: c.unit,
        quantity: pick.quantity, tolerance: pick.tolerance,
        weight_lb: c.weight_lb && pick.quantity ? (pick.quantity * c.weight_lb).round(2) : nil,
        price: c.price.round(2), compare_price: c.compare_price.round(2),
        cost: pick.quantity ? (pick.quantity * c.price).round(2) : nil,
      }
    end.compact
    prices = rows.map { |r| r[:compare_price] }.sort
    base = reference.compare_price
    range = nil
    if prices.any? && base > 0
      p90 = prices[[(SUGGEST_SHARE * prices.length).ceil - 1, 0].max]
      range = {
        min: prices.first, max: prices.last, median: prices[prices.length / 2], count: prices.length,
        min_pct: ((prices.first / base - 1) * 100).round, max_pct: ((prices.last / base - 1) * 100).round,
        suggested_pct: [10, (((p90 / base - 1) * 100) / 5.0).ceil * 5].max,
      }
    end
    {rows: rows, range: range, base: base.round(2), per: reference.weight_lb ? 'lb' : reference.unit,
     limit: limit && limit.round(2), reference: item['ref']}
  end

  # ---- class level -----------------------------------------------------------------

  # Hook for a new order (Order after_commit): the items are added a little later, by RecurringOrderJob.
  def self.order_opened(order)
    return if order.stockit?
    # an order created ahead of time gets its items when it starts
    wait = [order.starts.to_f - Time.now.to_f, 0].max + (Rails.env.development? ? 1 : ORDER_OPENED_DELAY)
    Resque.enqueue_in(wait.ceil, RecurringOrderJob, FoodsoftConfig.scope, order.id)
  rescue StandardError => e
    Rails.logger.error("RecurringOrder.order_opened(#{order.try(:id)}): #{e.class}: #{e.message}")
  end

  # Adds the items of every household in automatic mode to a newly opened order.
  def self.run_for_order(order_id)
    order = Order.find_by(id: order_id)
    return unless order && order.open? && !order.stockit?
    # the start was moved since the job was queued: come back then
    return order_opened(order) if order.starts && order.starts > Time.now
    ordergroups_with_items.each do |ordergroup|
      begin
        recurring = new(ordergroup)
        next unless recurring.auto? && !ordergroup.not_enough_apples?
        recurring.apply!(order, ordergroup.users.first, auto: true)
      rescue StandardError => e
        Rails.logger.error("RecurringOrder.run_for_order(#{order_id}) group #{ordergroup.id}: #{e.class}: #{e.message}")
      end
    end
  end

  def self.ordergroups_with_items
    # read from the settings table itself: RailsSettings::Settings.where(var: ...) returned nothing for group settings
    Ordergroup.where("groups.id IN (SELECT thing_id FROM settings WHERE var = ? AND thing_type = 'Group')", KEY).to_a
  end

  def self.candidates(order)
    order.order_articles.includes(:article, :article_price).map { |oa| candidate(oa) }.compact
  end

  # may recurring items bring catalogue articles into this order
  def self.can_add?(order)
    !order.stockit? && order.open? && !!(order.note.to_s =~ CAN_ADD_NOTE)
  end

  # The catalogue articles the items could mean, on orders that allow adding
  # them: narrowed in SQL by the start of each product word (folded plurals share it).
  def self.catalogue_candidates(order, items)
    return [] unless can_add?(order)
    patterns = items.flat_map do |item|
      Array(item['choices']).map { |c| "%#{RecurringMatch.choice(c)[:need].first.to_s[0, 4]}%" }
    end.uniq - ['%%']
    return [] if patterns.empty?
    OrderCatalogueSerializer.addable(order)
                            .where(patterns.map { 'articles.name ILIKE ?' }.join(' OR '), *patterns)
                            .limit(CATALOGUE_ROWS).map do |article|
      begin
        candidate = RecurringMatch::Candidate.new(article, article.fc_price)
        candidate.to_add = true
        candidate
      rescue StandardError
        nil
      end
    end.compact
  end

  def self.candidate(order_article)
    article = order_article.article
    return nil unless article
    RecurringMatch::Candidate.new(article, order_article.price.fc_price, order_article)
  rescue StandardError
    nil
  end

  def self.reference(item)
    ref = item['ref'] || {}
    RecurringMatch::Reference.new(ref['article_id'], ref['name'], ref['unit'], ref['order_number'].presence,
                                  ref['weight_lb'].presence && ref['weight_lb'].to_f, ref['price'].to_f)
  end

  # is the item meant for this order: its supplier, and the order's note has the item's word when it gives one
  def self.for_order?(item, order)
    return false unless item['supplier_id'].to_i == order.supplier_id
    word = item['order_note'].to_s.strip.downcase
    word.empty? || order.note.to_s.downcase.include?(word)
  end

  def self.reason(row)
    article = row[:article]
    per = row[:per] == 'lb' ? '/lb' : " per #{row[:per]}"
    case row[:status]
    when 'none' then 'nothing matched'
    when 'price' then "#{article[:name]} is $#{format('%.2f', article[:compare_price])}#{per}, over the limit of $#{format('%.2f', row[:limit])}"
    when 'big' then "one #{article[:unit]} of #{article[:name]} is more than the maximum"
    when 'unit' then "#{article[:name]} is sold by #{article[:unit]}, which cannot be compared"
    else row[:status]
    end
  end

  # the price (per pound when the weight is known, else per unit) an item accepts up to; nil for no limit
  def limit_for(item)
    base = self.class.reference(item).compare_price
    return nil unless base > 0
    pct = item['limit_type'] == 'pct' ? item['limit_value'].to_f : default_pct
    base * (1 + pct / 100)
  end

  def item_label(item)
    item['choices'].map { |c| Array(c).map { |w| w.to_s.start_with?('-') ? "not #{w.to_s[1..-1]}" : w }.join(' ') }.join(', then ')
  end

  private

  def row(item, status, candidate = nil, quantity: nil, tolerance: nil, choice: nil)
    reference = self.class.reference(item)
    out = {item_id: item['id'], label: item_label(item), status: status, choice: choice,
           per: reference.weight_lb ? 'lb' : reference.unit, limit: limit_for(item).try(:round, 2)}
    if candidate
      out[:article] = {
        order_article_id: candidate.payload.try(:id), article_id: candidate.article.id, to_add: !!candidate.to_add, name: candidate.name.gsub(RecurringMatch::UNAVAILABLE, '').squish,
        unit: candidate.unit, price: candidate.price.round(2), compare_price: candidate.compare_price.round(2),
        weight_lb: candidate.weight_lb.try(:round, 3),
      }
      if quantity
        out[:quantity] = quantity
        out[:tolerance] = tolerance.to_i
        out[:cost] = (quantity * candidate.price).round(2)
        out[:weight_lb] = candidate.weight_lb && (quantity * candidate.weight_lb).round(2)
        out[:max_weight_lb] = candidate.weight_lb && ((quantity + tolerance.to_i) * candidate.weight_lb).round(2)
      end
    end
    out
  end

  # Makes sure the article of an 'add' row is in the order; false when it cannot be.
  # A catalogue article is added the way OrderingController#add_article does it.
  def list_article(order, row, created)
    article = row[:article]
    return true if article[:order_article_id]
    order_article = order.order_articles.find_by(article_id: article[:article_id])
    unless order_article
      return false unless self.class.can_add?(order)
      addable = OrderCatalogueSerializer.addable(order).find_by(id: article[:article_id])
      return false unless addable
      order_article = order.order_articles.create!(article_id: addable.id)
      created << order_article
    end
    article[:order_article_id] = order_article.id
    true
  rescue ActiveRecord::RecordInvalid, ActiveRecord::RecordNotUnique
    # someone added it at the same moment, or the article has no price
    order_article = order.order_articles.find_by(article_id: article[:article_id])
    article[:order_article_id] = order_article.id if order_article
    !!order_article
  end

  def save_rows(group_order, rows, user)
    attrs = {}
    group_order.group_order_articles.each do |goa|
      attrs[goa.order_article_id.to_s] = {quantity: goa.quantity, tolerance: goa.tolerance}
    end
    rows.each do |r|
      attrs[r[:article][:order_article_id].to_s] = {quantity: r[:quantity], tolerance: r[:tolerance]}
    end
    group_order.updated_by = user if user
    group_order.group_order_articles_attributes = attrs
    group_order.save_ordering_changes!(check_balance: true)
  end

  # items that follow the price: the limit moves with what the item cost this order
  def update_followed_prices(rows)
    by_id = items.index_by { |i| i['id'] }
    rows.each do |r|
      item = by_id[r[:item_id]]
      next unless item && item['follow'] && r[:article]
      next unless %w[add price].include?(r[:status])
      weight = item['ref']['weight_lb'].presence
      compare = r[:article][:compare_price].to_f
      next unless compare > 0
      item['ref']['price'] = (weight ? compare * weight.to_f : compare).round(2)
    end
  end

  def prune_applied
    keep = @data['applied'].keys.sort_by(&:to_i).last(40)
    @data['applied'] = @data['applied'].slice(*keep)
  end

  # The "your order was saved" email, with what was added in place of the standard line.
  def announce(order, entry)
    group_order = order.group_orders.where(ordergroup_id: @ordergroup.id).first
    return unless group_order
    # the mail puts this inside a <p> as html: one item per line
    lines = ->(list) { list.map { |s| "<br/>&bull; #{ERB::Util.html_escape(s)}" }.join }
    message = "Your recurring items were added to this order:#{lines.call(entry['added'])}"
    message += "<br/><br/>Not added:#{lines.call(entry['skipped'])}" if entry['skipped'].any?
    message += '<br/><br/>You can change or remove them on the ordering page while the order is open.'
    Resque.remove_delayed(UserNotifier, FoodsoftConfig.scope, 'email_updated_group_order', group_order.id, ORDER_SAVED_MESSAGE)
    UserNotifier.queue_order_updated_email(delay: 1.minute, group_order_id: group_order.id, message: message)
  rescue StandardError => e
    Rails.logger.error("RecurringOrder#announce: #{e.class}: #{e.message}")
  end

  def clean_item(raw, stored)
    supplier_id = raw[:supplier_id].to_i
    raise Invalid, 'Unknown supplier.' unless Supplier.where(id: supplier_id).exists?
    choices = raw[:choices]
    choices = choices.values if choices.is_a?(Hash)
    choices = Array(choices).map do |c|
      c = c.values if c.is_a?(Hash)
      words = c.is_a?(Array) ? c.join(' ') : c.to_s
      # "-GREEN" (or "!GREEN") is a word the article must not have; they go last
      list = words.upcase.split(' ').map do |w|
        avoid = w.start_with?('-', '!')
        w = w.gsub(%r{[^A-Z0-9#%./]+}, '')
        w.empty? ? nil : (avoid ? "-#{w}" : w)
      end.compact.uniq
      avoid, need = list.partition { |w| w.start_with?('-') }
      need.empty? ? [] : need.first(8) + avoid.first(8)
    end.reject(&:empty?).uniq.first(6)
    raise Invalid, 'Each item needs at least one word to look for.' if choices.empty?
    quantity = raw[:quantity].to_i
    tolerance = [raw[:tolerance].to_i, 0].max
    raise Invalid, 'The amount must be at least 1.' unless quantity >= 1
    raise Invalid, 'The amount is too large.' if quantity + tolerance > 999

    old = stored[raw[:id].to_s]
    ref_article_id = (raw[:ref_article_id] || raw[:ref].try(:[], :article_id)).to_i
    ref = if old && old['ref'] && old['ref']['article_id'].to_i == ref_article_id
            old['ref']
          else
            article = Article.where(supplier_id: supplier_id).find_by(id: ref_article_id)
            raise Invalid, 'Choose the article the item is based on.' unless article
            self.class.reference_for(article)
          end
    limit_type = raw[:limit_type].to_s == 'pct' ? 'pct' : 'default'
    limit_value = limit_type == 'pct' ? raw[:limit_value].to_f.round(2) : nil
    # below 0% is allowed: "only when it is cheaper than now"
    raise Invalid, 'The price limit must be more than $0.' if limit_type == 'pct' && limit_value <= -100
    raise Invalid, 'The price limit is too high.' if limit_type == 'pct' && limit_value > 10_000
    {
      'id' => (old ? old['id'] : SecureRandom.hex(4)), 'supplier_id' => supplier_id,
      'paused' => [true, 'true', 1, '1'].include?(raw[:paused]),
      'order_note' => raw[:order_note].to_s.squish[0, 60].presence,
      'choices' => choices, 'quantity' => quantity, 'tolerance' => tolerance, 'ref' => ref,
      'limit_type' => limit_type, 'limit_value' => limit_value,
      'follow' => [true, 'true', 1, '1'].include?(raw[:follow]),
      'created_at' => (old && old['created_at']) || Time.now.iso8601,
    }
  end
end
