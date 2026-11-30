# Builds the JSON for the statistics page (order_stats_app.js): what past
# orders of each supplier delivered, article by article, so members can see
# what is likely to fill a case and what is not.
#
# One row per order line that somebody wanted an amount of (quantity > 0; lines
# with no demand or only tolerance do not count), from finished and closed
# orders that ended in the period (the last 1 to 24 months). Each supplier also gets
# the same dates one and two years back ("earlier"), overall and per article, so the
# page can compare a season with the same season before. A supplier with several kinds
# of order (by order note, see kind_of) is listed once per kind and once whole. A line is
#
#   filled       the members received everything they wanted (results >= quantity)
#   partly       they received some of it (a split case, or a case short)
#   missed       no case was ordered for it and nobody received any
#   undelivered  a case was ordered but nobody received any: the supplier did
#                not send it. Says nothing about filling, so it is kept apart.
#
# The page asks two things of an article: how often a case arrived (filled or
# partly), and what share of the households that wanted some received some
# (people / served; households with only tolerance on the line do not count).
#
# Each entry also says how the households fared (`households`): of the requests of a
# household (one per article it wanted on an order), how many it received some of, and
# why not for the rest, see households_json.
#
# Orders where nobody received anything at all were cancelled and are left out.
# Articles are grouped by their short name within a supplier (see short_name), as
# catalogues relist articles under new ids, pack sizes and "UNAVAILABLE!" marks. The page does the bucketing (likely / sometimes / rarely), by the
# share of the wanted units that members received.
class OrderStatsSerializer
  PERIODS = [1, 3, 6, 12, 24].freeze
  DEFAULT_PERIOD = 12
  # the same stretch of the calendar this many times further back, for comparison
  EARLIER = 2

  # a household needs this many requests in the period, on this many orders, to be ranked
  # (two big orders say little), and a ranking needs this many households
  MIN_GROUP_REQUESTS = 10
  MIN_GROUP_ORDERS = 3
  MIN_RANKED_GROUPS = 3

  # ordergroup: the signed-in member's, to mark their own row among the households
  def initialize(months = nil, ordergroup = nil)
    @ordergroup_id = ordergroup && ordergroup.id
    @months = PERIODS.include?(months.to_i) ? months.to_i : DEFAULT_PERIOD
    @to = Time.zone.now
    @from = @to - @months.months
  end

  def as_json(*)
    {months: @months, periods: PERIODS, currency: FoodsoftConfig[:currency_unit].to_s, from: @from.to_date.iso8601, to: @to.to_date.iso8601, suppliers: suppliers_json}
  end

  private

  Line = Struct.new(:id, :order_id, :supplier_id, :supplier, :day, :name, :unit, :case_size, :wanted, :units, :got, :households, :served, :kind)

  # a kind of order needs this many orders in the period, and this share of the supplier's, to be listed on its own
  MIN_KIND_ORDERS = 2
  MIN_KIND_SHARE = 0.1
  # an order note names a kind when it starts with a short label ("Produce", "Avalon Dairy")
  KIND_MAX_LENGTH = 25
  KIND_MAX_WORDS = 3

  # One entry per supplier, and for a supplier that runs several kinds of order side by
  # side (Discovery: "Produce", "Avalon Dairy", "Bulk", told apart by the order note) one
  # per kind, followed by the supplier as a whole. `kind` is the label, nil for the whole.
  def suppliers_json
    all = lines(@from, @to)
    load_requests(all)
    all.group_by(&:supplier_id).map do |supplier_id, rows|
      kinds = rows.group_by(&:kind).reject { |kind, _| kind.nil? }
                  .select { |_, kind_rows| regular_kind?(kind_rows, rows) }
      # nothing to break out when every order is of the one kind
      kinds = {} if kinds.length == 1 && kinds.values.first.length == rows.length
      entries = kinds.map { |kind, kind_rows| entry_json(supplier_id, kind, kind_rows) }
                     .sort_by { |e| [-e[:orders].length, e[:kind]] }
      [rows.map(&:order_id).uniq.length, rows.first.supplier.to_s, entries + [entry_json(supplier_id, nil, rows)]]
    end.sort_by { |count, name, _| [-count, name] }.flat_map(&:last)
  end

  # a kind the supplier runs regularly, not a one-off note ("Lots of eggs", a Christmas special)
  def regular_kind?(kind_rows, rows)
    count = kind_rows.map(&:order_id).uniq.length
    count >= MIN_KIND_ORDERS && count >= MIN_KIND_SHARE * rows.map(&:order_id).uniq.length
  end

  def entry_json(supplier_id, kind, rows)
    {
      id: [supplier_id, kind].compact.join(':'),
      name: rows.first.supplier,
      kind: kind,
      orders: rows.group_by(&:order_id).map { |id, order_rows| order_json(id, order_rows) }.sort_by { |o| [o[:day].to_s, o[:id]] },
      articles: rows.group_by { |r| short_name(r.name).upcase }.map { |_, article_rows| article_json(article_rows) }
                    .sort_by { |a| a[:name] },
      earlier: earlier_windows.map { |window| earlier_json(window, supplier_id, kind) },
      households: households_json(rows),
    }
  end

  # who wanted what on the lines of the period: {order article id => [[ordergroup id, result]]}
  def load_requests(rows)
    @requests = GroupOrderArticle.joins(:group_order)
      .where(order_article_id: rows.map(&:id))
      .where('group_order_articles.quantity > 0')
      .where('group_orders.ordergroup_id IS NOT NULL')
      .pluck(Arel.sql('group_order_articles.order_article_id'), Arel.sql('group_orders.ordergroup_id'), Arel.sql('group_order_articles.result'))
      .group_by(&:first)
    # what each household's order came to (what it received, once the order is settled): {[order id, ordergroup id] => price}
    @values = GroupOrder.where(order_id: rows.map(&:order_id).uniq).where.not(ordergroup_id: nil)
                        .pluck(:order_id, :ordergroup_id, :price).each_with_object({}) { |(o, g, price), out| out[[o, g]] = price.to_f }
    ids = @requests.values.flatten(1).map { |r| r[1] }.uniq
    @groups = Group.where(id: ids).pluck(:id, :name, :deleted_at).each_with_object({}) { |(id, name, gone), out| out[id] = [name, gone] }
  end

  # How the households fared on these lines, one row per household still in the co-op.
  # A request is one household wanting an article on one order. It ends one of four ways:
  #   served    the household received some
  #   no_case   too little demand to fill a case, so none was ordered
  #   short     a case came but ran out before the household's turn
  #   out       a case was ordered but the supplier did not send it (out of stock)
  # The first three are the co-op's own doing and make up `requests` and the share served;
  # `out` is the supplier's and is only counted beside them.
  #
  # Households with MIN_GROUP_REQUESTS or more on MIN_GROUP_ORDERS orders or more are
  # ranked by the share served (`rank`, nil for the others, who come last):
  #   {ranked, min_requests, min_orders, orders, median,
  #    list: [{name, mine, rank, requests, served, no_case, short, out, orders, avg_value}]}
  # `orders` is how many of the orders the household asked for something on, and avg_value
  # what those orders came to on average (what it received, in money).
  def households_json(rows)
    stats = Hash.new { |h, k| h[k] = {requests: 0, served: 0, no_case: 0, short: 0, out: 0, orders: {}} }
    rows.each do |row|
      undelivered = outcome(row) == :undelivered
      (@requests[row.id] || []).each do |_, group_id, result|
        s = stats[group_id]
        s[:orders][row.order_id] = true
        next s[:out] += 1 if undelivered
        s[:requests] += 1
        if result.to_f > 0 then s[:served] += 1
        elsif row.got > 0 then s[:short] += 1
        else s[:no_case] += 1
        end
      end
    end
    stats = stats.select { |id, _| @groups[id] && @groups[id][1].nil? }
    share = ->(s) { s[:requests] > 0 ? s[:served].to_f / s[:requests] : 0.0 }
    min_orders = [MIN_GROUP_ORDERS, rows.map(&:order_id).uniq.length].min
    ranked = stats.select { |_, s| s[:requests] >= MIN_GROUP_REQUESTS && s[:orders].length >= min_orders }
                  .sort_by { |id, s| [-share.call(s), -s[:requests], id] }.map(&:first)
    others = (stats.keys - ranked).sort_by { |id| [-stats[id][:requests], id] }
    shares = ranked.map { |id| share.call(stats[id]) }
    {
      ranked: ranked.length,
      min_requests: MIN_GROUP_REQUESTS,
      min_orders: min_orders,
      orders: rows.map(&:order_id).uniq.length,
      # the household in the middle: half do at least this well
      median: ranked.length >= MIN_RANKED_GROUPS ? (100 * shares[(shares.length - 1) / 2]).round : nil,
      list: (ranked + others).each_with_index.map do |id, i|
        s = stats[id]
        {name: @groups[id][0], mine: id == @ordergroup_id, rank: i < ranked.length ? i + 1 : nil,
         requests: s[:requests], served: s[:served], no_case: s[:no_case], short: s[:short], out: s[:out], orders: s[:orders].length,
         avg_value: average(s[:orders].keys.map { |order_id| @values[[order_id, id]].to_f })}
      end,
    }
  end

  # "Produce user-can-add" and "Produce" are both "Produce"; "Avalon Dairy - deposits not
  # accurate" is "Avalon Dairy"; "Bulk (flour/grain), L'Ancetre Dairy..." is "Bulk". A note
  # that is a sentence rather than a label names no kind (nil).
  def kind_of(note)
    @kinds ||= {}
    return @kinds[note] if @kinds.key?(note)
    label = OrderCatalogueSerializer.member_note(note).to_s.lines.first.to_s
                                    .split(/\s+[-\u2013(]|[,.:;(!?]/).first.to_s.squish
    ok = label.present? && label.length <= KIND_MAX_LENGTH && label.split.length <= KIND_MAX_WORDS
    @kinds[note] = ok ? label.downcase.split.map(&:capitalize).join(' ') : nil
  end

  # The same dates one, two... years back (whole years, so a 24 month period steps by two):
  # [{years, from, to, rows by supplier id}]
  def earlier_windows
    @earlier_windows ||= begin
      step = (@months / 12.0).ceil
      (1..EARLIER).map do |n|
        from = @from - (n * step).years
        to = @to - (n * step).years
        {years: n * step, from: from, to: to, rows: lines(from, to).group_by(&:supplier_id)}
      end
    end
  end

  # one earlier window of a supplier: the overall tally and one per article (by article key)
  def earlier_json(window, supplier_id, kind)
    rows = window[:rows][supplier_id] || []
    rows = rows.select { |r| r.kind == kind } if kind
    {
      years: window[:years],
      from: window[:from].to_date.iso8601,
      to: window[:to].to_date.iso8601,
      orders: rows.map(&:order_id).uniq.length,
      articles: rows.group_by { |r| short_name(r.name).upcase }.each_with_object({}) do |(key, article_rows), out|
        out[key] = tally(article_rows).slice(:times, :filled, :partly, :people, :served)
      end,
    }.merge(tally(rows))
  end

  def order_json(id, rows)
    # households: how many placed an order (wanted at least one article)
    households = rows.flat_map { |r| (@requests[r.id] || []).map { |request| request[1] } }.uniq.length
    {id: id, day: rows.first.day, households: households}.merge(tally(rows))
  end

  def article_json(rows)
    latest = rows.max_by { |r| [r.day.to_s, r.order_id] }
    counted = rows.reject { |r| outcome(r) == :undelivered }
    {
      key: short_name(latest.name).upcase,
      name: short_name(latest.name),
      unit: latest.unit,
      case_size: latest.case_size,
      last_day: latest.day,
      # how much of a case members wanted on average, and how many households
      avg_cases: average(counted.map { |r| r.wanted.to_f / [r.case_size.to_i, 1].max }),
      avg_households: average(counted.map(&:households)),
      # units wanted and received over the period (received never counts beyond wanted)
      wanted_units: counted.sum(&:wanted),
      got_units: counted.sum { |r| [r.got, r.wanted].min }.round(2),
    }.merge(tally(rows))
  end

  # The name members know an article by: "CITRUS SATSUMA BULK 25# UNAVAILABLE!" is
  # "CITRUS SATSUMA", "CARROTS BAGGED TABLE 10x5#" is "CARROTS BAGGED TABLE". Drops the
  # unavailable marks, "BULK" and every word with a number in it (pack sizes, weights,
  # counts, product codes). A ripeness stage ("BANANA STAGE 4/5") and percentages
  # ("MILK 2%") describe the article and stay.
  def short_name(name)
    @short_names ||= {}
    @short_names[name] ||= begin
      # a leading catalogue number ("0145:Mango Pulp") goes too
      text = name.to_s.sub(/\A\s*\d+:\s*/, '').gsub(/\([^)]*unavail[^)]*\)/i, ' ').gsub(/\bunavail(able)?\b!*/i, ' ')
      keep_next = false
      words = text.split(/\s+/).select do |word|
        stage = keep_next
        keep_next = !!(word =~ /\Astage\z/i)
        next true if stage || word =~ /\A\d+(\.\d+)?%\z/
        !(word =~ /\d/ || word =~ /\Abulk\z/i || word =~ /\A[#x\-]+\z/i)
      end
      short = words.join(' ')
      # a bracket that lost its other half with a dropped word
      short = short.delete('()') if short.count('(') != short.count(')')
      short = short.gsub(/\(\s*\)/, ' ').gsub(/[\s\-,]+\z/, '').squish
      short.presence || name.to_s.squish
    end
  end

  # {times, filled, partly, missed, undelivered, people, served, people_arrived}; times
  # leaves the undelivered lines out, and so do the people figures: households that wanted
  # an amount, how many of them received some, and how many wanted it when a case arrived.
  def tally(rows)
    counts = Hash.new(0)
    rows.each { |r| counts[outcome(r)] += 1 }
    counted = rows.reject { |r| outcome(r) == :undelivered }
    {
      people: counted.sum(&:households),
      served: counted.sum(&:served),
      people_arrived: counted.select { |r| r.got > 0 }.sum(&:households),
      times: counts[:filled] + counts[:partly] + counts[:missed],
      filled: counts[:filled], partly: counts[:partly], missed: counts[:missed],
      undelivered: counts[:undelivered],
    }
  end

  def outcome(row)
    if row.got >= row.wanted then :filled
    elsif row.got > 0 then :partly
    elsif row.units > 0 then :undelivered
    else :missed
    end
  end

  def average(values)
    values.empty? ? nil : (values.sum.to_f / values.length).round(2)
  end

  # every wanted line of orders that ended in the window, cancelled orders removed
  def lines(from, to)
    results = 'LEFT JOIN (SELECT order_article_id, SUM(result) AS got, ' \
              'SUM(CASE WHEN quantity > 0 THEN 1 ELSE 0 END) AS households, ' \
              'SUM(CASE WHEN quantity > 0 AND result > 0 THEN 1 ELSE 0 END) AS served ' \
              'FROM group_order_articles GROUP BY order_article_id) r ON r.order_article_id = order_articles.id'
    rows = OrderArticle.unscoped
      .joins('JOIN orders ON orders.id = order_articles.order_id')
      .joins('JOIN suppliers ON suppliers.id = orders.supplier_id')
      .joins('JOIN articles ON articles.id = order_articles.article_id')
      .joins('LEFT JOIN article_prices ON article_prices.id = order_articles.article_price_id')
      .joins(results)
      .where(orders: {state: %w[finished closed]})
      .where('orders.ends > ? AND orders.ends <= ?', from, to)
      .where('order_articles.quantity > 0')
      .pluck(Arel.sql('order_articles.id'), Arel.sql('orders.id'), Arel.sql('suppliers.id'), Arel.sql('suppliers.name'),
             Arel.sql("to_char(COALESCE(orders.pickup, orders.ends::date), 'YYYY-MM-DD')"), Arel.sql('articles.name'), Arel.sql('articles.unit'),
             Arel.sql('COALESCE(article_prices.unit_quantity, articles.unit_quantity)'),
             Arel.sql('order_articles.quantity'), Arel.sql('COALESCE(order_articles.units_to_order, 0)'),
             Arel.sql('COALESCE(r.got, 0)'), Arel.sql('COALESCE(r.households, 0)'), Arel.sql('COALESCE(r.served, 0)'),
             Arel.sql('orders.note'))
      .map { |r| Line.new(r[0], r[1], r[2], r[3], r[4].to_s, r[5], r[6], r[7].to_i, r[8].to_i, r[9].to_i, r[10].to_f, r[11].to_i, r[12].to_i, kind_of(r[13])) }
    delivered = rows.group_by(&:order_id).select { |_, order_rows| order_rows.any? { |r| r.got > 0 } }.keys
    rows.select { |r| delivered.include?(r.order_id) }
  end
end
