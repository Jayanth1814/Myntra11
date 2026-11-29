'use strict';
/**
 * Myntra store — REST API + static file server.
 * Data layer: Supabase (Postgres).
 */
const http = require('http');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { supabase, ok } = require('./db');

const PORT = Number(process.env.PORT) || 3000;
const PUBLIC_DIR = path.join(__dirname, 'public');
const SESSION_DAYS = 30;
const FREE_DELIVERY_MIN = 999;
const DELIVERY_FEE = 99;

/* ---------------------------------------------------------- helpers */

class HttpError extends Error {
  constructor(status, message) { super(message); this.status = status; }
}

const send = (res, status, body, headers = {}) => {
  const data = JSON.stringify(body);
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
    ...headers
  });
  res.end(data);
};

function readBody(req) {
  return new Promise((resolve, reject) => {
    let size = 0;
    const chunks = [];
    req.on('data', c => {
      size += c.length;
      if (size > 100_000) { reject(new HttpError(413, 'Payload too large')); req.destroy(); return; }
      chunks.push(c);
    });
    req.on('end', () => {
      if (!chunks.length) return resolve({});
      try { resolve(JSON.parse(Buffer.concat(chunks).toString('utf8'))); }
      catch { reject(new HttpError(400, 'Invalid JSON body')); }
    });
    req.on('error', reject);
  });
}

function parseCookies(req) {
  const out = {};
  (req.headers.cookie || '').split(';').forEach(p => {
    const i = p.indexOf('=');
    if (i > 0) out[p.slice(0, i).trim()] = decodeURIComponent(p.slice(i + 1).trim());
  });
  return out;
}

const sessionCookie = (token, maxAgeSec) =>
  `sid=${token}; HttpOnly; SameSite=Lax; Path=/; Max-Age=${maxAgeSec}`;

/* simple in-memory rate limiter for auth endpoints */
const attempts = new Map();
function rateLimit(key, max = 10, windowMs = 15 * 60 * 1000) {
  const now = Date.now();
  const rec = (attempts.get(key) || []).filter(t => now - t < windowMs);
  if (rec.length >= max) throw new HttpError(429, 'Too many attempts. Please try again later.');
  rec.push(now);
  attempts.set(key, rec);
}
setInterval(() => attempts.clear(), 60 * 60 * 1000).unref();

/* ---------------------------------------------------------- auth */

function hashPassword(password, salt = crypto.randomBytes(16).toString('hex')) {
  const hash = crypto.scryptSync(password, salt, 64).toString('hex');
  return { hash, salt };
}

function verifyPassword(password, hash, salt) {
  const test = crypto.scryptSync(password, salt, 64);
  const real = Buffer.from(hash, 'hex');
  return test.length === real.length && crypto.timingSafeEqual(test, real);
}

async function createSession(userId) {
  const token = crypto.randomBytes(32).toString('hex');
  const expires = new Date(Date.now() + SESSION_DAYS * 864e5).toISOString();
  ok(await supabase.from('sessions').insert({ token, user_id: userId, expires_at: expires }));
  return token;
}

async function getUser(req) {
  const token = parseCookies(req).sid;
  if (!token) return null;
  const row = ok(await supabase.from('sessions')
    .select('expires_at, users(id, name, email, mobile)').eq('token', token).maybeSingle());
  if (!row || !row.users) return null;
  if (new Date(row.expires_at) < new Date()) {
    await supabase.from('sessions').delete().eq('token', token);
    return null;
  }
  const u = row.users;
  return { id: u.id, name: u.name, email: u.email, mobile: u.mobile };
}

async function requireUser(req) {
  const u = await getUser(req);
  if (!u) throw new HttpError(401, 'Please login to continue.');
  return u;
}

const publicUser = u => ({ id: u.id, name: u.name, email: u.email, mobile: u.mobile });

/* ---------------------------------------------------------- shaping */

const productRow = p => ({
  id: p.id, brand: p.brand, name: p.name, category: p.category,
  price: p.price, oldPrice: p.old_price, rating: Number(p.rating), reviews: p.reviews,
  discount: p.discount, popularity: p.popularity, isNew: !!p.is_new, image: p.image
});

async function getCart(userId) {
  const rows = ok(await supabase.from('cart_items').select('product_id, quantity')
    .eq('user_id', userId).order('added_at'));
  return rows.map(r => ({ id: r.product_id, quantity: r.quantity }));
}

async function getWishlist(userId) {
  const rows = ok(await supabase.from('wishlist_items').select('product_id')
    .eq('user_id', userId).order('created_at'));
  return rows.map(r => r.product_id);
}

