# Myntra Men's Fashion — Full-Stack Store (Supabase)

Vanilla JS frontend → Node.js REST API → **Supabase (Postgres)**.
Frontend and backend are connected: the browser calls `/api/*` on the same server (cookie session), and the server reads/writes Supabase.

## Setup (5 steps)

1. Create a project at https://supabase.com
2. Supabase Dashboard → **SQL Editor** → New query → paste all of `supabase/schema.sql` → **Run**
3. Dashboard → **Project Settings → API**: copy the **Project URL** and the **service_role** key
4. Copy `.env.example` to `.env` and fill in:
   ```
   SUPABASE_URL=https://xxxx.supabase.co
   SUPABASE_SERVICE_ROLE_KEY=eyJ...
   ```
5. Install, seed, run (Node 18+):
   ```bash
   npm install
   npm run seed     # loads the 40 products + coupons into Supabase
   npm start        # http://localhost:3000
   ```

> The `service_role` key is a secret. Keep it only in `.env` (server). Never put it in `public/` or commit it.
> Tables have Row Level Security enabled with no public policies, so the public anon key cannot read your users/orders.

## Structure
```
server.js            REST API + static server
db.js                Supabase client + seed helper
scripts/seed.js      npm run seed
supabase/schema.sql  tables, RLS, add_to_cart() and place_order() functions
data/products.json   seed data
public/              frontend (index.html, style.css, script.js)
```

## API
`GET /api/products`, `POST /api/auth/register|login|logout`, `GET /api/auth/me`,
`GET/POST /api/cart`, `PUT/DELETE /api/cart/:id`, `POST /api/wishlist/toggle`,
`POST /api/coupons/validate`, `GET/POST /api/orders`, `GET /api/health`

Orders are priced server-side inside the `place_order()` SQL function (atomic), so the browser can't tamper with totals.
Card numbers/CVV are never stored (only "Card ending 1234").
