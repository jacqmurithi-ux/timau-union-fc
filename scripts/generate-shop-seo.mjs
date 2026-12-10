import { readFile, mkdir, writeFile, readdir, rm } from "node:fs/promises";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { PRODUCT_SEO_OVERRIDES } from "./shop-product-seo-overrides.mjs";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const SITE = "https://timauunionfc.co.ke";
const PRODUCT_ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const STATIC_URLS = [
  SITE + "/",
  SITE + "/players/",
  SITE + "/season/",
  SITE + "/shop.html",
  SITE + "/partnership.html",
  SITE + "/register-interest.html"
];

export function escapeHtml(value) {
  return String(value ?? "").replace(/[&<>"']/g, char => ({
    "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;"
  })[char]);
}

function safeImageUrls(product) {
  const candidates = Array.isArray(product.product_images) && product.product_images.length
    ? product.product_images
    : [product.image_url];
  return [...new Set(candidates.filter(Boolean).map(value => String(value).trim()).filter(value => {
    try { return ["http:", "https:"].includes(new URL(value).protocol); }
    catch { return false; }
  }))];
}

export function productPagePath(id) {
  if (!PRODUCT_ID.test(String(id))) throw new Error("Invalid product UUID: " + id);
  return "products/" + encodeURIComponent(String(id)) + "/";
}

export function normalizeProducts(rows) {
  if (!Array.isArray(rows)) throw new Error("Supabase returned an unexpected product response.");
  const active = rows.filter(product => product && product.active === true);
  if (!active.length) throw new Error("No active products were returned; refusing to replace the sitemap or remove existing product pages.");
  const seen = new Set();
  return active.map(product => {
    if (!PRODUCT_ID.test(String(product.id || ""))) throw new Error("An active product has an invalid UUID.");
    if (seen.has(product.id)) throw new Error("Duplicate product ID returned: " + product.id);
    seen.add(product.id);
    const name = String(product.name || "").trim();
    const price = Number(product.price_kes);
    const stock = Number(product.stock_quantity);
    if (!name || !Number.isFinite(price) || price < 0 || !Number.isFinite(stock) || stock < 0) {
      throw new Error("Product " + product.id + " has incomplete name, price or stock data.");
    }
    return { ...product, name, price_kes: price, stock_quantity: stock };
  });
}

