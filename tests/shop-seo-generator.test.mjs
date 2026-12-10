import test from "node:test";
import assert from "node:assert/strict";
import { buildSitemap, normalizeProducts, productPagePath, renderProductPage } from "../scripts/generate-shop-seo.mjs";

const sample = {
  id: "82e37725-f32e-4e0f-b9e7-2d931f74d269",
  name: "Timau Union FC Supporter Shirt",
  category: "Fan Merchandise",
  description: "Official supporter shirt for Timau Union FC.",
  image_url: "https://owvvimydkjsjlrmnzvdi.supabase.co/storage/v1/object/public/shop-products/shirt.jpg",
  product_images: [],
  price_kes: 1200,
  stock_quantity: 4,
  active: true
};

test("product paths are stable, clean and UUID-scoped", () => {
  assert.equal(productPagePath(sample.id), "products/" + sample.id + "/");
  assert.throws(() => productPagePath("../shop.html"));
});

test("active products are validated and inactive products are excluded", () => {
  const rows = normalizeProducts([sample, { ...sample, id: "92e37725-f32e-4e0f-b9e7-2d931f74d269", active: false }]);
  assert.equal(rows.length, 1);
  assert.equal(rows[0].name, sample.name);
  assert.throws(() => normalizeProducts([]), /No active products/);
  assert.throws(() => normalizeProducts([{ ...sample, price_kes: -1 }]), /incomplete/);
});

test("static product HTML has a self-canonical, visible content and Product/Offer JSON-LD", () => {
  const html = renderProductPage(sample);
  assert.ok(html.includes('<link rel="canonical" href="https://timauunionfc.co.ke/products/' + sample.id + '/">'));
  assert.ok(html.includes("<h1>Timau Union FC Supporter Shirt</h1>"));
  assert.ok(html.includes("GTM-WF8RKN5Q"));
  assert.ok(html.includes("googletagmanager.com/ns.html?id=GTM-WF8RKN5Q"));
  assert.ok(html.includes("KSh 1200.00"));
  assert.ok(html.includes("Official supporter shirt for Timau Union FC."));
  const openTag = '<script type="application/ld+json">';
  const start = html.indexOf(openTag);
  const end = html.indexOf("</script>", start + openTag.length);
  assert.ok(start >= 0 && end > start, "JSON-LD script block must exist");
  const schema = JSON.parse(html.slice(start + openTag.length, end));
  assert.equal(schema["@type"], "Product");
  assert.equal(schema.url, "https://timauunionfc.co.ke/products/" + sample.id + "/");
  assert.equal(schema.offers["@type"], "Offer");
  assert.equal(schema.offers.priceCurrency, "KES");
  assert.equal(schema.offers.availability, "https://schema.org/InStock");
  assert.equal(schema.image[0], sample.image_url);
});

test("generated page safely escapes untrusted product text", () => {
  const html = renderProductPage({ ...sample, name: "Union <script>alert(1)</script>", description: "A <strong>supporter</strong> shirt" });
  assert.ok(html.includes("Union &lt;script&gt;alert(1)&lt;/script&gt;"));
  assert.ok(!html.includes("<script>alert(1)</script>"));
});

test("sitemap preserves core pages and includes each active product URL", () => {
  const sitemap = buildSitemap([sample]);
  assert.ok(sitemap.includes("https://timauunionfc.co.ke/"));
  assert.ok(sitemap.includes("https://timauunionfc.co.ke/products/" + sample.id + "/"));
  assert.ok(sitemap.includes("https://timauunionfc.co.ke/shop.html"));
});
