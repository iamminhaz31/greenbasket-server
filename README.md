# GreenBasket - Smart Grocery Marketplace & Delivery System (Server)

REST API of GreenBasket, built with Express and MongoDB. It handles products, stores, orders, payments (SSLCommerz), dashboard statistics (MongoDB aggregation) and the AI grocery assistant (Google Gemini). The website is in the client repository.

## Live links

- Server (API): https://greenbasket-server-seven.vercel.app
- Website: https://greenbasket-client-teal.vercel.app
- Server repository: https://github.com/iamminhaz31/greenbasket-server
- Client repository: https://github.com/iamminhaz31/greenbasket-client

## Key features

- Login tokens from Better Auth are verified with `jose`. The role and the active status always come from the database.
- Role based routes for Admin, Store Manager and Customer
- Public product API with search, category, price, stock, sale and store filters, sorting and pagination
- Prices and stock are always calculated on the server. Stock is reserved when an order is placed and returned when it is cancelled.
- One order per store when a cart has products from several stores. Delivery charge per store order.
- Cash on Delivery and SSLCommerz online payment. Every payment is checked again with the SSLCommerz validation API, orders are created only after a verified payment, and the callbacks are safe to receive many times.
- Manager order flow: pending, confirmed, ready for delivery, out for delivery, delivered, cancelled
- Statistics for the three dashboards with MongoDB aggregation pipelines
- AI assistant that suggests only real products from the catalogue. Every suggestion is checked against the database before it is shown.
- Rate limiting for the assistant, friendly error handling, secrets only in environment variables

## npm packages used

`express`, `cors`, `dotenv`, `mongodb`, `jose`. Exact versions are in `package.json`.

## Environment variables

Copy `.env.example` to `.env` and fill in your own values. Never commit real keys.

| Name | Purpose |
|---|---|
| `PORT` | Port for local development |
| `MONGODB_URI`, `DB_NAME` | MongoDB connection |
| `CLIENT_URL` | Allowed website addresses for CORS (comma separated) |
| `AUTH_URL` | Address of the website (where Better Auth runs) |
| `SERVER_URL` | Public address of this server (payment callbacks) |
| `SSLCOMMERZ_STORE_ID`, `SSLCOMMERZ_STORE_PASSWORD`, `SSLCOMMERZ_IS_LIVE` | SSLCommerz payment gateway (sandbox by default) |
| `GEMINI_API_KEY`, `GEMINI_MODEL` | Google Gemini for the AI assistant |

## Run locally

1. `npm install`
2. Create `.env` from `.env.example`
3. `npm run dev` (the server starts on http://localhost:5000)
4. Check http://localhost:5000/api/health

## Create the admin account

Register a normal account on the website first, then run:

`node scripts/make-admin.js your-email@example.com`

Log out and log in again to see the admin menu. Nobody can become an admin from the register form.

## API overview

| Area | Routes |
|---|---|
| Public | `GET /api/health`, `GET /api/products`, `/api/products/featured`, `/api/products/offers`, `/api/products/:id`, `GET /api/stores` |
| Any logged in user | `GET /api/me`, `PUT /api/me/profile`, `POST /api/assistant/chat` |
| Customer | `POST /api/orders/quote`, `POST /api/orders`, `GET /api/orders/my`, `PATCH /api/orders/:id/cancel`, `POST /api/payments/init`, `GET /api/payments/:tranId`, `GET /api/stats/customer` |
| Payment callbacks | `POST /api/payments/success`, `/api/payments/fail`, `/api/payments/cancel`, `/api/payments/ipn` |
| Store Manager | `/api/manager/products`, `/api/stores/me`, `/api/manager/orders`, `GET /api/stats/manager` |
| Admin | `GET /api/admin/managers`, `PATCH /api/admin/managers/:id/status`, `GET /api/admin/transactions`, `GET /api/stats/admin` |

## Author

Minhajul Islam Tanjil ([@iamminhaz31](https://github.com/iamminhaz31))