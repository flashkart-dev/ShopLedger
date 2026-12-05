const assert = require('node:assert/strict');
const { once } = require('node:events');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { before, after, test } = require('node:test');

const root = path.join(__dirname, '..');
const seed = fs.readFileSync(path.join(root, 'data', 'db.json'), 'utf8');
let sandbox;
let dbPath;
let server;
let baseUrl;

before(async () => {
  sandbox = fs.mkdtempSync(path.join(os.tmpdir(), 'shopledger-gst-'));
  for (const entry of ['config.js', 'server.js', 'lib', 'routes']) {
    fs.cpSync(path.join(root, entry), path.join(sandbox, entry), { recursive: true });
  }
  fs.symlinkSync(path.join(root, 'node_modules'), path.join(sandbox, 'node_modules'), 'junction');
  dbPath = path.join(sandbox, 'data', 'db.json');
  fs.mkdirSync(path.dirname(dbPath));
  fs.writeFileSync(dbPath, seed);
  const app = require(path.join(sandbox, 'server'));
  server = app.listen(0, '127.0.0.1');
  await once(server, 'listening');
  baseUrl = 'http://127.0.0.1:' + server.address().port;
});

after(async () => {
  if (server) await new Promise(resolve => server.close(resolve));
  if (sandbox) fs.rmSync(sandbox, { recursive: true, force: true });
});

async function request(route, options, expectedStatus = 200) {
  const response = await fetch(baseUrl + route, options);
  assert.equal(response.status, expectedStatus, route);
  return response;
}

test('seeded invoices show the recorded totals, coupon discounts and GST by line', async () => {
  const cases = [
    { id: 1001, total: 676.90, tax: 66.90, discount: 0, rates: [18, 5], lineTax: [50.40, 16.50] },
    { id: 1002, total: 963.90, tax: 45.90, discount: 102, rates: [5, 5], lineTax: [28.80, 17.10] },
    { id: 1003, total: 399.35, tax: 49.35, discount: 50, rates: [12, 18], lineTax: [27.30, 22.05] },
    { id: 1004, total: 2194.50, tax: 104.50, discount: 150, rates: [5], lineTax: [104.50] },
    { id: 1005, total: 1041.96, tax: 91.96, discount: 50, rates: [5, 18], lineTax: [30.40, 61.56] },
    { id: 1006, total: 1305.11, tax: 155.61, discount: 60.50, rates: [12, 18], lineTax: [102.60, 53.01] },
    { id: 1007, total: 1407, tax: 127, discount: 0, rates: [12, 5], lineTax: [108, 19] },
    { id: 1008, total: 590, tax: 90, discount: 0, rates: [18, 18], lineTax: [25.20, 64.80] }
  ];
  const audit = await (await request('/api/reports/gst-reconciliation')).json();
  assert.equal(audit.totalChecked, cases.length);
  assert.equal(audit.mismatchCount, 0);
  assert.equal(audit.totalDelta, 0);

  for (const { id, total, tax, discount, rates, lineTax } of cases) {
    const row = audit.rows.find(row => row.orderId === id);
    assert.equal(row.invoiceTotal, total, '#' + id);
    assert.equal(row.invoiceTax, tax, '#' + id);
    assert.equal(row.invoiceDiscount, discount, '#' + id);
    assert.equal(row.matched, true, '#' + id);

    const html = await (await request('/orders/' + id + '/invoice')).text();
    assert.ok(html.includes('Invoice Total</td><td class="r">₹' + total.toFixed(2)), '#' + id);
    assert.ok(html.includes('CGST + SGST (Total GST)</td><td class="r">₹' + tax.toFixed(2)), '#' + id);
    assert.equal(html.includes('Coupon Discount ('), discount > 0, '#' + id);
    if (discount > 0) assert.ok(html.includes('-₹' + discount.toFixed(2)), '#' + id);
    assert.doesNotMatch(html, /Accountant Reconciliation Notice/);
    const lines = Array.from(html.matchAll(/>(\d+)%<\/td><td class="r">₹([\d.]+)<\/td>/g));
    assert.deepEqual(lines.map(line => Number(line[1])), rates, '#' + id);
    assert.deepEqual(lines.map(line => Number(line[2])), lineTax, '#' + id);
  }

  assert.equal(fs.readFileSync(dbPath, 'utf8'), seed);
});

test('checkout and invoice agree while a different recorded total still triggers reconciliation', async () => {
  const order = await (await request('/api/orders', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ items: [{ id: 5, qty: 2 }, { id: 8, qty: 1 }], coupon: 'SAVE10' })
  }, 201)).json();
  assert.equal(order.discount, 150);
  assert.equal(order.tax, 128.55);
  assert.equal(order.total, 2358.55);

  const route = '/orders/' + order.id + '/invoice';
  let html = await (await request(route)).text();
  assert.ok(html.includes('Invoice Total</td><td class="r">₹2358.55'));
  assert.doesNotMatch(html, /Accountant Reconciliation Notice/);

  const db = JSON.parse(fs.readFileSync(dbPath, 'utf8'));
  db.orders.find(record => record.id === order.id).total = 2357.55;
  fs.writeFileSync(dbPath, JSON.stringify(db));

  html = await (await request(route)).text();
  assert.match(html, /Accountant Reconciliation Notice/);
  assert.ok(html.includes('by +₹1.00'));
  const audit = await (await request('/api/reports/gst-reconciliation')).json();
  const row = audit.rows.find(row => row.orderId === order.id);
  assert.equal(row.ledgerTotal, 2357.55);
  assert.equal(row.invoiceTotal, 2358.55);
  assert.equal(row.delta, 1);
  assert.equal(row.matched, false);
  assert.equal(audit.mismatchCount, 1);
});