async function getOrders(userId) {
  const orders = ok(await supabase.from('orders')
    .select('*, order_items(product_id, quantity, name, brand, image, price)')
    .eq('user_id', userId).order('created_at'));
  return orders.map(o => ({
    id: o.id,
    date: new Date(o.created_at).toISOString(),
    items: o.order_items.map(i => ({ id: i.product_id, quantity: i.quantity, name: i.name, brand: i.brand, image: i.image, price: i.price })),
    subtotal: o.subtotal, discount: o.discount, delivery: o.delivery, total: o.total,
    coupon: o.coupon_code,
    payment: o.payment_method,
    status: o.status,
    address: `${o.ship_address}, ${o.ship_city} - ${o.ship_pincode}`
  }));
}

async function findCoupon(code) {
  if (!code) return null;
  return ok(await supabase.from('coupons').select('code, type, value, description')
    .eq('code', String(code).trim().toUpperCase()).eq('active', true).maybeSingle());
}

/* ---------------------------------------------------------- validation */

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const str = (v, max = 200) => (typeof v === 'string' ? v.trim().slice(0, max) : '');

async function productId(v) {
  const id = Number(v);
  if (!Number.isInteger(id) || id <= 0) throw new HttpError(400, 'Invalid product id.');
  const row = ok(await supabase.from('products').select('id').eq('id', id).maybeSingle());
  if (!row) throw new HttpError(404, 'Product not found.');
  return id;
}

/* ---------------------------------------------------------- routes */

const routes = [];
const route = (method, pattern, handler) => {
  const keys = [];
  const re = new RegExp('^' + pattern.replace(/:(\w+)/g, (_, k) => { keys.push(k); return '([^/]+)'; }) + '$');
  routes.push({ method, re, keys, handler });
};

/* --- products --- */
route('GET', '/api/products', async () => ({
  products: ok(await supabase.from('products').select('*').order('id')).map(productRow)
}));

route('GET', '/api/products/:id', async ({ params }) => {
  const p = ok(await supabase.from('products').select('*').eq('id', Number(params.id)).maybeSingle());
  if (!p) throw new HttpError(404, 'Product not found.');
  return { product: productRow(p) };
});

/* --- auth --- */
route('POST', '/api/auth/register', async ({ req, body }) => {
  rateLimit('reg:' + req.socket.remoteAddress, 20);
  const name = str(body.name, 80);
  const email = str(body.email, 120).toLowerCase();
  const mobile = str(body.mobile, 15).replace(/\s+/g, '');
  const password = typeof body.password === 'string' ? body.password : '';

  if (name.length < 2) throw new HttpError(400, 'Please enter your name.');
  if (!EMAIL_RE.test(email)) throw new HttpError(400, 'Please enter a valid email address.');
  if (!/^\d{10}$/.test(mobile)) throw new HttpError(400, 'Mobile number must be 10 digits.');
  if (password.length < 6) throw new HttpError(400, 'Password must be at least 6 characters.');

  if (ok(await supabase.from('users').select('id').ilike('email', email).maybeSingle()))
    throw new HttpError(409, 'An account with this email already exists. Please login.');
  if (ok(await supabase.from('users').select('id').eq('mobile', mobile).maybeSingle()))
    throw new HttpError(409, 'An account with this mobile number already exists. Please login.');

  const { hash, salt } = hashPassword(password);
  const user = ok(await supabase.from('users')
    .insert({ name, email, mobile, password_hash: hash, salt }).select('id').single());
  const token = await createSession(user.id);
  return {
    status: 201,
    headers: { 'Set-Cookie': sessionCookie(token, SESSION_DAYS * 86400) },
    body: { user: { id: user.id, name, email, mobile } }
  };
});

route('POST', '/api/auth/login', async ({ req, body }) => {
  rateLimit('login:' + req.socket.remoteAddress);
  const id = str(body.identifier ?? body.email, 120).toLowerCase();
  const password = typeof body.password === 'string' ? body.password : '';
  if (!id || !password) throw new HttpError(400, 'Email/mobile and password are required.');

  const esc = id.replace(/[\\%_]/g, c => '\\' + c);
  let user = ok(await supabase.from('users').select('*').ilike('email', esc).limit(1).maybeSingle());
  if (!user) user = ok(await supabase.from('users').select('*').eq('mobile', id).limit(1).maybeSingle());
  if (!user) throw new HttpError(401, 'No account found with that email or mobile number.');
  if (!verifyPassword(password, user.password_hash, user.salt))
    throw new HttpError(401, 'Incorrect password.');

  const token = await createSession(user.id);
  return {
    headers: { 'Set-Cookie': sessionCookie(token, SESSION_DAYS * 86400) },
    body: { user: publicUser(user) }
  };
});

