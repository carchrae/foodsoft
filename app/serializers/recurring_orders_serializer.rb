# JSON for the recurring orders page (RecurringOrdersController): the
# household's items with what the page needs to draw them, a preview of what
# each open order would get, and the recent runs.
class RecurringOrdersSerializer
  ARTICLE_LIMIT = 40
  SIMILAR_LIMIT = 300   # every variety of one product, for picking an alternative

  def initialize(recurring, view)
    @recurring = recurring
    @view = view
  end

  def as_json(*)
    {
      auto: @recurring.auto?,
      default_pct: @recurring.default_pct,
      items: @recurring.items.map { |item| item_json(item) },
      suppliers: suppliers,
      orders: previews,
      log: @recurring.log,
      urls: {
        data: @view.data_recurring_orders_path, save: @view.recurring_orders_path,
        articles: @view.articles_recurring_orders_path, history: @view.history_recurring_orders_path,
        apply: @view.apply_recurring_orders_path, home: @view.root_path,
      },
    }
  end

  # Articles of a supplier an item can be based on: everything in its orders of
  # the past year, one per name and unit (the newest row), open orders first.
  # While an open order lets recurring items add from the catalogue
  # (RecurringOrder.can_add?), the catalogue articles it offers come after those.
  def self.articles(supplier_id, query, all: false)
    words = query.to_s.downcase.scan(/[a-z0-9#\/]+/).first(5)
    scope = OrderArticle.unscoped.joins(:article, :order)
                        .where(orders: {supplier_id: supplier_id.to_i})
                        .where('orders.starts > ?', RecurringOrder::HISTORY_MONTHS.months.ago)
    words.each { |w| scope = scope.where('articles.name ILIKE ?', "%#{w}%") }
    rows = scope.group('articles.id')
                .pluck('articles.id', "MAX(CASE WHEN orders.state = 'open' AND orders.starts <= NOW() THEN 1 ELSE 0 END) AS in_open",
                       'MAX(orders.starts) AS last_start', 'COUNT(*) AS times')
    by_id = Article.unscoped.where(id: rows.map(&:first)).index_by(&:id)
    seen = {}
    found = rows.sort_by { |_id, open, last, _n| [-open.to_i, -last.to_i] }.map do |id, open, last, count|
      article = by_id[id]
      next nil unless article
      name = article.name.to_s.gsub(RecurringMatch::UNAVAILABLE, '').squish
      key = [name.downcase, RecurringMatch.unit_key(article.unit)]
      next nil if seen[key]
      seen[key] = true
      article_json(article).merge(open: open.to_i == 1, last: last.try(:to_date).try(:iso8601), orders: count.to_i)
    end.compact
    catalogue(supplier_id, words).each do |article|
      name = article.name.to_s.gsub(RecurringMatch::UNAVAILABLE, '').squish
      key = [name.downcase, RecurringMatch.unit_key(article.unit)]
      next if seen[key]
      seen[key] = true
      found << article_json(article).merge(open: false, catalogue: true, last: nil, orders: 0)
    end
    found.sort_by do |a|
      # open orders first, then names that start with what was typed, the catalogue last
      [a[:open] ? 0 : 1, words.any? && a[:name].downcase.start_with?(words.first) ? 0 : 1, a[:catalogue] ? 1 : 0, a[:name]]
    end.first(all ? SIMILAR_LIMIT : ARTICLE_LIMIT)
  end

  # catalogue articles matching the words that a recurring item could add to an open order of the supplier
  def self.catalogue(supplier_id, words)
    return [] if words.empty?
    Order.open.where(supplier_id: supplier_id.to_i).select { |order| RecurringOrder.can_add?(order) }.flat_map do |order|
      scope = OrderCatalogueSerializer.addable(order)
      words.each { |w| scope = scope.where('articles.name ILIKE ?', "%#{w}%") }
      scope.limit(ARTICLE_LIMIT).to_a
    end.uniq
  end

  def self.article_json(article)
    ref = RecurringOrder.reference_for(article)
    weight = ref['weight_lb']
    {
      id: article.id, name: ref['name'], unit: ref['unit'], price: ref['price'], weight_lb: weight,
      compare_price: (weight ? ref['price'] / weight : ref['price']).round(2), per: weight ? 'lb' : ref['unit'],
      tokens: RecurringMatch.tokens(ref['name']),
    }
  end

  private

  def item_json(item)
    ref = item['ref'] || {}
    weight = ref['weight_lb'].presence && ref['weight_lb'].to_f
    price = ref['price'].to_f
    item.merge(
      'label' => @recurring.item_label(item),
      'ref_article_id' => ref['article_id'],
      'tokens' => RecurringMatch.tokens(ref['name']),
      'per' => weight ? 'lb' : ref['unit'],
      'compare_price' => (weight ? price / weight : price).round(2),
      'limit' => @recurring.limit_for(item).try(:round, 2),
    )
  end

  # suppliers with an order in the past year, plus those the household has items for
  def suppliers
    ids = Order.where('orders.starts > ?', RecurringOrder::HISTORY_MONTHS.months.ago).where.not(supplier_id: [0, nil])
               .distinct.pluck(:supplier_id) | @recurring.items.map { |i| i['supplier_id'].to_i }
    open_ids = Order.open.pluck(:supplier_id)
    notes = order_notes(ids)
    Supplier.where(id: ids).order(:name).map { |s| {id: s.id, name: s.name, open: open_ids.include?(s.id), notes: notes[s.id] || []} }
  end

  # {supplier id => first lines of its order notes over the past year, most used first}:
  # what an item can name to stick to one kind of order ("Produce", "Avalon Dairy")
  def order_notes(supplier_ids)
    counts = Hash.new { |h, k| h[k] = Hash.new(0) }
    Order.where(supplier_id: supplier_ids).where('orders.starts > ?', RecurringOrder::HISTORY_MONTHS.months.ago)
         .pluck(:supplier_id, :note).each do |supplier_id, note|
      line = OrderCatalogueSerializer.member_note(note).to_s.lines.first.to_s.strip
      counts[supplier_id][line] += 1 unless line.empty? || line.length > 80
    end
    # a line used on several orders names a kind of order; one-off notes do not
    counts.each_with_object({}) do |(supplier_id, lines), out|
      kinds = lines.select { |_line, n| n >= 3 }
      out[supplier_id] = kinds.size > 1 ? kinds.sort_by { |_line, n| -n }.first(6).map(&:first) : []
    end
  end

  # every open order of a supplier the household has items for
  def previews
    supplier_ids = @recurring.items.map { |i| i['supplier_id'].to_i }.uniq
    return [] if supplier_ids.empty?
    Order.open_reverse.includes(:supplier).where(supplier_id: supplier_ids).map do |order|
      rows = @recurring.plan(order)
      next nil if rows.empty?   # every item of this supplier is for another kind of order
      {
        id: order.id, supplier_id: order.supplier_id, name: order.name,
        label: OrderCatalogueSerializer.order_label(order),
        ends_human: @view.format_datetime_timespec(order.ends, '%k:%M %P on %A, %d %B').to_s.strip.presence,
        pickup_human: order.pickup && I18n.l(order.pickup, format: '%A, %d %B'),
        url: @view.ordering_path(order),
        rows: rows,
        add_total: rows.select { |r| r[:status] == 'add' }.map { |r| r[:cost].to_f }.sum.round(2),
      }
    end.compact
  end
end
