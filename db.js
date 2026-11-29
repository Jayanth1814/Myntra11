'use strict';
/**
 * Database layer — Supabase (Postgres) via @supabase/supabase-js.
 * Uses the service_role key on the SERVER only.
 */
const fs = require('fs');
const path = require('path');

// tiny .env loader (no dotenv needed)
try {
  fs.readFileSync(path.join(__dirname, '.env'), 'utf8').split(/\r?\n/).forEach(line => {
    const m = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*?)\s*$/);
    if (m && !(m[1] in process.env)) process.env[m[1]] = m[2].replace(/^['"]|['"]$/g, '');
  });
} catch {}

const { createClient } = require('@supabase/supabase-js');

const url = process.env.SUPABASE_URL;
const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
if (!url || !key) {
  console.error('\n  Missing SUPABASE_URL or SUPABASE_SERVICE_ROLE_KEY.\n  Copy .env.example to .env and fill them in.\n');
  process.exit(1);
}

const supabase = createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } });

/** Throw on Supabase error, return data. */
function ok({ data, error }) {
  if (error) { const e = new Error(error.message); e.code = error.code; e.supabase = error; throw e; }
  return data;
}

async function seed() {
  const products = JSON.parse(fs.readFileSync(path.join(__dirname, 'data', 'products.json'), 'utf8'));
  const rows = products.map(p => ({
    id: p.id, brand: p.brand, name: p.name, category: p.category, price: p.price,
    old_price: p.oldPrice, rating: p.rating, reviews: p.reviews, discount: p.discount,
    popularity: p.popularity, is_new: !!p.isNew, image: p.image
  }));
  ok(await supabase.from('products').upsert(rows, { onConflict: 'id' }));
  ok(await supabase.from('coupons').upsert([
    { code: 'MYNTRA10', type: 'percent', value: 10, description: '10% off your bag' },
    { code: 'WELCOME200', type: 'flat', value: 200, description: '₹200 off your bag' }
  ], { onConflict: 'code' }));
  return rows.length;
}

module.exports = { supabase, ok, seed };
