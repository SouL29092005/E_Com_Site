import { expect, test } from "@playwright/test";

const product = {
  id: "prod_01",
  title: "Torus Hollow Vessel",
  category: "Ceramics & Vessels",
  price: 20,
  rating: 4.9,
  reviews_count: 28,
  edition: "Batch 04",
  stock: 5,
  image: "/favicon.svg",
  materials: "Stoneware",
  dimensions: "28cm",
  description: "A handmade vessel.",
  featured: true,
  seller_id: "atelier-kin",
  seller_name: "Atelier Kin",
  active: true,
};

test("shopper can complete a server-priced hosted checkout", async ({ page }) => {
  await page.route("**/api/auth/me", (route) =>
    route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify({
        id: "buyer-test",
        display_name: "Mina Ito",
        email: "mina@example.com",
        role: "buyer",
        store_name: null,
        created_at: new Date().toISOString(),
      }),
    }),
  );
  await page.route("**/api/products**", (route) =>
    route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify([product]),
    }),
  );

  let orderPayload: Record<string, unknown> | undefined;
  await page.route("**/api/orders", async (route) => {
    orderPayload = route.request().postDataJSON() as Record<string, unknown>;
    await route.fulfill({
      status: 201,
      contentType: "application/json",
      body: JSON.stringify({
        order_id: "ATK-TEST",
        status: "pending_payment",
        checkout_url: "/?session_id=cs_test_fake",
      }),
    });
  });
  await page.route("**/api/orders/checkout/cs_test_fake", (route) =>
    route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify({
        order_id: "ATK-TEST",
        status: "paid",
        estimated_delivery: "Dec 07, 2026",
        total_amount: 39.65,
        created_at: new Date().toISOString(),
      }),
    }),
  );

  await page.goto("/");
  await expect(page.getByTestId("product-card-prod_01")).toBeVisible();
  await page.getByTestId("product-quick-add-prod_01").click();
  await page.getByTestId("cart-drawer-trigger-button").click();
  await page.getByTestId("cart-checkout-button").click();
  await page.getByTestId("checkout-input-name").fill("Mina Ito");
  await page.getByTestId("checkout-input-address").fill("14 Cedar Lane");
  await page.getByTestId("checkout-input-city").fill("Brooklyn, NY");
  await page.getByTestId("checkout-submit-order-button").click();

  await expect(page.getByTestId("order-confirmation-id")).toHaveText("ATK-TEST");
  expect(orderPayload).toMatchObject({
    items: [{ product_id: "prod_01", quantity: 1 }],
    shipping_details: {
      name: "Mina Ito",
      email: "mina@example.com",
      address: "14 Cedar Lane",
      city: "Brooklyn, NY",
      shipping_method: "standard",
    },
  });
  expect(orderPayload).not.toHaveProperty("total_amount");
});

test("catalog API failures are shown with a retry option", async ({ page }) => {
  await page.route("**/api/auth/me", (route) =>
    route.fulfill({ status: 401, contentType: "application/json", body: JSON.stringify({ detail: "Sign in to continue" }) }),
  );
  await page.route("**/api/products**", (route) =>
    route.fulfill({ status: 503, body: "Service unavailable" }),
  );

  await page.goto("/");

  await expect(page.getByTestId("product-load-error")).toBeVisible();
  await expect(page.getByRole("button", { name: "Retry" })).toBeVisible();
});

test("buyer signup opens an account with an empty order history", async ({ page }) => {
  await page.route("**/api/auth/me", (route) =>
    route.fulfill({ status: 401, contentType: "application/json", body: JSON.stringify({ detail: "Sign in to continue" }) }),
  );
  await page.route("**/api/auth/signup", (route) =>
    route.fulfill({
      status: 201,
      contentType: "application/json",
      body: JSON.stringify({
        id: "buyer-test",
        display_name: "Mina Ito",
        email: "mina@example.com",
        role: "buyer",
        store_name: null,
        created_at: new Date().toISOString(),
      }),
    }),
  );
  await page.route("**/api/orders/mine", (route) =>
    route.fulfill({ status: 200, contentType: "application/json", body: "[]" }),
  );

  await page.goto("/signup?role=buyer");
  await page.getByTestId("account-name-input").fill("Mina Ito");
  await page.getByTestId("account-email-input").fill("mina@example.com");
  await page.getByTestId("account-password-input").fill("good-password-123");
  await page.getByTestId("account-submit-button").click();

  await expect(page.getByTestId("buyer-account-page")).toBeVisible();
  await expect(page.getByTestId("buyer-orders-empty")).toBeVisible();
});

