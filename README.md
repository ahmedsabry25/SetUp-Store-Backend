# Furniture Store Backend

This is a trimmed public version of the backend I built for a real furniture business: an e-commerce API with cash-on-delivery orders and an Arabic PDF invoice. The full production code is private, because it belongs to the client's product. This repository keeps the engineering and drops the parts that are specific to their business.

The public version has no seeded business data, no client configuration and no client domain in the code. Every deployment-specific value (store name, contact details, shipping fee, site URL, uploads folder) is read from the environment.

## What is in here

**Authentication and roles**
Signup and login with JWT, three roles (`customer`, `admin`, `employee`) and route guards that check them, plus the two guards that keep admins and staff out of the customer side. Password change invalidates old tokens. Forgot-password sends a 6-digit code by email: only its hash is stored, it expires in 10 minutes, and a few wrong attempts kill it.

**Products and categories**
Bilingual Arabic/English fields, soft delete, scheduled discount prices with one shared price rule (`getEffectivePrice`) used by the cart and the checkout. Images go straight from the browser to Cloudinary; the API then asks Cloudinary about each file (owner tag, folder, real type, size) before it trusts it. Admin can raise or lower every price in a category with a dry run first.

**Cart**
Works for visitors as well as logged-in customers. A visitor cart is identified by a token the client keeps; only its SHA-256 hash is stored, and MongoDB deletes it 30 days after the last change. Quantities are checked against live stock and a per-product limit on every read, and a visitor cart is merged into the account after login.

**Orders and checkout**
The checkout is one MongoDB transaction: read the cart, read the products again inside the transaction, rebuild the lines from the database prices, take the stock with one conditional update per product (`stock: { $gte: quantity }`), save the order, empty the cart. If any step fails, nothing changes and the stock goes back automatically. Order numbers come from an atomic counter (`ORD-2026-000001`).

After that the order moves through one status at a time (`pending → confirmed → processing → out_for_delivery → delivered`), with a conditional update so two admins cannot skip a step. Cancelling returns the stock in the same transaction and is refused once the cash was collected.

**Invoice**
A PDF invoice in Arabic, generated with PDFKit and the Amiri font (shaping and right-to-left handled by the font features), with Arabic labels and left-to-right values for numbers, phone numbers, dates and emails. It is emailed after the admin records that the cash was collected. The send is claimed atomically, so two requests can never send it twice, a failed email can be retried, and there is an admin resend endpoint.

**Admin**
Order listing and filtering, order status, payment collection, invoice resend, user listing with per-user order statistics, deactivating an account, and an admin password reset.

Also: sitemap generation, a health check, rate limiting on the auth, cart and checkout routes, and Helmet plus MongoDB query sanitising on every request.

## What was left out

The full product has more modules that are not in this public version: coupons, referrals and invitation codes, returns, staff sales and employee management, the facility fit-out request workflow, site settings, banners, a chatbot, reviews, notifications, and the analytics dashboard. The seeded business configuration went with them.

I also removed the client's domain from the code (it is `SITE_URL` only now), the internal change notes, and anything that named their business, their staff or their data.

## Stack

Node.js 20, Express 5, MongoDB with Mongoose, JWT, Cloudinary, Nodemailer, PDFKit, express-validator, Helmet, express-rate-limit.

## Layout

```
api/            serverless entry (Vercel)
config/         database, Cloudinary, store settings from the environment
controllers/    request handling
middlewares/    auth guards, validation runner, upload checks, error handler
models/         Mongoose schemas
routes/         route definitions
services/       checkout, cart view, invoice email, storage
utils/          small shared helpers
validators/     express-validator rule sets
scripts/        create the first admin, build indexes, clean orphan uploads
assets/fonts/   Amiri font for the invoice (SIL OFL, license file included)
```

Money is stored as whole numbers of piasters (15000 = 150.00 EGP) so no floating point rounding can creep into a total. The order model recalculates `subtotal` and `total` from the items before saving, so a wrong total cannot be written.

## Running it

```bash
npm install
cp .env.example .env     # then fill it in
npm run create:admin     # ADMIN_* variables from .env
npm run sync:indexes     # build the MongoDB indexes once
npm run dev
```

The checkout uses MongoDB transactions, so the database has to be a replica set: MongoDB Atlas works, and a local `mongod --replSet rs0` works too.

The invoice email needs SMTP (`EMAIL_HOST`, `EMAIL_PORT`, `EMAIL_USER`, `EMAIL_PASSWORD`). Without it, the email is printed to the console in development and the invoice is marked `failed` so it can be resent later.

## API surface (short version)

```
POST   /api/auth/signup | /api/auth/login | /api/auth/forgot-password
GET    /api/auth/me
PATCH  /api/auth/change-password
GET    /api/products | /api/products/:slug
GET    /api/categories
GET    /api/cart
POST   /api/cart/items
PATCH  /api/cart/items/:productId
DELETE /api/cart/items/:productId | /api/cart
POST   /api/cart/merge
POST   /api/orders
GET    /api/orders | /api/orders/:id
POST   /api/orders/:id/cancel
GET    /api/orders/admin | /api/orders/admin/:id
PATCH  /api/orders/admin/:id/status
POST   /api/orders/admin/:id/collect-payment | /api/orders/admin/:id/invoice/resend
POST   /api/orders/admin/:id/cancel
GET    /api/users | /api/users/:id
PATCH  /api/users/:id/status
POST   /api/users/:id/reset-password
GET    /api/sitemap.xml | /api/health
```

Admin product and category routes (`/api/products/admin`, `/api/categories/admin`, image uploads, stock updates) follow the same pattern and are guarded by `protect` and `allowedTo('admin')`.
