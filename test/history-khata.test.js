var assert = require('node:assert/strict');
var fs = require('node:fs');
var os = require('node:os');
var path = require('node:path');
var test = require('node:test');
var app = require('../server');
var dates = require('../lib/dates');
var orders = require('../lib/orders');
var store = require('../lib/store');

var root = path.resolve(__dirname, '..');
var scratch = fs.mkdtempSync(path.join(os.tmpdir(), 'shopledger-tests-'));
var dbFile = path.join(scratch, 'data', 'db.json');
var server;
var api;

test.before(async function () {
  fs.mkdirSync(path.join(scratch, 'data'));
  fs.mkdirSync(path.join(scratch, 'lib'));
  fs.copyFileSync(path.join(root, 'data', 'db.json'), dbFile);
  var scratchStorePath = path.join(scratch, 'lib', 'store.js');
  fs.copyFileSync(path.join(root, 'lib', 'store.js'), scratchStorePath);
  var scratchStore = require(scratchStorePath);
  test.mock.method(store, 'read', scratchStore.read);
  test.mock.method(store, 'write', scratchStore.write);

  await new Promise(function (resolve, reject) {
    server = app.listen(0, '127.0.0.1', resolve);
    server.once('error', reject);
  });
  api = 'http://127.0.0.1:' + server.address().port + '/api';
});

test.after(async function () {
  try {
    if (server) await new Promise(function (resolve) { server.close(resolve); });
  } finally {
    test.mock.restoreAll();
    fs.rmSync(scratch, { recursive: true, force: true });
  }
});

async function orderIds(query) {
  var response = await fetch(api + '/orders' + (query || ''));
  assert.equal(response.status, 200);
  return (await response.json()).map(function (order) { return order.id; });
}

function settle(amount) {
  return fetch(api + '/customers/1/settle', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ amount: amount, mode: 'upi' })
  });
}

test('order history sorts newest first across months and years', async function () {
  assert.deepEqual(await orderIds(), [1008, 1007, 1006, 1005, 1004, 1003, 1002, 1001]);
});

test('date filters include both endpoints and accept stored and picker formats', async function () {
  assert.deepEqual(await orderIds('?from=2022-01-30&to=2022-03-15'), [1008, 1007, 1006, 1005, 1004]);
  assert.deepEqual(await orderIds('?from=15%2F03%2F2022'), [1008]);
  assert.deepEqual(await orderIds('?to=2022-01-05'), [1002, 1001]);
  assert.deepEqual(await orderIds('?from=2022-01-30&to=2022-01-30'), [1004]);
});

test('orders on the same day appear in descending order ID', function () {
  var older = { id: 1, date: '2022-01-05' };
  var newer = { id: 2, date: '5/01/2022' };
  var db = { orders: [older, newer] };
  assert.deepEqual(orders.list(db, { from: '2022-01-05', to: '05/01/2022' }), [newer, older]);
  assert.deepEqual(db.orders, [older, newer]);
});

test('fiscal years work with both supported date formats', function () {
  assert.equal(dates.getFiscalYear('31/03/2022'), 'FY21-22');
  assert.equal(dates.getFiscalYear('2022-04-01'), 'FY22-23');
});

test('Meera’s browser settlement persists numeric totals', async function () {
  var response = await settle('500');
  assert.equal(response.status, 201);
  var result = await response.json();
  assert.equal(result.customer.totalSettled, 1700);
  assert.equal(result.customer.balance, 732.01);
  assert.equal(result.settlement.amount, 500);

  response = await fetch(api + '/customers');
  assert.equal(response.status, 200);
  var data = await response.json();
  var meera = data.customers.find(function (customer) { return customer.id === 1; });
  assert.equal(meera.totalSettled, 1700);
  assert.equal(meera.balance, 732.01);
  assert.deepEqual(data.settlements[0], result.settlement);
});

test('invalid settlement amounts leave the database untouched', async function () {
  var before = fs.readFileSync(dbFile, 'utf8');
  for (var amount of ['', 'not a number', 'Infinity', true, [500], 0, -1]) {
    var response = await settle(amount);
    assert.equal(response.status, 400, JSON.stringify(amount));
    assert.ok((await response.json()).error);
  }
  assert.equal(fs.readFileSync(dbFile, 'utf8'), before);
});