test("guest cart survives buyer signup and continues to secure checkout", async ({ page }) => {
  let signedIn = false;
  const buyer = {
    id: "buyer-test",
    display_name: "Mina Ito",
    email: "mina@example.com",
    role: "buyer",
    store_name: null,
    created_at: new Date().toISOString(),
  };
  await page.route("**/api/auth/me", (route) =>
    signedIn
      ? route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify(buyer) })
      : route.fulfill({ status: 401, contentType: "application/json", body: JSON.stringify({ detail: "Sign in to continue" }) }),
  );
  await page.route("**/api/auth/signup", (route) => {
    signedIn = true;
    return route.fulfill({ status: 201, contentType: "application/json", body: JSON.stringify(buyer) });
  });
  await page.route("**/api/products**", (route) =>
    route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify([product]) }),
  );

  await page.goto("/");
  await expect(page.getByTestId("product-card-prod_01")).toBeVisible();
  await page.getByTestId("product-quick-add-prod_01").click();
  await page.getByTestId("cart-drawer-trigger-button").click();
  await page.getByTestId("cart-checkout-button").click();
  await expect(page).toHaveURL(/\/login\?role=buyer/);
  await page.getByTestId("account-mode-toggle").click();
  await page.getByTestId("account-name-input").fill("Mina Ito");
  await page.getByTestId("account-email-input").fill("mina@example.com");
  await page.getByTestId("account-password-input").fill("good-password-123");
  await page.getByTestId("account-submit-button").click();

  await expect(page.getByTestId("checkout-dialog")).toBeVisible();
  await expect(page.getByTestId("checkout-input-email")).toHaveValue("mina@example.com");
  await expect(page.getByTestId("cart-item-count-badge")).toHaveText("1");
});

test("seller can publish and pause a studio listing", async ({ page }) => {
  const seller = {
    id: "seller-test",
    display_name: "Mina Ito",
    email: "mina@example.com",
    role: "seller",
    store_name: "Quiet Form Studio",
    created_at: new Date().toISOString(),
  };
  const listing = {
    ...product,
    id: "seller_item",
    title: "Quiet Bowl",
    seller_id: seller.id,
    seller_name: seller.store_name,
    active: true,
  };
  let publishedPayload: Record<string, unknown> | undefined;
  let savedListing = false;
  let currentListing = listing;
  await page.route("**/api/auth/me", (route) =>
    route.fulfill({ status: 401, contentType: "application/json", body: JSON.stringify({ detail: "Sign in to continue" }) }),
  );
  await page.route("**/api/auth/signup", (route) =>
    route.fulfill({ status: 201, contentType: "application/json", body: JSON.stringify(seller) }),
  );
  await page.route("**/api/products**", async (route) => {
    const url = new URL(route.request().url());
    if (url.pathname.endsWith("/mine")) {
      await route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify(savedListing ? [currentListing] : []),
      });
    } else if (route.request().method() === "POST") {
      publishedPayload = route.request().postDataJSON() as Record<string, unknown>;
      savedListing = true;
      currentListing = { ...listing, ...publishedPayload };
      await route.fulfill({ status: 201, contentType: "application/json", body: JSON.stringify(currentListing) });
    } else if (route.request().method() === "PATCH") {
      currentListing = { ...currentListing, ...(route.request().postDataJSON() as Record<string, unknown>) };
      await route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify(currentListing) });
    } else {
      await route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify([]) });
    }
  });
  await page.route("**/api/seller/orders", (route) =>
    route.fulfill({ status: 200, contentType: "application/json", body: "[]" }),
  );

  await page.goto("/signup?role=seller");
  await page.getByTestId("account-name-input").fill("Mina Ito");
  await page.getByTestId("account-store-input").fill("Quiet Form Studio");
  await page.getByTestId("account-email-input").fill("mina@example.com");
  await page.getByTestId("account-password-input").fill("good-password-123");
  await page.getByTestId("account-submit-button").click();
  await expect(page.getByTestId("seller-dashboard")).toBeVisible();
  await page.getByTestId("seller-add-listing-button").click();
  await page.getByLabel("Object name").fill("Quiet Bowl");
  await page.getByLabel("Category").fill("Tableware");
  await page.getByLabel("Price (USD)").fill("42");
  await page.getByLabel("Available stock").fill("6");
  await page.getByLabel("Image URL").fill("https://example.test/quiet-bowl.jpg");
  await page.getByLabel("Materials").fill("Stoneware");
  await page.getByLabel("Dimensions").fill("14cm diameter");
  await page.getByLabel("Edition").fill("Studio original");
  await page.getByLabel("Description").fill("A hand-thrown bowl for everyday rituals.");
  await page.getByRole("button", { name: "Publish listing" }).click();

  await expect(page.getByTestId("seller-product-seller_item")).toBeVisible();
  expect(publishedPayload).toMatchObject({ title: "Quiet Bowl", price: 42, stock: 6 });
  await page.getByTestId("seller-toggle-seller_item").click();
  await expect(page.getByTestId("seller-product-seller_item").getByText("Paused")).toBeVisible();
});
