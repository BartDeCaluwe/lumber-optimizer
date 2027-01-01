import * as cheerio from 'cheerio';
import { writeFile } from 'node:fs/promises';

const site = 'https://www.houtshop.be';
const categories = {
  walnut: `${site}/nl/hout/latten-planken-balken/noten`,
  oak: `${site}/nl/hout/latten-planken-balken/eik`,
};
const num = s => Number(s.replace(/\./g, '').replace(',', '.'));
const clean = s => s.replace(/\s+/g, ' ');

async function load(url) {
  await new Promise(r => setTimeout(r, 500)); // go easy on the shop
  const res = await fetch(url);
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  return cheerio.load(await res.text());
}

async function productLinks(url) {
  const $ = await load(url);
  if ($('a[rel="next"], a[href*="?page="]').length) throw new Error('has more than one page, which is not supported');
  const links = new Set();
  $('a[href]').each((_, a) => {
    const u = new URL($(a).attr('href'), url);
    if (/^\/nl\/hout\/[^/]*\d+x\d+mm[^/]*$/.test(u.pathname)) links.add(site + u.pathname);
  });
  if (!links.size) throw new Error('no product links found');
  return [...links];
}

async function product(species, url) {
  const [, thickness, width, rest] = url.match(/(\d+)x(\d+)mm([^/]*)$/);
  const $ = await load(url);
  const price = Number($('meta[property="product:price:amount"], meta[name="product:price:amount"]').attr('content'));
  if (!price) throw new Error('no price');
  const base = { species, thickness: +thickness, width: +width, url };

  // Fixed length in the address, such as -3000mm or -240cm: priced per piece
  const fixed = rest.match(/^-(\d+)(mm|cm)/);
  if (fixed) return { ...base, lengths: [{ length: +fixed[1] * (fixed[2] === 'cm' ? 10 : 1), price }] };

  // Otherwise read the variants, stopping before related products
  $('script, style').remove();
  const text = clean($('body').text()).split('Artikelbeschrijving')[0];
  const lengths = new Map();
  for (const m of text.matchAll(/(\d+)\.(\d{3}) ?LM\D{0,20}?€ ?([\d.]+,\d{2}) ?\/ ?STUK/g)) {
    const length = +(m[1] + m[2]), piece = num(m[3]);
    if (Math.abs(piece - price * length / 1000) > 0.02 * piece) throw new Error(`price of ${length} mm does not match the price per metre`);
    lengths.set(length, piece);
  }
  if (!lengths.size) throw new Error('no lengths found');
  return { ...base, lengths: [...lengths].map(([length, price]) => ({ length, price })) };
}

// Shopify shop: every product has a JSON version with its variants (prices in cents)
const shopify = { walnut: ['https://blackwalnut.shop/products/amerikaans-noten-prime-90-40-ruw'] };

async function variants(species, url) {
  const res = await fetch(`${url}.js`);
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  const sizes = new Map();
  for (const v of (await res.json()).variants) {
    const m = v.title.match(/(\d+)\s*cm \/ (\d+)\s*cm \/ (\d+)\s*mm/);
    if (!m) throw new Error(`unexpected variant "${v.title}"`);
    if (!v.available) { console.log('sold out', v.title); continue; }
    const [length, width, thickness] = [m[1] * 10, m[2] * 10, +m[3]];
    const key = `${thickness}x${width}`;
    if (!sizes.has(key)) sizes.set(key, { species, supplier: 'blackwalnut.shop', rough: true, thickness, width, url, lengths: [] });
    sizes.get(key).lengths.push({ length, price: v.price / 100 });
  }
  return [...sizes.values()];
}

const products = [], errors = [];
for (const [species, urls] of Object.entries(shopify)) {
  for (const url of urls) {
    try { products.push(...await variants(species, url)); console.log('ok', url); }
    catch (e) { errors.push(`${url}: ${e.message}`); }
  }
}
for (const [species, url] of Object.entries(categories)) {
  try {
    for (const link of await productLinks(url)) {
      try { products.push(await product(species, link)); console.log('ok', link); }
      catch (e) { errors.push(`${link}: ${e.message}`); }
    }
  } catch (e) { errors.push(`${url}: ${e.message}`); }
}
if (errors.length) {
  console.error(`\nCatalogue NOT updated:\n${errors.join('\n')}`);
  process.exit(1);
}
await writeFile(new URL('../src/catalogue.json', import.meta.url), JSON.stringify(products, null, 2));
console.log(`Wrote ${products.length} products`);
