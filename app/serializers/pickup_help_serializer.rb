# JSON for the pickup help page (PickupHelpController): the days the household
# could ask for, the open requests of others, and the household's own requests
# and offers with what it may do to each.
class PickupHelpSerializer
  RECENT = 60 # days of finished requests shown

  def initialize(ordergroup, user, view)
    @ordergroup = ordergroup
    @user = user
    @view = view
    @today = Date.current
  end

  def as_json(*)
    mine = PickupRequest.where(ordergroup_id: @ordergroup.id).where('pickup >= ?', @today - RECENT).order('pickup DESC').to_a
    helping = PickupRequest.where(helper_ordergroup_id: @ordergroup.id).where('pickup >= ?', @today - RECENT).order('pickup DESC').to_a
    open = PickupRequest.where(status: 'open').where('pickup >= ?', @today).where.not(ordergroup_id: @ordergroup.id).order(:pickup).to_a
    {
      household: @ordergroup.name,
      credit: @ordergroup.ordering_balance.to_f.round(2),
      confirm_days: PickupRequest::CONFIRM_DAYS,
      max_amount: PickupRequest::MAX_AMOUNT,
      days: days(mine),
      open: open.map { |r| request_json(r) },
      mine: mine.map { |r| request_json(r) },
      helping: helping.map { |r| request_json(r) },
      urls: {data: @view.data_pickup_help_path, create: @view.pickup_help_path, action: @view.pickup_help_path + '/', home: @view.root_path},
    }
  end

  private

  # the pickup days ahead the household has an order for
  def days(mine)
    asked = mine.select { |r| %w[open taken].include?(r.status) }.map(&:pickup)
    PickupRequest.pickup_days(@ordergroup, @today).map do |date, orders|
      {date: date.iso8601, human: human(date), orders: orders.map { |o| OrderCatalogueSerializer.order_label(o) }, asked: asked.include?(date)}
    end
  end

  def request_json(r)
    asking = r.ordergroup_id == @ordergroup.id
    helping = r.helper_ordergroup_id == @ordergroup.id
    party = asking || helping
    {
      id: r.id, pickup: r.pickup.iso8601, pickup_human: human(r.pickup), amount: r.amount.to_f.round(2), note: r.note,
      status: r.status, past: r.pickup < @today, auto: r.auto_confirmed,
      household: r.ordergroup.try(:name), posted_by: r.user && @view.show_user(r.user),
      helper: r.helper_ordergroup.try(:name), helper_user: r.helper_user && @view.show_user(r.helper_user),
      # the two households see how to reach each other once it is taken
      contact: (party && r.helper_ordergroup_id ? contact(asking ? r.helper_ordergroup : r.ordergroup) : nil),
      orders: r.orders.map { |o| OrderCatalogueSerializer.order_label(o) },
      confirm_by_human: human(r.confirm_by),
      mine: asking, helping: helping,
      can: {
        take: !asking && r.status == 'open' && r.pickup >= @today,
        withdraw: helping && r.status == 'taken',
        cancel: asking && %w[open taken].include?(r.status),
        confirm: asking && r.status == 'taken' && r.pickup <= @today,
      },
    }
  end

  def contact(ordergroup)
    return nil unless ordergroup
    {emails: ordergroup.users.map(&:email).reject(&:blank?).uniq, phone: ordergroup.contact_phone.presence}
  end

  def human(date)
    date.strftime('%A, %-d %B')
  end
end
