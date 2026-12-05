# Emails for pickup help (PickupRequest). One message, worded by kind:
#
#   taken      to the asking household: someone will pick up your order
#   withdrawn  to the asking household: they stepped back, the request is open again
#   cancelled  to the helper: the request was cancelled
#   reminder   to the helper on the pickup day, copied to the asking household
#   confirm    to the asking household the day after: did it arrive?
#   paid       to the helper, copied to the asking household
#   disputed   to the helper, copied to the asking household: reported as not delivered
#
# A subclass of Mailer for its layout, sender and subject prefix.
class PickupHelpMailer < Mailer
  SUBJECTS = {
    'taken' => 'Someone will pick up your order on %{day}',
    'withdrawn' => 'Your pickup request for %{day} is open again',
    'cancelled' => 'The pickup request for %{day} was cancelled',
    'reminder' => 'Reminder: you are picking up an order for %{household} today',
    'confirm' => 'Did your order arrive on %{day}?',
    'paid' => 'Pickup help for %{day}: %{amount} paid',
    'disputed' => 'Pickup help for %{day}: reported as not delivered',
  }.freeze
  TO_HELPER = %w[cancelled reminder paid disputed].freeze
  COPIED = %w[reminder paid disputed].freeze

  def notice(request, kind, detail = nil)
    @request = request
    @kind = kind
    @detail = detail
    @day = request.pickup.strftime('%A, %-d %B')
    @amount = format('$%.2f', request.amount)
    @asking = request.ordergroup
    @helper = request.helper_ordergroup
    @orders = request.orders.map { |o| OrderCatalogueSerializer.order_label(o) }
    @url = pickup_help_url(request: request.id)
    asking = addresses(@asking)
    helping = addresses(@helper)
    to, cc = TO_HELPER.include?(kind) ? [helping, (COPIED.include?(kind) ? asking : nil)] : [asking, nil]
    raise MailCancelled, "pickup request #{request.id}: nobody to write to" if to.empty?
    headers = {to: to, subject: format(SUBJECTS.fetch(kind), day: @day, household: @asking.name, amount: @amount)}
    headers[:cc] = cc if cc.present?
    mail headers
  end

  private

  def addresses(ordergroup)
    ordergroup ? ordergroup.users.map(&:email).reject(&:blank?).uniq : []
  end
end