export function renderProductPage(product) {
  const id = String(product.id);
  const canonical = SITE + "/" + productPagePath(id);
  const name = String(product.name).trim();
  const catalogDescription = String(product.description || ("Official " + name + " merchandise from Timau Union FC."))
    .replace(/\s+/g, " ").trim().slice(0, 300);
  const seoOverride = PRODUCT_SEO_OVERRIDES[id];
  const seoDescription = seoOverride?.description || catalogDescription;
  const images = safeImageUrls(product);
  const price = Number(product.price_kes).toFixed(2);
  const inStock = Number(product.stock_quantity) > 0;
  const availability = inStock ? "https://schema.org/InStock" : "https://schema.org/OutOfStock";
  const category = String(product.category || "Club merchandise");
  const productSchema = {
    "@context": "https://schema.org",
    "@type": "Product",
    name,
    description: seoDescription,
    sku: id,
    brand: { "@type": "Brand", name: "Timau Union FC" },
    category,
    ...(images.length ? { image: images } : {}),
    url: canonical,
    offers: {
      "@type": "Offer",
      url: canonical,
      priceCurrency: "KES",
      price,
      availability,
      itemCondition: "https://schema.org/NewCondition",
      seller: { "@type": "Organization", name: "Timau Union FC", url: SITE + "/" }
    }
  };
  const jsonLd = JSON.stringify(productSchema)
    .replace(/</g, "\\u003c").replace(/>/g, "\\u003e").replace(/&/g, "\\u0026")
    .replace(/\u2028/g, "\\u2028").replace(/\u2029/g, "\\u2029");
  const imageMarkup = images.length
    ? '<div class="gallery">' + images.map((image, index) =>
        '<img src="' + escapeHtml(image) + '" alt="' + escapeHtml(name + " product photo " + (index + 1)) + '"' + (index ? ' loading="lazy"' : ' fetchpriority="high"') + '>'
      ).join("") + "</div>"
    : '<div class="no-image" role="img" aria-label="Timau Union FC merchandise image unavailable">TUFC</div>';
  const stockText = inStock ? "Available to order" : "Currently out of stock";
  const buyUrl = "/shop.html?product=" + encodeURIComponent(id);
  const title = seoOverride?.title || (name + " | Official Timau Union FC Shop");
  return [
    "<!doctype html>",
    '<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">',
    '<meta name="theme-color" content="#c8102e">',
    "<title>" + escapeHtml(title) + "</title>",
    '<meta name="description" content="' + escapeHtml(seoDescription) + '">',
    '<meta name="robots" content="index,follow">',
    '<link rel="canonical" href="' + canonical + '">',
    '<meta property="og:type" content="product"><meta property="og:site_name" content="Timau Union FC">',
    '<meta property="og:title" content="' + escapeHtml(title) + '">',
    '<meta property="og:description" content="' + escapeHtml(seoDescription) + '">',
    '<meta property="og:url" content="' + canonical + '">',
    (images.length ? '<meta property="og:image" content="' + escapeHtml(images[0]) + '">' : ""),
    '<meta name="twitter:card" content="summary_large_image">',
    '<meta name="twitter:title" content="' + escapeHtml(title) + '">',
    '<meta name="twitter:description" content="' + escapeHtml(seoDescription) + '">',
    (images.length ? '<meta name="twitter:image" content="' + escapeHtml(images[0]) + '">' : ""),
    '<link rel="icon" href="/assets/club-crest.jpg?v=20261205-crest">',
    "<!-- Google Tag Manager --><script>(function(w,d,s,l,i){w[l]=w[l]||[];w[l].push({'gtm.start':new Date().getTime(),event:'gtm.js'});var f=d.getElementsByTagName(s)[0],j=d.createElement(s),dl=l!=='dataLayer'?'&l='+l:'';j.async=true;j.src='https://www.googletagmanager.com/gtm.js?id='+i+dl;f.parentNode.insertBefore(j,f);})(window,document,'script','dataLayer','GTM-WF8RKN5Q');</script><!-- End Google Tag Manager -->",
    '<style>',
    ':root{color-scheme:light;font-family:Arial,Helvetica,sans-serif;color:#171717;background:#f7f7f7}*{box-sizing:border-box}body{margin:0}.top{background:#111;color:#fff;padding:1rem max(1rem,calc((100% - 1100px)/2));display:flex;align-items:center;gap:.8rem}.top img{width:48px;height:48px;object-fit:contain}.top strong{font-size:1rem}.wrap{max-width:1100px;margin:2rem auto;padding:0 1rem}.crumb{color:#666;font-size:.9rem;margin-bottom:1rem}.product{display:grid;grid-template-columns:minmax(0,1.1fr) minmax(280px,.9fr);gap:2rem;align-items:start;background:#fff;padding:clamp(1rem,4vw,2.5rem);border-radius:18px;box-shadow:0 8px 30px #0000000d}.gallery{display:grid;gap:.75rem}.gallery img{display:block;width:100%;max-height:620px;object-fit:contain;background:#f3f3f3;border-radius:12px}.gallery img:not(:first-child){max-height:220px}.no-image{min-height:320px;display:grid;place-items:center;background:#f1f1f1;border-radius:12px;color:#c8102e;font-size:4rem;font-weight:900}.category{color:#c8102e;font-size:.8rem;font-weight:800;letter-spacing:.08em;text-transform:uppercase}.details h1{font-size:clamp(1.8rem,5vw,3rem);line-height:1.08;margin:.5rem 0 1rem}.price{font-size:1.65rem;font-weight:900;color:#c8102e}.description{line-height:1.75;white-space:pre-line}.stock{font-weight:800;color:' + (inStock ? "#287448" : "#8a4b00") + '}.actions{display:flex;flex-wrap:wrap;gap:.75rem;margin:1.5rem 0}.button{display:inline-flex;align-items:center;justify-content:center;min-height:48px;padding:.8rem 1.2rem;border-radius:9px;background:#c8102e;color:#fff;text-decoration:none;font-weight:800}.button.secondary{background:#eee;color:#171717}.note{color:#666;font-size:.88rem;line-height:1.6}.footer{text-align:center;padding:2rem 1rem;color:#666;font-size:.85rem}@media(max-width:760px){.wrap{margin:1rem auto}.product{grid-template-columns:1fr;gap:1.25rem}.gallery img{max-height:55vh}.no-image{min-height:220px}}',
    "</style>",
    '<script type="application/ld+json">' + jsonLd + "</script>",
    "</head><body>",
    "<!-- Google Tag Manager (noscript) --><noscript><iframe src=\"https://www.googletagmanager.com/ns.html?id=GTM-WF8RKN5Q\" height=\"0\" width=\"0\" style=\"display:none;visibility:hidden\"></iframe></noscript><!-- End Google Tag Manager (noscript) -->",
    "<!-- generated: shop-product-seo -->",
    '<header class="top"><img src="/assets/club-crest.jpg?v=20261205-crest" alt="Timau Union FC crest"><strong>Timau Union FC · Official Club Shop</strong></header>',
    '<main class="wrap"><nav class="crumb"><a href="/">Home</a> / <a href="/shop.html">Club shop</a> / ' + escapeHtml(name) + "</nav>",
    '<article class="product">' + imageMarkup + '<section class="details"><p class="category">' + escapeHtml(category) + "</p>",
    "<h1>" + escapeHtml(name) + "</h1>",
    '<p class="price">KSh ' + price + "</p>",
    '<p class="stock">' + stockText + "</p>",
    '<p class="description">' + escapeHtml(catalogDescription) + "</p>",
    '<div class="actions"><a class="button" href="' + buyUrl + '">' + (inStock ? "View in shop & add to basket" : "View product in shop") + '</a><a class="button secondary" href="/shop.html">Browse all merchandise</a></div>',
    '<p class="note">Official merchandise from Timau Union FC. Every purchase helps support community football in Timau, Meru County. Availability and final order details are confirmed in the club shop.</p>',
    "</section></article></main>",
    '<footer class="footer">Timau Union FC · Back the badge. Build the future.</footer>',
    "</body></html>"
  ].join("\n");
}

