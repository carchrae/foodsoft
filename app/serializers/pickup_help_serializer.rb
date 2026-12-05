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
      # prefills the form: the household's contact address
      address: @ordergroup.contact_address.to_s.squish,
      confirm_days: PickupRequest::CONFIRM_DAYS,
      max_amount: PickupRequest::MAX_AMOUNT,
      days: days(mine),
      open: open.map { |r| request_json(r) },
      mine: mine.map { |r| request_json(r) },
      helping: helping.map { |r| request_json(r) },
      urls: {data: @view.data_pickup_help_path, create: @view.pickup_help_path, action: @view.pickup_help_path + '/', home: @view.root_path},
    }
  end

  # The short list on the dashboard (DashboardSerializer): what the household
  # could help with, what it is doing and what it asked for, from today on
  # (and anything still waiting for its answer).
  def compact
    rows = PickupRequest.where(status: %w[open taken]).includes(:ordergroup, :helper_ordergroup).order(:pickup, :id).to_a
    rows.map do |r|
      asking = r.ordergroup_id == @ordergroup.id
      helping = r.helper_ordergroup_id == @ordergroup.id
      next nil unless asking || helping || (r.status == 'open' && r.pickup >= @today)
      next nil if r.status == 'open' && r.pickup < @today
      {
        id: r.id, day: r.pickup.strftime('%a %-d %b'), amount: r.amount.to_f.round(2),
        household: r.ordergroup.try(:name), helper: r.helper_ordergroup.try(:name),
        status: r.status, mine: asking, helping: helping, handover: r.handover, address: (r.deliver? ? r.address : nil),
        # the asking household has to say whether it got the order
        confirm: asking && r.status == 'taken' && r.pickup <= @today,
        url: @view.pickup_help_path(request: r.id),
      }
    end.compact
  end

  private

  # the pickup days ahead the household has an order for
  def days(mine)
    asked = mine.select { |r| %w[open taken].include?(r.status) }.map(&:pickup)
    PickupRequest.pickup_days(@ordergroup, @today).map do |date, orders|
      # supplier names are enough to tell the days apart
      {date: date.iso8601, human: human(date), orders: orders.map(&:name).uniq, asked: asked.include?(date)}
    end
  end

  def request_json(r)
    asking = r.ordergroup_id == @ordergroup.id
    helping = r.helper_ordergroup_id == @ordergroup.id
    party = asking || helping
    {
      id: r.id, pickup: r.pickup.iso8601, pickup_human: human(r.pickup), amount: r.amount.to_f.round(2), note: r.note,
      handover: r.handover, address: (r.deliver? ? r.address : nil),
      status: r.status, past: r.pickup < @today, auto: r.auto_confirmed,
      household: r.ordergroup.try(:name), posted_by: r.user && @view.show_user(r.user),
      helper: r.helper_ordergroup.try(:name), helper_user: r.helper_user && @view.show_user(r.helper_user),
      # the two households see how to reach each other once it is taken
      contact: (party && r.helper_ordergroup_id ? contact(asking ? r.helper_ordergroup : r.ordergroup) : nil),
      orders: r.orders.map(&:name).uniq,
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
