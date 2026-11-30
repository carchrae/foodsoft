# Modern (Vue) statistics page: how past orders went, per supplier, and which
# articles tend to fill their cases.
#
#   GET /order_stats              HTML shell that boots the Vue app (see order_stats_app.js)
#   GET /order_stats/data?months= JSON, see OrderStatsSerializer
#
# Read-only and open to every member. Self-contained on purpose so it can be
# carried over to another branch as a drop-in.
class OrderStatsController < ApplicationController
  def show
  end

  def data
    render json: OrderStatsSerializer.new(params[:months], current_user.ordergroup)
  end
end
