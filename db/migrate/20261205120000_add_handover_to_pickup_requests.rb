# Pickup help: where the order goes after the pickup (see PickupRequest).
class AddHandoverToPickupRequests < ActiveRecord::Migration
  def change
    # deliver: bring it to the address; car: keep it in the car, the household fetches it
    add_column :pickup_requests, :handover, :string, null: false, default: 'deliver'
    add_column :pickup_requests, :address, :string
  end
end
