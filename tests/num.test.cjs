'use strict';
// Numbers the way each language writes them (src/ui/num.js).
const test = require('node:test');
const assert = require('node:assert/strict');
const make = require('../src/ui/num.js');

test('percent, sizes, seconds and money in both languages', () => {
  let locale = 'en-US'; const num = make(() => locale);
  const all = () => [num.pct(62.4), num.size(900), num.size(18000), num.size(2.4e9), num.speed(1843200), num.speed(92160), num.memory(2140), num.memory(402), num.seconds(8.4), num.seconds(12, 0), num.money(4.1), num.money(1284), num.n(0.5, 1), num.pct(0.12, 2), num.price('40.00'), num.price('100,000')];
  assert.deepEqual(all(), ['62%', '900 B', '18 KB', '2.2 GB', '1.8 MB/s', '90 KB/s', '2.1 GB', '402 MB', '8.4 s', '12 s', '$4.10', '$1,284', '0.5', '0.12%', '40.00', '100,000']);
  locale = 'tr-TR'; // the language can change while it runs
  assert.deepEqual(all(), ['%62', '900 B', '18 KB', '2,2 GB', '1,8 MB/s', '90 KB/s', '2,1 GB', '402 MB', '8,4 sn', '12 sn', '$4,10', '$1.284', '0,5', '%0,12', '40,00', '100.000']);
});
test('nothing measured yet is zero, not "NaN"', () => {
  const num = make(() => 'en-US');
  assert.deepEqual([num.pct(undefined), num.pct(null), num.size(0), num.speed(undefined), num.memory(undefined), num.seconds(undefined)], ['0%', '0%', '0 B', '0 B/s', '0 MB', '0.0 s']);
});
