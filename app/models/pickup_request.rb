# A household that cannot collect its order on a pickup day asks for someone
# to do it and offers an amount; another household takes it on.
#
#   open      posted, nobody has offered yet
#   taken     another household will pick it up
#   paid      the amount moved from the asking household's account to the helper's
#   disputed  the asking household said it was not delivered; nothing is paid
#   cancelled withdrawn by the asking household (possible until it is paid)
#
# Where the order goes after the pickup (handover):
#   deliver   the helper brings it to the address (prefilled with the
#             household's contact address, the member may change it)
#   car       the helper only fetches it and keeps it in the car; the asking
#             household comes to them for it
#   other     something else, which the note has to describe
#
# What happens when (PickupRequest.daily!, run once a day by cron):
#   on the pickup day     the helper gets a reminder, copied to the asking household
#   the day after         the asking household is asked to confirm the delivery
#   CONFIRM_DAYS later    still no answer: it counts as delivered and is paid
#
# Paying is two account transactions joined by a FinancialLink: minus the
# amount for the asking household, plus the amount for the helper.
#
# Emails go out through PickupHelpMailer: at once for the daily run, through
# PickupHelpJob (Resque) for what members do on the page.
class PickupRequest < ApplicationRecord
  STATUSES = %w[open taken paid disputed cancelled].freeze
  # days after the pickup day the asking household has to answer
  CONFIRM_DAYS = 2
  MAX_AMOUNT = 500
  HANDOVERS = %w[deliver car other].freeze

  class Refused < StandardError; end

  belongs_to :ordergroup
  belongs_to :user
  belongs_to :helper_ordergroup, class_name: 'Ordergroup'
  belongs_to :helper_user, class_name: 'User'

  validates_presence_of :ordergroup_id, :user_id, :pickup
  validates_inclusion_of :status, in: STATUSES
  validates_numericality_of :amount, greater_than: 0, less_than_or_equal_to: MAX_AMOUNT
  validates_length_of :note, maximum: 500
  validates_inclusion_of :handover, in: HANDOVERS
  validates_length_of :address, maximum: 255
  validates_presence_of :address, if: :deliver?, on: :create, message: 'is needed to bring the order to you'
  validates_presence_of :note, if: -> { handover == 'other' }, on: :create, message: 'has to say what should happen after the pickup'
  validate :can_be_posted, on: :create

  scope :active, -> { where(status: %w[open taken]) }
  scope :taken, -> { where(status: 'taken') }

  # {date => [orders]}: the pickup days from today on that the household has an order for
  def self.pickup_days(ordergroup, today = Date.current)
    Order.joins(:group_orders).where(group_orders: {ordergroup_id: ordergroup.id})
         .where('orders.pickup >= ?', today).where(state: %w[open finished])
         .reorder('orders.pickup').distinct.to_a.group_by(&:pickup)
  end

  # the asking household's orders for the day
  def orders
    Order.joins(:group_orders).where(group_orders: {ordergroup_id: ordergroup_id}).where(pickup: pickup).reorder('orders.id').distinct
  end

  def deliver?
    handover == 'deliver'
  end

  # one line for emails: what the helper does with the order
  def handover_line
    case handover
    when 'car' then "Keep it in your car: #{ordergroup.try(:name)} will come to you for it."
    when 'other' then 'After the pickup: see the note.'
    else "Bring it to: #{address}"
    end
  end

  def confirm_by
    pickup + CONFIRM_DAYS
  end

  # ---- what members do ---------------------------------------------------------------

  def take!(by_user)
    group = by_user.ordergroup
    with_lock do
      raise Refused, (status == 'taken' ? 'Someone else has already offered to do this one.' : 'This request is no longer open.') unless status == 'open'
      raise Refused, 'You need to belong to a household to offer.' unless group
      raise Refused, 'This is your own request.' if group.id == ordergroup_id
      raise Refused, 'The pickup day has passed.' if pickup < Date.current
      update_attributes!(status: 'taken', helper_ordergroup: group, helper_user: by_user, accepted_at: Time.now)
    end
    notify('taken')
  end

  # the helper steps back: the request is open again
  def withdraw!(by_user)
    with_lock do
      raise Refused, 'Only the household that offered can withdraw.' unless status == 'taken' && by_user.ordergroup.try(:id) == helper_ordergroup_id
      @withdrawn = helper_ordergroup
      update_attributes!(status: 'open', helper_ordergroup: nil, helper_user: nil, accepted_at: nil, reminded_at: nil, confirm_mail_sent_at: nil)
    end
    notify('withdrawn', @withdrawn.name)
  end

  def cancel!(by_user)
    helper = nil
    with_lock do
      raise Refused, 'Only the household that asked can cancel.' unless by_user.ordergroup.try(:id) == ordergroup_id
      raise Refused, 'This request can no longer be cancelled.' unless %w[open taken].include?(status)
      helper = helper_ordergroup_id
      update_attributes!(status: 'cancelled', cancelled_at: Time.now)
    end
    notify('cancelled') if helper
  end

  # the asking household says whether the order arrived
  def confirm!(by_user, delivered)
    raise Refused, 'Only the household that asked can confirm.' unless by_user.ordergroup.try(:id) == ordergroup_id
    raise Refused, 'There is nothing to confirm yet.' unless status == 'taken' && pickup <= Date.current
    if delivered
      pay!(by_user)
      notify('paid')
    else
      with_lock do
        raise Refused, 'There is nothing to confirm.' unless status == 'taken'
        update_attributes!(status: 'disputed', confirmed_at: Time.now, confirmed_by_user_id: by_user.id)
      end
      notify('disputed')
    end
  end

  # moves the amount from the asking household to the helper
  def pay!(by_user, auto: false)
    with_lock do
      raise Refused, 'This request cannot be paid.' unless status == 'taken' && helper_ordergroup
      day = pickup.strftime('%-d %b %Y')
      link = FinancialLink.create!
      type = FinancialTransactionType.default
      ordergroup.add_financial_transaction!(-amount, "Pickup help #{day}: paid to #{helper_ordergroup.name}", by_user, type, link)
      helper_ordergroup.add_financial_transaction!(amount, "Pickup help #{day}: picked up for #{ordergroup.name}", by_user, type, link)
      update_attributes!(status: 'paid', paid_at: Time.now, confirmed_at: Time.now, confirmed_by_user_id: (auto ? nil : by_user.id), auto_confirmed: auto)
    end
  end

  # ---- once a day ----------------------------------------------------------------------

  # Returns what it did, for the rake task's output.
  def self.daily!(today = Date.current)
    done = {reminded: 0, asked: 0, paid: 0}
    taken.where(pickup: today, reminded_at: nil).each do |request|
      request.notify_now('reminder')
      request.update_column(:reminded_at, Time.now)
      done[:reminded] += 1
    end
    taken.where('pickup < ?', today).where(confirm_mail_sent_at: nil).each do |request|
      request.notify_now('confirm')
      request.update_column(:confirm_mail_sent_at, Time.now)
      done[:asked] += 1
    end
    taken.where('pickup < ?', today - CONFIRM_DAYS).each do |request|
      begin
        request.pay!(request.user || request.ordergroup.users.first, auto: true)
        request.notify_now('paid')
        done[:paid] += 1
      rescue StandardError => e
        Rails.logger.error("PickupRequest.daily! paying #{request.id}: #{e.class}: #{e.message}")
      end
    end
    done
  end

  # ---- emails --------------------------------------------------------------------------

  # queued, so the page does not wait for the mail server
  def notify(kind, detail = nil)
    Resque.enqueue(PickupHelpJob, FoodsoftConfig.scope, id, kind, detail)
  rescue StandardError => e
    Rails.logger.error("PickupRequest#notify(#{kind}) #{id}: #{e.class}: #{e.message}")
  end

  def notify_now(kind, detail = nil)
    request = self
    Mailer.deliver_now_with_default_locale { PickupHelpMailer.notice(request, kind, detail) }
  end

  private

  def can_be_posted
    return if pickup.nil? || ordergroup.nil?
    errors.add(:pickup, 'is in the past') if pickup < Date.current
    errors.add(:pickup, 'is not a day you have an order to pick up') unless self.class.pickup_days(ordergroup).key?(pickup)
    if self.class.active.where(ordergroup_id: ordergroup_id, pickup: pickup).exists?
      errors.add(:base, 'You already have a request for that day.')
    end
    if amount && amount > 0 && ordergroup.ordering_balance - amount < (FoodsoftConfig[:minimum_balance] || 0)
      errors.add(:amount, 'is more than your credit allows')
    end
  end
end
