var assert = require('node:assert/strict');
var events = require('node:events');
var fs = require('node:fs');
var os = require('node:os');
var path = require('node:path');
var test = require('node:test');

async function startShop(t) {
  var root = path.join(__dirname, '..');
  var shop = fs.mkdtempSync(path.join(os.tmpdir(), 'shopledger-test-'));
  t.after(function () {
    fs.rmSync(shop, { recursive: true, force: true });
  });

  for (var entry of ['config.js', 'server.js', 'lib', 'routes']) {
    fs.cpSync(path.join(root, entry), path.join(shop, entry), { recursive: true });
  }
  if (fs.existsSync(path.join(root, 'node_modules'))) {
    fs.symlinkSync(path.join(root, 'node_modules'), path.join(shop, 'node_modules'), 'junction');
  }

  fs.mkdirSync(path.join(shop, 'data'));
  fs.writeFileSync(path.join(shop, 'data', 'db.json'), JSON.stringify({
    products: [
      { id: 4, sku: 'OIL-001', name: 'Sunflower Oil', stock: 22, reserved: 4, price: 190 },
      { id: 6, sku: 'DRY-001', name: 'A2 Gir Cow Ghee', stock: 1, reserved: 0, price: 450 },
      { id: 11, sku: 'SPC-001', name: 'Byadgi Chilli Powder', stock: 4, reserved: 3, price: 220 }
    ],
    orders: [
      {
        id: 1006,
        status: 'completed',
        items: [{ productId: 11, qty: '2' }]
      },
      {
        id: 1007,
        status: 'pending',
        paymentMode: 'khata',
        customerId: 4,
        total: 1407,
        items: [{ id: 6, qty: 2 }, { id: 4, qty: 2 }]
      }
    ],
    customers: [{ id: 4, name: 'Khata customer', totalBilled: 1407 }],
    nextOrderId: 1008
  }));

  var server = require(path.join(shop, 'server')).listen(0, '127.0.0.1');
  t.after(function () {
    return new Promise(function (resolve) { server.close(resolve); });
  });
  await events.once(server, 'listening');
  var api = 'http://127.0.0.1:' + server.address().port + '/api';
  return {
    post: async function (route, body, expectedStatus) {
      var response = await fetch(api + route, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body)
      });
      var result = await response.json();
      assert.equal(response.status, expectedStatus, JSON.stringify(result));
      return result;
    },
    stock: async function (sku) {
      var response = await fetch(api + '/products?search=' + sku);
      assert.equal(response.status, 200);
      var [{ stock, reserved, sellable }] = await response.json();
      return { stock, reserved, sellable };
    }
  };
}

test('checkout accepts the last sellable unit of each SKU', async function (t) {
  var shop = await startShop(t);
  await shop.post('/orders', { items: [{ id: 6, qty: 1 }] }, 201);
  await shop.post('/orders', { items: [{ id: 11, qty: 1 }] }, 201);
  assert.deepEqual(await shop.stock('DRY-001'), { stock: 0, reserved: 0, sellable: 0 });
  assert.deepEqual(await shop.stock('SPC-001'), { stock: 3, reserved: 3, sellable: 0 });
  await shop.post('/orders', { items: [{ id: 11, qty: 1 }] }, 409);
});

test('checkout rejects quantities above sellable stock across order lines', async function (t) {
  var shop = await startShop(t);
  await shop.post('/orders', { items: [{ id: 11, qty: 2 }] }, 409);
  await shop.post('/orders', { items: [{ id: 11, qty: 1 }, { id: '11', qty: 1 }] }, 409);
  assert.deepEqual(await shop.stock('SPC-001'), { stock: 4, reserved: 3, sellable: 1 });
  await shop.post('/orders', { items: [{ id: 4, qty: 10 }, { id: '4', qty: 8 }] }, 201);
  assert.deepEqual(await shop.stock('OIL-001'), { stock: 4, reserved: 4, sellable: 0 });
});

test('cancelling an older order restores stock for productId order lines', async function (t) {
  var shop = await startShop(t);
  await shop.post('/orders/1006/cancel', {}, 200);
  assert.deepEqual(await shop.stock('SPC-001'), { stock: 6, reserved: 3, sellable: 3 });
});

test('cancelling pending order #1007 restores both lines only once', async function (t) {
  var shop = await startShop(t);
  var cancelled = await shop.post('/orders/1007/cancel', { reason: 'Order Register' }, 200);
  assert.equal(cancelled.status, 'cancelled');
  assert.equal(cancelled.cancelReason, 'Order Register');
  assert.deepEqual(await shop.stock('DRY-001'), { stock: 3, reserved: 0, sellable: 3 });
  assert.deepEqual(await shop.stock('OIL-001'), { stock: 24, reserved: 4, sellable: 20 });
  await shop.post('/orders/1007/cancel', {}, 400);
  assert.deepEqual(await shop.stock('DRY-001'), { stock: 3, reserved: 0, sellable: 3 });
  assert.deepEqual(await shop.stock('OIL-001'), { stock: 24, reserved: 4, sellable: 20 });
});
