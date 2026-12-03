# Resque job: a new order has opened, add the recurring items of every
# household in automatic mode (see RecurringOrder.order_opened / run_for_order).
class RecurringOrderJob
  @queue = :foodsoft_notifier

  def self.perform(foodcoop, order_id)
    FoodsoftConfig.select_foodcoop(foodcoop) if FoodsoftConfig[:multi_coop_install]
    RecurringOrder.run_for_order(order_id)
  end
end
