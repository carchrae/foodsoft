Foodsoft::Application.routes.draw do

  get "order_comments/new"

  get "comments/new"

  get "sessions/new"

  root to: 'sessions#redirect_to_foodcoop', as: nil

  scope '/:foodcoop' do

    use_doorkeeper

    # Root path
    root to: 'home#index'

    ########### Sessions

    get   '/login' => 'sessions#new', as: 'login'
    get   '/logout' => 'sessions#destroy', as: 'logout'
    get   '/join' => 'login#join', as: :join
    get   '/login/forgot_password' => 'login#forgot_password', as: :forgot_password
    post  '/login/reset_password' => 'login#reset_password', as: :reset_password
    get   '/login/new_password' => 'login#new_password', as: :new_password
    patch '/login/update_password' => 'login#update_password', as: :update_password
    match '/login/accept_invitation/:token' => 'login#accept_invitation', as: :accept_invitation, via: [:get, :post]
    resources :sessions, only: [:new, :create, :destroy]

    get '/foodcoop.css' => 'styles#foodcoop', as: 'foodcoop_css'

    ########### User specific

    get   '/home/profile', as: 'my_profile'
    patch '/home/update_profile', as: 'update_profile'
    get   '/home/ordergroup' => 'home#ordergroup', as: 'my_ordergroup'
    post  '/home/cancel_membership' => 'home#cancel_membership', as: 'cancel_membership'

    ############ Orders, ordering
    #
    get 'orders/:id/nearly_full_articles', to: 'orders#nearly_full_articles', as: :nearly_full

    resources :orders do
      member do
        post :finish
        post :add_comment
        post :send_result_to_supplier

        get :receive
        post :receive

        get :receive_on_order_article_create
        get :receive_on_order_article_update

        get :swap
        get :swap_all
        patch :swap_update
      end

      resources :order_articles
    end

    resources :pickups, only: [:index] do
      post :document, on: :collection
    end

    resources :group_orders do
      get :archive, on: :collection
    end

    # Modern (Vue) ordering pages and their JSON layer, :id is the order id. See OrderingController.
    # /ordering shows every open order on one page, /ordering/:id a single order.
    resources :ordering, only: [:index, :show, :update], controller: :ordering do
      get :all, on: :collection
      get :data, on: :member
      get :prices, on: :member
      get :catalogue, on: :member
      post :add_article, on: :member
    end

    # Modern (Vue) "copy order" page, :id is the order being copied. See OrderCopyController.
    get  'order_copy/:id',      to: 'order_copy#show',   as: :order_copy
    get  'order_copy/:id/data', to: 'order_copy#data',   as: :data_order_copy
    get  'order_copy/:id/prices/:article_id', to: 'order_copy#prices', as: :prices_order_copy
    post 'order_copy/:id',      to: 'order_copy#create'
    patch 'order_copy/:id',     to: 'order_copy#update'

    # Modern (Vue) swap page JSON layer, :id is the order id. See SwapController.
    resources :swap, only: [:update], controller: :swap do
      get :data, on: :member
    end

    # Modern (Vue) order management page and its JSON layer, :id is the order id.
    # See OrderManageController.
    resources :manage, only: [:show], controller: :order_manage do
      get :data, on: :member
      get :fair_extra, on: :member    # preview of a fair share of the extra (FairExtra)
      post :fair_extra, on: :member   # apply it
    end

    # Modern (Vue) dashboard and its JSON layer. See DashboardController.
    resource :dashboard, only: [:show], controller: :dashboard do
      get :data
      get :search
    end

    # Modern (Vue) statistics on past orders. See OrderStatsController.
    resource :order_stats, only: [:show], controller: :order_stats do
      get :data
    end

    # Recurring orders (Vue): items a household wants on every order. See RecurringOrdersController.
    resource :recurring_orders, only: [:show, :update], controller: :recurring_orders do
      get :data
      get :articles
      post :history
      post :apply
    end

    # Pickup help (Vue): ask another household to collect your order. See PickupHelpController.
    get  'pickup_help',               to: 'pickup_help#show',     as: :pickup_help
    get  'pickup_help/data',          to: 'pickup_help#data',     as: :data_pickup_help
    post 'pickup_help',               to: 'pickup_help#create'
    post 'pickup_help/:id/take',      to: 'pickup_help#take'
    post 'pickup_help/:id/withdraw',  to: 'pickup_help#withdraw'
    post 'pickup_help/:id/cancel',    to: 'pickup_help#cancel'
    post 'pickup_help/:id/confirm',   to: 'pickup_help#confirm'

    resources :group_order_articles

    resources :order_comments, only: [:new, :create]

    ############ Foodcoop orga

    resources :invites, only: [:new, :create]

    resources :tasks do
      collection do
        get :user
        get :archive
        get :workgroup
      end
      member do
        post :accept
        post :reject
        post :set_done
      end
    end

    namespace :foodcoop do
      root to: 'users#index'

      resources :users, only: [:index]

      resources :ordergroups, only: [:index]

      resources :workgroups, only: [:index, :edit, :update]
    end

    ########### Article management

    resources :stock_takings do
      collection do
        get :fill_new_stock_article_form
        post :add_stock_article
      end
    end

    resources :stock_articles, controller: 'stockit' do
      get :copy
      collection do
        get :derive

        get :index_on_stock_article_create
        get :index_on_stock_article_update

        get :show_on_stock_article_update
      end
    end

    resources :suppliers do
      get :shared_suppliers, on: :collection

      resources :deliveries do
        collection do
          post :add_stock_change

          get :form_on_stock_article_create
          get :form_on_stock_article_update
        end
      end

      resources :articles do
        collection do
          post :update_selected
          get :edit_all
          post :update_all
          get :upload
          post :parse_upload
          post :create_from_upload
          get :shared
          get :import
          post :sync
          post :update_synchronized
        end
      end
    end

    resources :article_categories

    ########### Finance

    namespace :finance do
      root to: 'base#index'

      resources :order, controller: 'balancing', path: 'balancing' do
        member do
          get :update_summary
          get :edit_note
          put :update_note

          get :confirm
          post :close
          patch :close_direct
          patch :reopen

          get :new_on_order_article_create
          get :new_on_order_article_update

          post :write_off_to_group_expenses
          post :reduce_price_to_supplier
        end
      end

      resources :invoices do
        get :attachment
        get :form_on_supplier_id_change, on: :collection
        get :unpaid, on: :collection
      end

      resources :links, controller: 'financial_links', only: [:create, :show] do
        member do
          get :index_bank_transaction
          put 'bank_transactions/:bank_transaction', action: 'add_bank_transaction', as: 'add_bank_transaction'
          delete 'bank_transactions/:bank_transaction', action: 'remove_bank_transaction', as: 'remove_bank_transaction'

          get :index_financial_transaction
          put 'financial_transactions/:financial_transaction', action: 'add_financial_transaction', as: 'add_financial_transaction'
          delete 'financial_transactions/:financial_transaction', action: 'remove_financial_transaction', as: 'remove_financial_transaction'

          get :index_invoice
          put 'invoices/:invoice', action: 'add_invoice', as: 'add_invoice'
          delete 'invoices/:invoice', action: 'remove_invoice', as: 'remove_invoice'
        end
      end

      resources :ordergroups, only: [:index] do
        resources :financial_transactions, as: :transactions
      end
      get 'transactions' => 'financial_transactions#index_collection'

      get 'transactions/new_collection' => 'financial_transactions#new_collection', as: 'new_transaction_collection'
      post 'transactions/create_collection' => 'financial_transactions#create_collection', as: 'create_transaction_collection'

      resources :bank_accounts, only: [:index] do
        member do
          get :import
        end

        resources :bank_transactions, as: :transactions
      end

      resources :bank_transactions, only: [:index, :show]

    end

    ########### Administration

    namespace :admin do
      root to: 'base#index'

      resources :finances, only: [:index] do
        get :update_bank_accounts, on: :collection
        get :update_transaction_types, on: :collection
      end

      resources :bank_accounts
      resources :financial_transaction_classes
      resources :financial_transaction_types

      resources :users do
        post :restore, on: :member
        post :sudo, on: :member
      end

      # Create accounts for new members from rows pasted out of the sign-up
      # spreadsheet. See Admin::MemberSignupsController.
      resources :member_signups, only: [:new, :create] do
        post :preview, on: :collection
      end

      resources :workgroups do
        get :memberships, on: :member
      end

      resources :ordergroups do
        get :memberships, on: :member
      end

      resources :mail_delivery_status, only: [:index, :show, :destroy] do
        delete :index, on: :collection, action: :destroy_all
      end

      resource :config, only: [:show, :update] do
        get :list
      end
    end

    ############## API

    namespace :api do
      namespace :v1 do
        resource :config, only: [:show]
        resource :navigation, only: [:show]

        namespace :user do
          root to: 'users#show'
        end
      end
    end

    ############## Feedback

    resource :feedback, only: [:new, :create], controller: 'feedback'

    ############## The rest

    resources :users, only: [:index]

  end # End of /:foodcoop scope
end
