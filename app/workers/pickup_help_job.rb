# Resque job: send one pickup-help email (see PickupRequest#notify).
class PickupHelpJob
  @queue = :foodsoft_notifier

  def self.perform(foodcoop, request_id, kind, detail = nil)
    FoodsoftConfig.select_foodcoop(foodcoop) if FoodsoftConfig[:multi_coop_install]
    request = PickupRequest.find_by(id: request_id)
    request.notify_now(kind, detail) if request
  end
end
