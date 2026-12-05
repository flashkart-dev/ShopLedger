// Date utilities for ShopLedger (Indian DD/MM/YYYY format)

function pad2(n) {
  return ('0' + n).slice(-2);
}

exports.today = function () {
  var d = new Date();
  return pad2(d.getDate()) + '/' + pad2(d.getMonth() + 1) + '/' + d.getFullYear();
};

exports.normalizeDateKey = function (str) {
  var value = String(str || '').trim();
  var stored = /^(\d{1,2})\/(\d{1,2})\/(\d{4})$/.exec(value);
  if (stored) {
    return stored[3] + '-' + pad2(stored[2]) + '-' + pad2(stored[1]);
  }
  var picker = /^(\d{4})-(\d{1,2})-(\d{1,2})$/.exec(value);
  if (picker) {
    return picker[1] + '-' + pad2(picker[2]) + '-' + pad2(picker[3]);
  }
  return '';
};

exports.getFiscalYear = function (dateStr) {
  var s = exports.normalizeDateKey(dateStr);
  var parts = s.split('-');
  if (parts.length !== 3) return 'FY21-22';
  var month = parseInt(parts[1], 10);
  var year = parseInt(parts[0], 10);
  if (month >= 4) {
    return 'FY' + String(year).slice(-2) + '-' + String(year + 1).slice(-2);
  }
  return 'FY' + String(year - 1).slice(-2) + '-' + String(year).slice(-2);
};