route('POST', '/api/auth/logout', async ({ req }) => {
  const token = parseCookies(req).sid;
  if (token) await supabase.from('sessions').delete().eq('token', token);
  return { headers: { 'Set-Cookie': sessionCookie('', 0) }, body: { ok: true } };
});

route('GET', '/api/auth/me', async ({ req }) => {
  const user = await getUser(req);
  if (!user) return { user: null, cart: [], wishlist: [], orders: [] };
  const [cart, wishlist, orders] = await Promise.all([getCart(user.id), getWishlist(user.id), getOrders(user.id)]);
  return { user, cart, wishlist, orders };
});

/* --- cart --- */
route('GET', '/api/cart', async ({ req }) => ({ cart: await getCart((await requireUser(req)).id) }));

route('POST', '/api/cart', async ({ req, body }) => {
  const user = await requireUser(req);
  const pid = await productId(body.productId);
  const qty = Math.min(Math.max(parseInt(body.quantity ?? 1, 10) || 1, 1), 10);
  ok(await supabase.rpc('add_to_cart', { p_user: user.id, p_product: pid, p_qty: qty }));
  return { cart: await getCart(user.id) };
});

route('PUT', '/api/cart/:id', async ({ req, params, body }) => {
  const user = await requireUser(req);
  const pid = await productId(params.id);
  const qty = parseInt(body.quantity, 10);
  if (!Number.isInteger(qty) || qty < 0) throw new HttpError(400, 'Invalid quantity.');
  if (qty === 0) {
    ok(await supabase.from('cart_items').delete().eq('user_id', user.id).eq('product_id', pid));
  } else {
    ok(await supabase.from('cart_items').upsert(
      { user_id: user.id, product_id: pid, quantity: Math.min(qty, 10) },
      { onConflict: 'user_id,product_id' }));
  }
  return { cart: await getCart(user.id) };
});

route('DELETE', '/api/cart/:id', async ({ req, params }) => {
  const user = await requireUser(req);
  ok(await supabase.from('cart_items').delete().eq('user_id', user.id).eq('product_id', Number(params.id)));
  return { cart: await getCart(user.id) };
});

/* --- wishlist --- */
route('GET', '/api/wishlist', async ({ req }) => ({ wishlist: await getWishlist((await requireUser(req)).id) }));

route('POST', '/api/wishlist/toggle', async ({ req, body }) => {
  const user = await requireUser(req);
  const pid = await productId(body.productId);
  const has = ok(await supabase.from('wishlist_items').select('product_id')
    .eq('user_id', user.id).eq('product_id', pid).maybeSingle());
  if (has) ok(await supabase.from('wishlist_items').delete().eq('user_id', user.id).eq('product_id', pid));
  else ok(await supabase.from('wishlist_items').insert({ user_id: user.id, product_id: pid }));
  return { added: !has, wishlist: await getWishlist(user.id) };
});

/* --- coupons --- */
route('POST', '/api/coupons/validate', async ({ req, body }) => {
  await requireUser(req);
  const coupon = await findCoupon(body.code);
  if (!coupon) throw new HttpError(400, 'Invalid coupon.\n\nTry:\nMYNTRA10\nWELCOME200');
  return { coupon };
});

/* --- orders --- */
route('GET', '/api/orders', async ({ req }) => ({ orders: await getOrders((await requireUser(req)).id) }));

route('POST', '/api/orders', async ({ req, body }) => {
  const user = await requireUser(req);

  const ship = {
    name: str(body.name, 80) || user.name,
    mobile: str(body.mobile, 15) || user.mobile,
    pincode: str(body.pincode, 6),
    city: str(body.city, 80),
    address: str(body.address, 300)
  };
  if (!/^\d{6}$/.test(ship.pincode) || !ship.city || !ship.address)
    throw new HttpError(400, 'Please complete your delivery address.');

  const method = str(body.paymentMethod, 10).toUpperCase();
  const detail = body.paymentDetail || {};
  let paymentDetail = null;
  if (method === 'UPI') {
    const upi = str(detail.upiId, 80);
    if (!/^[\w.\-]{2,}@[\w.\-]{2,}$/.test(upi)) throw new HttpError(400, 'Please enter a valid UPI ID.');
    paymentDetail = upi;
  } else if (method === 'CARD') {
    const digits = str(detail.cardNumber, 30).replace(/\D/g, '');
    if (digits.length < 12 || !str(detail.expiry, 7) || !/^\d{3,4}$/.test(str(detail.cvv, 4)))
      throw new HttpError(400, 'Please complete your card details.');
    paymentDetail = 'Card ending ' + digits.slice(-4); // never store full PAN / CVV
  } else if (method === 'COD' || method === 'NETBANKING' || method === 'WALLET') {
    paymentDetail = null;
  } else {
    throw new HttpError(400, 'Please choose a payment method.');
  }

  // Atomic, server-priced order placement (see place_order() in supabase/schema.sql)
  const { data: orderId, error } = await supabase.rpc('place_order', {
    p_user: user.id, p_coupon: str(body.coupon, 30) || null, p_method: method, p_detail: paymentDetail,
    p_name: ship.name, p_mobile: ship.mobile, p_address: ship.address, p_city: ship.city, p_pincode: ship.pincode
  });
  if (error) {
    if (/EMPTY_BAG/.test(error.message)) throw new HttpError(400, 'Your bag is empty.');
    throw error;
  }
  const order = (await getOrders(user.id)).find(o => o.id === orderId);
  return { status: 201, body: { order } };
});

