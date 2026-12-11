# A GroupOrder represents an Order placed by an Ordergroup.
class GroupOrder < ApplicationRecord
  include FindEachWithOrder

  attr_accessor :group_order_articles_attributes

  # Raised by save_ordering!/save_ordering_changes! with check_balance: true
  # when the saved order would take the ordergroup below the minimum balance.
  class InsufficientFunds < StandardError; end

  belongs_to :order
  belongs_to :ordergroup
  has_many :group_order_articles, :dependent => :destroy
  has_many :order_articles, :through => :group_order_articles
  belongs_to :updated_by, :class_name => "User", :foreign_key => "updated_by_user_id"

  validates_presence_of :order_id
  validates_numericality_of :price
  validates_uniqueness_of :ordergroup_id, :scope => :order_id   # order groups can only order once per order

  scope :in_open_orders, -> { joins(:order).merge(Order.open) }
  scope :in_finished_orders, -> { joins(:order).merge(Order.finished_not_closed) }
  scope :stock, -> { where(ordergroup: 0) }

  scope :ordered, -> { includes(:ordergroup).order('groups.name') }

  # Generate some data for the javascript methods in ordering view
  def load_data
    data = {}
    data[:account_balance] = ordergroup.nil? ? BigDecimal.new('+Infinity') : ordergroup.account_balance
    data[:available_funds] = ordergroup.nil? ? BigDecimal.new('+Infinity') : ordergroup.get_available_funds(self)
    # other unsettled orders arriving in the next week, see Ordergroup#ordering_funds
    data[:grace_funds] = ordergroup.nil? ? 0 : ordergroup.value_of_orders_in_grace(self)

    # load prices and other stuff....
    data[:order_articles] = {}
    total_tolerance_cost = 0
    order.articles_grouped_by_category.each do |article_category, order_articles|
      order_articles.each do |order_article|

        # Get the result of last time ordering, if possible
        goa = group_order_articles.detect { |goa| goa.order_article_id == order_article.id }

        # Build hash with relevant data
        unit_quantity = order_article.article.unit_quantity
        extra_available = [0, (order_article.units * unit_quantity) - order_article.quantity].max
        data[:order_articles][order_article.id] = {
            :price => order_article.article.fc_price,
            :deposit => order_article.article.deposit || null,
            :unit => unit_quantity,
            :quantity => (goa ? goa.quantity : 0),
            :others_quantity => order_article.quantity - (goa ? goa.quantity : 0),
            :used_quantity => (goa ? goa.result(:quantity) : 0),
            :tolerance => (goa ? goa.tolerance : 0),
            :others_tolerance => order_article.tolerance - (goa ? goa.tolerance : 0),
            :used_tolerance => (goa ? goa.result(:tolerance) : 0),
            :total_price => (goa ? goa.total_price : 0),
            :missing_units => order_article.missing_units,
            :quantity_available => (order.stockit? ? order_article.article.quantity_available : 0),
            :extra_available => extra_available
        }
      end
    end
    data[:total_tolerance_cost] = total_tolerance_cost
    data
  end

  def save_group_order_articles
    for order_article in order.order_articles
      # Find the group_order_article, create a new one if necessary...
      group_order_article = group_order_articles.where(order_article_id: order_article.id).first_or_create

      # Get ordered quantities and update group_order_articles/_quantities...
      if group_order_articles_attributes
        quantities = group_order_articles_attributes.fetch(order_article.id.to_s, {:quantity => 0, :tolerance => 0})
        group_order_article.update_quantities(quantities[:quantity].to_i, quantities[:tolerance].to_i)
      end

      # Also update results for the order_article
      logger.debug "[save_group_order_articles] update order_article.results!"
      order_article.update_results!
    end

    # set attributes to nil to avoid and infinite loop of
  end

  # Updates the "price" attribute.
  def update_price!
    total = group_order_articles.includes(:order_article => [:article, :article_price]).to_a.sum(&:total_price)
    update_attribute(:price, total)
  end


  # The "your order was saved" email waits this long after the *last* save:
  # UserNotifier.enqueue_in drops the pending email and queues a new one on
  # every save, so a burst of edits (e.g. dashboard autosave) sends one email.
  ORDER_SAVED_EMAIL_DELAY = 10.minutes

  # Save GroupOrder and updates group_order_articles/quantities accordingly
  # check_balance: only for members saving their own order; admin edits elsewhere skip it
  def save_ordering!(check_balance: false)
    old_price = price || 0
    transaction do
      save!
      save_group_order_articles
      update_price!
      ensure_minimum_balance!(old_price) if check_balance
      UserNotifier.queue_order_updated_email(
          delay: ORDER_SAVED_EMAIL_DELAY, group_order_id: id,
          message: 'Your order has been saved.  Here is a copy for your records.')
    end
  end

  # Like save_ordering!, but only touches the articles whose requested quantity
  # or tolerance differs from what is stored for this group order. On large
  # orders (1000+ articles) save_group_order_articles creates and immediately
  # destroys a GroupOrderArticle for every untouched article and re-saves every
  # OrderArticle, which takes 10+ seconds. Skipping untouched articles is safe:
  # OrderArticle#update_results! only changes when one of its own
  # group_order_articles changed. Used by the modern (Vue) ordering page.
  # check_balance: only for members saving their own order; admin edits elsewhere skip it
  def save_ordering_changes!(check_balance: false)
    old_price = price || 0
    transaction do
      save!
      save_changed_group_order_articles
      update_price!
      ensure_minimum_balance!(old_price) if check_balance
      UserNotifier.queue_order_updated_email(
          delay: ORDER_SAVED_EMAIL_DELAY, group_order_id: id,
          message: 'Your order has been saved.  Here is a copy for your records.')
    end
  end

  # Same rule as the ordering pages: the balance after this order must not drop
  # below minimum_balance. An order that doesn't cost more than before may still
  # be saved, so a member who is already short can reduce or keep their order.
  def ensure_minimum_balance!(old_price)
    return if ordergroup.nil? || price <= old_price
    # orders arriving in the next week don't count against this one, see Ordergroup#ordering_funds
    base = FoodsoftConfig[:charge_members_manually] ? ordergroup.account_balance : ordergroup.ordering_funds(self)
    raise InsufficientFunds if base - price < (FoodsoftConfig[:minimum_balance] || 0)
  end

  def save_changed_group_order_articles
    attrs = group_order_articles_attributes || {}
    existing = group_order_articles.to_a.index_by(&:order_article_id)
    wanted = lambda do |order_article_id|
      q = attrs.fetch(order_article_id.to_s, {})
      [q[:quantity].to_i, q[:tolerance].to_i]
    end
    changed_ids = (attrs.keys.map(&:to_i) | existing.keys).select do |order_article_id|
      goa = existing[order_article_id]
      wanted.call(order_article_id) != [goa ? goa.quantity : 0, goa ? goa.tolerance : 0]
    end
    return if changed_ids.empty?

    # Only articles of this order; unknown ids in the request are ignored.
    order.order_articles.where(id: changed_ids).each do |order_article|
      quantity, tolerance = wanted.call(order_article.id)
      goa = existing[order_article.id] ||
            group_order_articles.where(order_article_id: order_article.id).first_or_create
      goa.update_quantities(quantity, tolerance)
      order_article.update_results!
    end
  end

  def ordergroup_name
    ordergroup ? ordergroup.name : I18n.t('model.group_order.stock_ordergroup_name', :user => updated_by.try(:name) || '?')
  end

end
