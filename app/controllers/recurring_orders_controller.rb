# Recurring orders page (Vue) and its JSON layer. See RecurringOrder for the
# model and RecurringMatch for how an item finds its article.
#
#   GET  /recurring_orders            HTML shell (recurring_orders_app.js)
#   GET  /recurring_orders/data       JSON: the household's items, settings, a
#                                     preview for every open order, recent runs
#   PUT  /recurring_orders            save items and settings ({auto, default_pct, items});
#                                     in automatic mode the open orders get the items right away
#   GET  /recurring_orders/articles   ?supplier_id=&q= articles to base an item on
#                                     (&all=1: the longer list an alternative is picked from)
#   POST /recurring_orders/history    {item} what a draft item would have matched over
#                                     the past year, the price range and a suggested limit
#   POST /recurring_orders/apply      {order_id} add the previewed items to one open order now
#
# Self-contained on purpose, like the other modern pages.
class RecurringOrdersController < ApplicationController
  before_action :ensure_ordergroup_member

  def show
  end

  def data
    render json: RecurringOrdersSerializer.new(@recurring, view_context)
  end

  def update
    @recurring.update!(body)
    applied = @recurring.auto? ? apply_to_open_orders : []
    render json: RecurringOrdersSerializer.new(RecurringOrder.new(@ordergroup), view_context).as_json.merge(saved: true, applied: applied)
  rescue RecurringOrder::Invalid => e
    render status: :unprocessable_entity, json: {error: 'invalid', message: e.message}
  end

  def articles
    render json: {articles: RecurringOrdersSerializer.articles(params[:supplier_id], params[:q], all: params[:all].present?)}
  end

  def history
    render json: @recurring.history(body[:item] || {})
  rescue RecurringOrder::Invalid => e
    render status: :unprocessable_entity, json: {error: 'invalid', message: e.message}
  end

  def apply
    order = Order.open.find_by(id: params[:order_id])
    return render(status: :gone, json: {error: 'closed', message: I18n.t('group_orders.errors.closed')}) unless order
    if @ordergroup.not_enough_apples?
      return render(status: :unprocessable_entity, json: {error: 'apples', message: 'Your household cannot order at the moment (apple points).'})
    end
    entry = @recurring.apply!(order, current_user)
    render json: RecurringOrdersSerializer.new(RecurringOrder.new(@ordergroup), view_context).as_json.merge(applied: [entry].compact)
  rescue StandardError => e
    logger.error("RecurringOrdersController#apply: #{e.class}: #{e.message}")
    render status: :unprocessable_entity, json: {error: 'general', message: I18n.t('group_orders.update.error_general')}
  end

  private

  def body
    raw = params.respond_to?(:to_unsafe_h) ? params.to_unsafe_h : params.to_h
    raw.with_indifferent_access.except(:controller, :action, :format, :recurring_order, :utf8, :authenticity_token)
  end

  def apply_to_open_orders
    return [] if @ordergroup.not_enough_apples?
    suppliers = @recurring.items.map { |i| i['supplier_id'].to_i }.uniq
    Order.open_reverse.where(supplier_id: suppliers).map do |order|
      begin
        RecurringOrder.new(@ordergroup).apply!(order, current_user)
      rescue StandardError => e
        logger.error("RecurringOrdersController: applying to order #{order.id}: #{e.class}: #{e.message}")
        nil
      end
    end.compact
  end

  def ensure_ordergroup_member
    @ordergroup = current_user.ordergroup
    if @ordergroup.nil?
      if request.get? && action_name == 'show'
        redirect_to root_url, alert: I18n.t('group_orders.errors.no_member')
      else
        render status: :forbidden, json: {error: 'no_member', message: I18n.t('group_orders.errors.no_member')}
      end
    else
      @recurring = RecurringOrder.new(@ordergroup)
    end
  end
end