route('GET', '/api/health', async () => {
  const { count, error } = await supabase.from('products').select('*', { count: 'exact', head: true });
  if (error) return { status: 500, body: { ok: false, problem: error.message, code: error.code,
    hint: /does not exist|schema cache/i.test(error.message) ? 'Run supabase/schema.sql in the Supabase SQL Editor.'
        : /JWT|api key|Invalid/i.test(error.message) ? 'Check SUPABASE_SERVICE_ROLE_KEY (must be the service_role key).'
        : /fetch failed|ENOTFOUND/i.test(error.message) ? 'Check SUPABASE_URL (https://xxxx.supabase.co).'
        : /permission denied/i.test(error.message) ? 'Run the GRANT lines at the bottom of supabase/schema.sql.' : '' } };
  return { ok: true, products: count, hint: count === 0 ? 'Tables exist but are empty: run npm run seed.' : '' };
});

/* ---------------------------------------------------------- static files */

const MIME = {
  '.html': 'text/html; charset=utf-8', '.css': 'text/css; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8', '.json': 'application/json',
  '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.svg': 'image/svg+xml',
  '.ico': 'image/x-icon', '.webp': 'image/webp', '.woff2': 'font/woff2'
};

function serveStatic(req, res, pathname) {
  let rel = decodeURIComponent(pathname);
  if (rel.endsWith('/')) rel += 'index.html';
  const file = path.normalize(path.join(PUBLIC_DIR, rel));
  if (!file.startsWith(PUBLIC_DIR + path.sep) && file !== PUBLIC_DIR) {
    res.writeHead(403); return res.end('Forbidden');
  }
  fs.stat(file, (err, st) => {
    if (err || !st.isFile()) {
      res.writeHead(404, { 'Content-Type': 'text/plain' });
      return res.end('Not found');
    }
    res.writeHead(200, {
      'Content-Type': MIME[path.extname(file).toLowerCase()] || 'application/octet-stream',
      'Cache-Control': 'no-cache'
    });
    if (req.method === 'HEAD') return res.end();
    fs.createReadStream(file).pipe(res);
  });
}

/* ---------------------------------------------------------- server */

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, 'http://localhost');
  const { pathname } = url;

  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('X-Frame-Options', 'DENY');
  res.setHeader('Referrer-Policy', 'same-origin');

  try {
    if (pathname.startsWith('/api/')) {
      for (const r of routes) {
        if (r.method !== req.method) continue;
        const m = r.re.exec(pathname);
        if (!m) continue;
        const params = {};
        r.keys.forEach((k, i) => { params[k] = decodeURIComponent(m[i + 1]); });
        const body = ['POST', 'PUT', 'PATCH'].includes(req.method) ? await readBody(req) : {};
        const out = await r.handler({ req, res, params, body, url });
        // handlers return either a plain object or { status, headers, body }
        if (out && out.body !== undefined && (out.status || out.headers))
          return send(res, out.status || 200, out.body, out.headers);
        return send(res, 200, out);
      }
      if (routes.some(r => r.re.test(pathname)))
        throw new HttpError(405, 'Method not allowed');
      throw new HttpError(404, 'API route not found');
    }
    if (req.method !== 'GET' && req.method !== 'HEAD') throw new HttpError(405, 'Method not allowed');
    return serveStatic(req, res, pathname);
  } catch (err) {
    if (err instanceof HttpError) return send(res, err.status, { error: err.message });
    console.error('API error on', pathname, '->', err.message);
    if (!res.headersSent) send(res, 500, { error: 'Something went wrong. Please try again.' });
  }
});

// clean up expired sessions hourly
setInterval(() => {
  supabase.from('sessions').delete().lt('expires_at', new Date().toISOString()).then(() => {}, () => {});
}, 60 * 60 * 1000).unref();

if (require.main === module) {
  server.listen(PORT, () => {
    console.log(`\n  Myntra store running →  http://localhost:${PORT}\n`);
  });
}

module.exports = server;