export function buildSitemap(products) {
  const urls = [...STATIC_URLS, ...products.map(product => SITE + "/" + productPagePath(product.id))];
  const unique = [...new Set(urls)].sort();
  return '<?xml version="1.0" encoding="UTF-8"?>\n' +
    '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n' +
    unique.map(url => "  <url><loc>" + escapeHtml(url) + "</loc></url>").join("\n") +
    "\n</urlset>\n";
}

async function getSupabaseConfig() {
  const source = await readFile(join(ROOT, "js/shop.js"), "utf8");
  const url = source.match(/const SUPABASE_URL=CONFIG\.url\|\|"([^"]+)"/)?.[1];
  const key = source.match(/const KEY=CONFIG\.anonKey\|\|"([^"]+)"/)?.[1];
  if (!url || !key) throw new Error("Could not read the public Supabase URL and publishable key from js/shop.js.");
  return { url: process.env.SUPABASE_URL || url, key: process.env.SUPABASE_PUBLIC_KEY || key };
}

async function fetchActiveProducts() {
  const { url, key } = await getSupabaseConfig();
  const endpoint = new URL(url.replace(/\/+$/, "") + "/rest/v1/shop_products");
  endpoint.search = new URLSearchParams({
    select: "id,name,category,description,image_url,product_images,price_kes,stock_quantity,active",
    active: "eq.true",
    order: "created_at.desc"
  }).toString();
  const response = await fetch(endpoint, { headers: { apikey: key, Authorization: "Bearer " + key } });
  if (!response.ok) throw new Error("Supabase product read failed (" + response.status + "): " + (await response.text()).slice(0, 500));
  return normalizeProducts(await response.json());
}

export async function writeGeneratedPages(products, root = ROOT) {
  const normalized = normalizeProducts(products);
  const productRoot = join(root, "products");
  await mkdir(productRoot, { recursive: true });
  const expected = new Set();
  for (const product of normalized) {
    const relative = productPagePath(product.id);
    expected.add(product.id);
    const folder = join(root, relative);
    await mkdir(folder, { recursive: true });
    await writeFile(join(folder, "index.html"), renderProductPage(product), "utf8");
  }
  for (const entry of await readdir(productRoot, { withFileTypes: true })) {
    if (!entry.isDirectory() || !PRODUCT_ID.test(entry.name) || expected.has(entry.name)) continue;
    const file = join(productRoot, entry.name, "index.html");
    try {
      const current = await readFile(file, "utf8");
      if (current.includes("<!-- generated: shop-product-seo -->")) await rm(join(productRoot, entry.name), { recursive: true, force: true });
    } catch { /* Never remove a directory unless its generated marker is verified. */ }
  }
  await writeFile(join(root, "sitemap.xml"), buildSitemap(normalized), "utf8");
  return normalized.length;
}

async function main() {
  const products = await fetchActiveProducts();
  const count = await writeGeneratedPages(products);
  console.log("Generated " + count + " static product pages and refreshed sitemap.xml.");
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  main().catch(error => { console.error(error); process.exitCode = 1; });
}
