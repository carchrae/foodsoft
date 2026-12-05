# Pickup help page (Vue) and its JSON layer: a household that cannot collect
# its order asks for someone to do it, for an amount. See PickupRequest.
#
#   GET  /pickup_help               HTML shell (pickup_help_app.js); ?request=ID
#                                   scrolls to one request (the link in the emails)
#   GET  /pickup_help/data          JSON, see PickupHelpSerializer
#   POST /pickup_help               post a request ({pickup, amount, note, handover, address});
#                                   save_address also keeps the address as the household's
#   POST /pickup_help/:id/take      offer to do it
#   POST /pickup_help/:id/withdraw  the helper steps back
#   POST /pickup_help/:id/cancel    the asking household cancels
#   POST /pickup_help/:id/confirm   the asking household: {delivered: true|false}
#
# Every action answers with the fresh page data. Self-contained on purpose.
class PickupHelpController < ApplicationController
  before_action :ensure_ordergroup_member, except: [:show]
  before_action :find_request, only: [:take, :withdraw, :cancel, :confirm]

  def show
  end

  def data
    render json: serializer
  end

  def create
    handover = PickupRequest::HANDOVERS.include?(params[:handover].to_s) ? params[:handover].to_s : 'deliver'
    request = PickupRequest.new(ordergroup: @ordergroup, user: current_user, pickup: (Date.parse(params[:pickup].to_s) rescue nil),
                                amount: params[:amount].to_s.tr('$, ', '').presence, note: params[:note].to_s.strip.presence,
                                handover: handover, address: (handover == 'deliver' ? params[:address].to_s.squish.presence : nil))
    if request.save
      # "save as my household's address": for households without one, or to correct it
      if request.address.present? && [true, 'true', 1, '1'].include?(params[:save_address])
        @ordergroup.update_column(:contact_address, request.address)
      end
      render json: serializer.as_json.merge(done: 'created', id: request.id)
    else
      render status: :unprocessable_entity, json: {error: 'invalid', message: request.errors.full_messages.join('. ')}
    end
  end

  def take
    act('taken') { @request.take!(current_user) }
  end

  def withdraw
    act('withdrawn') { @request.withdraw!(current_user) }
  end

  def cancel
    act('cancelled') { @request.cancel!(current_user) }
  end

  def confirm
    delivered = [true, 'true', 1, '1'].include?(params[:delivered])
    act(delivered ? 'paid' : 'disputed') { @request.confirm!(current_user, delivered) }
  end

  private

  def act(done)
    yield
    render json: serializer.as_json.merge(done: done, id: @request.id)
  rescue PickupRequest::Refused => e
    render status: :unprocessable_entity, json: serializer.as_json.merge(error: 'refused', message: e.message)
  end

  def serializer
    PickupHelpSerializer.new(@ordergroup, current_user, view_context)
  end

  def find_request
    @request = PickupRequest.find_by(id: params[:id])
    render(status: :not_found, json: {error: 'missing', message: 'That request no longer exists.'}) unless @request
  end

  def ensure_ordergroup_member
    @ordergroup = current_user.ordergroup
    render(status: :forbidden, json: {error: 'no_member', message: I18n.t('group_orders.errors.no_member')}) unless @ordergroup
  end
end
