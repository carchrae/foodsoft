# Matching for recurring orders (see RecurringOrder): which article of an order
# a member's recurring item means, and how many units of it.
#
# A supplier's listing changes from order to order: rows are relisted, growers
# and pack sizes change, "UNAVAILABLE!" is appended. So an item is not tied to
# an article. The member says which words matter:
#
#   * a choice is a list of words; the first is the product ("POTATO") and must
#     be the first word of the article's name, the others ("RUSSET", "4/5")
#     must appear somewhere in it. That holds when the product is the first
#     word of the article the item was set up from, as on produce lists. When
#     the member picks a later word instead (Purity puts a brand code first:
#     "ANIT OATS HULD GRTS", product OATS) it may be anywhere in the name. A word with a minus in front ("-GREEN")
#     must not appear: "ONION -GREEN" is any onion but green onions. Plurals
#     are folded. Packaging, grade, pack size and unit are only matched when
#     the member asks for them.
#   * an item has one or more choices in order of preference; the first choice
#     with an article that fits the amount and the price limit wins.
#   * among the articles fitting one choice, the one most like the article the
#     item was set up from wins: the same row, the same supplier code, one that
#     is in the order already (over one to add from the catalogue), the most
#     words in common, then the cheapest.
#
# Amounts are quantity + tolerance in units of the article the item was set up
# from. When the pack differs they are carried over by weight: at least the
# fewest units that reach the minimum, never more than the maximum. A unit's
# weight comes from the unit ("5LB") or, for things sold by count, from the
# "$x per lb" note the Discovery produce import writes (price / price per lb).
#
# Plain Ruby, no database access: callers pass articles (anything answering
# id, name, unit, order_number, note, price) and the member's price per unit.
class RecurringMatch
  UNAVAILABLE = /unavailable!?/i
  # grade and quality codes
  GRADE = %r{\A(fcy|xfcy|fancy|ch|choice|hh|gh|fld|v/f|f/xf|xf|org|organic|repack|eco|mx|sub|etc)\z}
  # pack sizes, counts and size codes: "11#", "22/25#", "12x3#", "60ct", "l/xl", "med"
  SPEC = %r{(\d|#)|\A(s|m|l|xl|xxl|xs|sm|med|medium|lrg|large|jbo|jumbo|s/m|m/l|l/xl|med/lrg)\z}
  PACK = %w[bag pouch box clam clamshell compostable bulk].freeze
  PER_LB_NOTE = /\$\s*(\d*\.?\d+)\s*per\s*lb/i
  LB_PER = {'lb' => 1.0, 'lbs' => 1.0, '#' => 1.0, 'oz' => 1 / 16.0, 'g' => 1 / 453.59237, 'gr' => 1 / 453.59237, 'kg' => 2.20462}.freeze
  # rounding slack when turning pounds into units (a "5 lb" bag priced as 4.98 lb)
  SLACK = 0.05

  # "POTATOES" -> "potato", "BAGGED" -> "bag"
  def self.stem(word)
    w = word.to_s.downcase
    w = w.sub(/ies\z/, 'y') if w.length > 4
    w = w.sub(/oes\z/, 'o')
    w = w.sub(/(ch|sh)es\z/, '\1')
    w = w[0..-2] if w.length > 3 && w.end_with?('s') && !w.end_with?('ss')
    w == 'bagged' ? 'bag' : w
  end

  def self.clean(name)
    name.to_s.downcase.gsub(UNAVAILABLE, ' ').gsub(/\([^)]*\)?/, ' ').gsub(%r{[^a-z0-9#%./ ]+}, ' ').squish
  end

  # Every token of a name: [{text: "RUSSET", key: "russet", kind: "word"}, ...]
  # kind: product (the first word), word, spec, pack or grade.
  def self.tokens(name)
    seen = {}
    clean(name).split(' ').each_with_object([]) do |t, out|
      next if t == '-' || t == 'w/'
      kind = if GRADE =~ t then 'grade'
             elsif SPEC =~ t then 'spec'
             else PACK.include?(stem(t)) ? 'pack' : 'word'
             end
      key = kind == 'spec' ? t : stem(t)
      next if seen[key]
      seen[key] = true
      kind = 'product' if out.empty? && kind == 'word'
      out << {text: t.upcase, key: key, kind: kind}
    end
  end

  # the words a member typed for a choice -> keys ("Potatoes russet" -> ["potato", "russet"])
  def self.keys(words)
    list = words.is_a?(Array) ? words : clean(words).split(' ')
    list.map { |t| SPEC =~ t.to_s.downcase ? t.to_s.downcase : stem(t) }.reject(&:blank?).uniq
  end

  # A choice as the matcher uses it: {need: keys that must be in the name (the
  # first is the product), avoid: keys that must not, leading: the product has
  # to be the first word of the name}. "-GREEN" is a word to avoid.
  # first_key: the first word of the article the item was set up from; the
  # product leads the name when it led that one (always, when not given).
  def self.choice(words, first_key = nil)
    list = words.is_a?(Array) ? words.map(&:to_s) : words.to_s.split(' ')
    avoid, need = list.partition { |w| w.start_with?('-') }
    need = keys(need)
    {need: need, avoid: keys(avoid.map { |w| w.sub(/\A-+/, '') }), leading: first_key.nil? || need.first == first_key}
  end

  # pounds in one unit when the unit is a weight ("5LB" -> 5.0, "12oz" -> 0.75), else nil
  def self.unit_weight_lb(unit)
    m = /\A\s*(\d*\.?\d+)?\s*([a-z#]+)/i.match(unit.to_s)
    return nil unless m && LB_PER[m[2].downcase]
    (m[1] ? m[1].to_f : 1.0) * LB_PER[m[2].downcase]
  end

  # "1lb", "1 LB" and "LB" are the same unit
  def self.unit_key(unit)
    unit.to_s.downcase.gsub(/\s+/, '').sub(/\A1(?=[a-z#])/, '')
  end

  # pounds in one unit of an article: from the unit, else from the per-lb note
  def self.article_weight_lb(article)
    by_unit = unit_weight_lb(article.unit)
    return by_unit if by_unit && by_unit > 0
    m = PER_LB_NOTE.match(article.note.to_s)
    per_lb = m && m[1].to_f
    price = article.price.to_f
    per_lb && per_lb > 0 && price > 0 ? price / per_lb : nil
  end

  # One article as the matcher sees it. price is what the member pays per unit.
  class Candidate
    attr_reader :article, :price, :payload, :name, :unit, :weight_lb, :keys, :words, :first
    # not in the order yet: a catalogue article that picking would add to it
    attr_accessor :to_add

    def initialize(article, price, payload = nil)
      @article = article
      @price = price.to_f
      @payload = payload
      @name = article.name.to_s
      @unit = article.unit.to_s
      @weight_lb = RecurringMatch.article_weight_lb(article)
      tokens = RecurringMatch.tokens(@name)
      @keys = tokens.map { |t| t[:key] }
      @words = tokens.select { |t| %w[product word].include?(t[:kind]) }.map { |t| t[:key] }
      @first = @keys.first
    end

    def unavailable?
      !!(UNAVAILABLE =~ @name)
    end

    def unit_key
      RecurringMatch.unit_key(@unit)
    end

    # the price the limit is compared on: per pound when the weight is known, else per unit
    def compare_price
      @weight_lb ? @price / @weight_lb : @price
    end

    # choice: see RecurringMatch.choice
    def fits?(choice)
      need = choice[:need]
      return false if need.empty? || (choice[:leading] && @first != need.first)
      (need - @keys).empty? && (choice[:avoid] & @keys).empty?
    end
  end

  # The article an item was set up from, as stored with the item.
  Reference = Struct.new(:article_id, :name, :unit, :order_number, :weight_lb, :price) do
    def words
      @words ||= RecurringMatch.tokens(name).select { |t| %w[product word].include?(t[:kind]) }.map { |t| t[:key] }
    end

    # the first word of the name, whatever its kind
    def first_key
      @first_key ||= RecurringMatch.tokens(name).first.try(:[], :key)
    end

    def unit_key
      RecurringMatch.unit_key(unit)
    end

    def compare_price
      weight_lb ? price.to_f / weight_lb : price.to_f
    end
  end

  # [quantity, tolerance] in units of the candidate for quantity + tolerance units
  # of the reference; :unit when the two cannot be compared, :big when a single
  # unit of the candidate is over the maximum.
  def self.amount(reference, candidate, quantity, tolerance)
    quantity = quantity.to_i
    tolerance = tolerance.to_i
    if reference.weight_lb && candidate.weight_lb
      low = quantity * reference.weight_lb
      high = (quantity + tolerance) * reference.weight_lb
      most = (high / candidate.weight_lb + SLACK).floor
      return :big if most < 1
      least = [[(low / candidate.weight_lb - SLACK).ceil, 1].max, most].min
      [least, most - least]
    elsif reference.unit_key == candidate.unit_key
      [quantity, tolerance]
    else
      :unit
    end
  end

  # Share of the reference's words found in the candidate, the first word
  # weighing 1, the second 1/2, the third 1/4...
  def self.likeness(reference, candidate)
    words = reference.words
    return 0.0 if words.empty?
    total = got = 0.0
    words.each_with_index do |w, i|
      weight = 0.5**i
      total += weight
      got += weight if candidate.words.include?(w)
    end
    got / total
  end

  # Result of looking for one item in one list of candidates.
  #   status: :add, or why not: :none (nothing listed fits the words), :price,
  #           :big, :unit (the best fitting article could not be used)
  Pick = Struct.new(:status, :candidate, :choice, :quantity, :tolerance, :limit)

  # item: {choices: [RecurringMatch.choice, ...], quantity:, tolerance:, limit: price per pound/unit or nil}
  # taken: candidates already given to another item of the same household
  def self.pick(reference, item, candidates, taken = [])
    refused = nil
    item[:choices].each_with_index do |choice, index|
      fitting = candidates.select { |c| !c.unavailable? && !taken.include?(c) && c.fits?(choice) }
      next if fitting.empty?
      ranked = fitting.map do |c|
        amount = amount(reference, c, item[:quantity], item[:tolerance])
        status = if amount.is_a?(Symbol) then amount
                 elsif item[:limit] && c.compare_price > item[:limit].to_f + 0.0001 then :price
                 else :add
                 end
        same_row = reference.article_id && c.article.id == reference.article_id
        same_code = reference.order_number.present? && c.article.order_number == reference.order_number
        rank = [status == :add ? 0 : 1, same_row ? 0 : 1, same_code ? 0 : 1, c.to_add ? 1 : 0,
                -likeness(reference, c), (c.words - reference.words).length, c.compare_price]
        [rank, c, status, amount]
      end
      _rank, best, status, amount = ranked.min_by(&:first)
      if status == :add
        return Pick.new(:add, best, index, amount[0], amount[1], item[:limit])
      end
      refused ||= Pick.new(status, best, index, nil, nil, item[:limit])
    end
    refused || Pick.new(:none, nil, nil, nil, nil, item[:limit])
  end
end
