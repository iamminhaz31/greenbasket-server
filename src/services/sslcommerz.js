const SANDBOX_URL = "https://sandbox.sslcommerz.com";
const LIVE_URL = "https://securepay.sslcommerz.com";

function gatewayBase() {
  return process.env.SSLCOMMERZ_IS_LIVE === "true" ? LIVE_URL : SANDBOX_URL;
}

function keys() {
  const storeId = process.env.SSLCOMMERZ_STORE_ID;
  const storePassword = process.env.SSLCOMMERZ_STORE_PASSWORD;
  if (!storeId || !storePassword) {
    throw new Error(
      "SSLCOMMERZ_STORE_ID or SSLCOMMERZ_STORE_PASSWORD is not set in the environment variables"
    );
  }
  return { storeId, storePassword };
}

// Public address of this server (SSLCommerz sends the customer back to it)
export function serverBaseUrl() {
  const value = process.env.SERVER_URL;
  if (!value) throw new Error("SERVER_URL is not set in the environment variables");
  return value.replace(/\/+$/, "");
}

// Address of the website (the customer is sent here after the payment)
export function clientBaseUrl() {
  return (process.env.AUTH_URL || "http://localhost:3000").replace(/\/+$/, "");
}

const clip = (value, max) => String(value ?? "").trim().slice(0, max);

// Opens a payment session and returns the page address where the customer pays
export async function createGatewaySession({ tranId, amount, customer, delivery }) {
  const { storeId, storePassword } = keys();
  const serverUrl = serverBaseUrl();

  const body = new URLSearchParams({
    store_id: storeId,
    store_passwd: storePassword,
    total_amount: amount.toFixed(2),
    currency: "BDT",
    tran_id: tranId,
    success_url: `${serverUrl}/api/payments/success`,
    fail_url: `${serverUrl}/api/payments/fail`,
    cancel_url: `${serverUrl}/api/payments/cancel`,
    ipn_url: `${serverUrl}/api/payments/ipn`,
    shipping_method: "NO",
    product_name: "GreenBasket grocery order",
    product_category: "Grocery",
    product_profile: "general",
    cus_name: clip(customer.name, 50) || "Customer",
    cus_email: clip(customer.email, 50),
    cus_add1: clip(delivery.address, 50),
    cus_city: "Dhaka",
    cus_postcode: "1000",
    cus_country: "Bangladesh",
    cus_phone: clip(delivery.phone, 20),
  });

  let data;
  try {
    const response = await fetch(`${gatewayBase()}/gwprocess/v4/api.php`, {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body,
      signal: AbortSignal.timeout(15000),
    });
    data = await response.json();
  } catch {
    throw new Error("Could not reach SSLCommerz");
  }

  if (data?.status !== "SUCCESS" || !data?.GatewayPageURL) {
    throw new Error(`SSLCommerz refused the payment session: ${data?.failedreason ?? "unknown reason"}`);
  }

  return { gatewayUrl: data.GatewayPageURL, sessionKey: data.sessionkey ?? null };
}

// Asks SSLCommerz if a payment is real (never trust the data the browser sends)
export async function validateGatewayPayment(valId) {
  const { storeId, storePassword } = keys();

  const url = new URL(`${gatewayBase()}/validator/api/validationserverAPI.php`);
  url.searchParams.set("val_id", valId);
  url.searchParams.set("store_id", storeId);
  url.searchParams.set("store_passwd", storePassword);
  url.searchParams.set("format", "json");

  const response = await fetch(url, { signal: AbortSignal.timeout(15000) });
  return response.json();
}