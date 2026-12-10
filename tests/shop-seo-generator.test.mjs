import test from "node:test";
import assert from "node:assert/strict";
import { buildSitemap, escapeHtml, normalizeProducts, productPagePath, renderProductPage } from "../scripts/generate-shop-seo.mjs";
import { PRODUCT_SEO_OVERRIDES } from "../scripts/shop-product-seo-overrides.mjs";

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

test("approved SEO overrides survive refreshes while catalogue and Offer data stay dynamic", () => {
  const approved = [
    ["3fdf677f-3f87-4b39-9729-d9f9498615fa", "Timau Union FC Retro Club Tee — Navy | Retro Football T-Shirt", "Wear the Timau Union FC Retro Club Tee in navy. A vintage-inspired football club T-shirt featuring a retro adaptation of the TUFC crest, celebrating the club's roots and identity."],
    ["82e37725-f32e-4e0f-b9e7-2d931f74d269", "Girls Club T-shirt — Pink | Timau Union FC Fan Merchandise", "Show your support with the pink Girls Club T-shirt from Timau Union FC. A comfortable, football-inspired supporter T-shirt for girls and fans who want to represent the club."],
    ["d6775e8a-0a59-40c0-a912-4f455be79d93", "Mountain Heritage Tee (Baige) | Timau & Mount Kenya T-shirt", "Celebrate Timau and Mount Kenya with the Mountain Heritage Tee in Baige. This mountain-inspired T-shirt reflects the highlands, local identity and natural heritage of the Timau area."],
    ["ee6b82e6-2d7c-4981-b62b-ce5519ce3dae", "Girls Club T-shirt — Black | Timau Union FC Fan Merchandise", "Represent unity with the black Girls Club T-shirt from Timau Union FC. A supporter T-shirt celebrating belonging, confidence and togetherness across generations."]
  ];
  assert.deepEqual(Object.keys(PRODUCT_SEO_OVERRIDES).sort(), approved.map(([id]) => id).sort());
  for (const [id, title, description] of approved) {
    assert.deepEqual(PRODUCT_SEO_OVERRIDES[id], { title, description });
    const product = { ...sample, id, name: "Catalogue Product Name", description: "Catalogue description remains visible.", price_kes: 1350, stock_quantity: 0 };
    const html = renderProductPage(product);
    assert.ok(html.includes("<title>" + escapeHtml(title) + "</title>"));
    assert.ok(html.includes('<meta name="description" content="' + escapeHtml(description) + '">'));
    assert.ok(html.includes('<meta property="og:title" content="' + escapeHtml(title) + '">'));
    assert.ok(html.includes('<meta property="og:description" content="' + escapeHtml(description) + '">'));
    assert.ok(html.includes('<meta name="twitter:title" content="' + escapeHtml(title) + '">'));
    assert.ok(html.includes('<meta name="twitter:description" content="' + escapeHtml(description) + '">'));
    assert.ok(html.includes("<h1>Catalogue Product Name</h1>"));
    assert.ok(html.includes('<p class="description">Catalogue description remains visible.</p>'));
    const openTag = '<script type="application/ld+json">';
    const start = html.indexOf(openTag);
    const end = html.indexOf("</script>", start + openTag.length);
    const schema = JSON.parse(html.slice(start + openTag.length, end));
    assert.equal(schema.name, "Catalogue Product Name");
    assert.equal(schema.description, description);
    assert.equal(schema.sku, id);
    assert.equal(schema.offers.price, "1350.00");
    assert.equal(schema.offers.priceCurrency, "KES");
    assert.equal(schema.offers.availability, "https://schema.org/OutOfStock");
    assert.equal(schema.image[0], sample.image_url);
    assert.equal(schema.url, "https://timauunionfc.co.ke/products/" + id + "/");
  }
});
