# Requests for another household to pick up an order, for an offered amount (see PickupRequest).
class CreatePickupRequests < ActiveRecord::Migration
  def change
    create_table :pickup_requests do |t|
      t.integer  :ordergroup_id, null: false         # the household whose order needs picking up
      t.integer  :user_id, null: false               # who posted it
      t.date     :pickup, null: false                # the pickup day (orders.pickup)
      t.decimal  :amount, precision: 8, scale: 2, null: false
      t.text     :note
      t.string   :status, null: false, default: 'open'   # open, taken, paid, disputed, cancelled
      t.integer  :helper_ordergroup_id               # the household that offered to do it
      t.integer  :helper_user_id
      t.datetime :accepted_at
      t.datetime :reminded_at                        # day-of reminder sent
      t.datetime :confirm_mail_sent_at               # "did it arrive?" email sent
      t.datetime :confirmed_at                       # delivery confirmed (or reported as not delivered)
      t.integer  :confirmed_by_user_id
      t.boolean  :auto_confirmed, null: false, default: false   # paid because nobody answered in time
      t.datetime :paid_at
      t.datetime :cancelled_at
      t.timestamps null: false
    end
    add_index :pickup_requests, :pickup
    add_index :pickup_requests, :ordergroup_id
    add_index :pickup_requests, :helper_ordergroup_id
  end
end
