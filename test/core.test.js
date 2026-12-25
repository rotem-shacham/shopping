import test from 'node:test';
import assert from 'node:assert/strict';
import { parse, apply, emptyState, isDue, fmtQty, guessDept, norm, vocabulary } from '../public/core.js';

const p = (s) => parse(s).items.map((i) => [i.name, i.qty, i.unit].filter((x) => x !== null && x !== '').join('/'));
const cases = {
  'חלב': ['חלב'], '2 חלב': ['חלב/2'], 'חלב 2': ['חלב/2'], 'חלב x3': ['חלב/3'],
  'חלב 3%': ['חלב 3%'], '2 חלב 3%': ['חלב 3%/2'], 'חלב 3% 2': ['חלב 3%/2'],
  'חצי קילו בשר טחון': ['בשר טחון/0.5/kg'], 'קילו עגבניות': ['עגבניות/1/kg'], 'קילו וחצי עגבניות': ['עגבניות/1.5/kg'],
  '2 וחצי קילו תפוחי אדמה': ['תפוחי אדמה/2.5/kg'], '500 גרם גבינה צהובה': ['גבינה צהובה/500/g'], '500גרם גבינה צהובה': ['גבינה צהובה/500/g'],
  'שלוש חבילות פסטה': ['פסטה/3/pack'], 'פסטה שלוש חבילות': ['פסטה/3/pack'], '2 ק"ג תפוחים': ['תפוחים/2/kg'],
  'שקיות אשפה': ['שקיות אשפה'], '2 שקיות אשפה': ['שקיות אשפה/2'], '7 אפ': ['7 אפ'], 'תבנית ביצים': ['ביצים/1/tray'],
  'חלב, לחם, 3 קוטג': ['חלב', 'לחם', "קוטג'/3"], 'חלב ולחם': ['חלב', 'לחם'], 'חלב לחם ביצים': ['חלב', 'לחם', 'ביצים'],
  'חלב לחם שתי חבילות פסטה וקילו מלפפונים': ['חלב', 'לחם', 'פסטה/2/pack', 'מלפפונים/1/kg'],
  'חלב 2 ולחם': ['חלב/2', 'לחם'], 'צריך לקנות חלב וביצים': ['חלב', 'ביצים'],
  'לחם מלא': ['לחם מלא'], 'חלב שקדים': ['חלב שקדים'], 'מיץ גזר': ['מיץ גזר'], 'רוטב שום': ['רוטב שום'], 'וניל': ['וניל'],
  'עגבניה': ['עגבניות'], 'מלפפון': ['מלפפונים'], 'עגבניית שרי': ['עגבניות שרי'], 'מלפפנים': ['מלפפונים'], 'ברוקלי': ['ברוקולי'],
  'חלבה': ['חלבה'], 'חצי אבטיח': ['אבטיח/0.5'], 'קפה עלית': ['קפה עלית'], '1.5 ליטר חלב': ['חלב/1.5/l'],
  'נייר טואלט 32 גלילים': ['נייר טואלט/32/roll'], 'חמאה\nשמנת מתוקה': ['חמאה', 'שמנת מתוקה'], 'שמנת חמוצה וקוטג׳': ['שמנת חמוצה', "קוטג'"],
};
for (const [text, want] of Object.entries(cases)) test(`parse: ${text}`, () => assert.deepEqual(p(text), want));

test('departments', () => {
  assert.equal(guessDept("קוטג' תנובה 5%"), 'dairy');
  assert.equal(guessDept('קפה עלית'), 'drinks');
  assert.equal(guessDept('בלהבלה'), 'other');
});
test('1% and 3% stay different', () => {
  const v = vocabulary({ a: { name: 'חלב 2%', dept: 'dairy' } });
  assert.equal(parse('חלב 4%', v).items[0].name, 'חלב 4%');
});

const D = 864e5;
let n = 0;
const iid = () => `item${String(++n).padStart(6, '0')}`;
test('adding twice does not duplicate', () => {
  const s = emptyState();
  apply(s, { t: 'add', iid: iid(), name: 'חלב', qty: 2 });
  apply(s, { t: 'add', iid: iid(), name: 'חלב' });
  assert.equal(Object.values(s.items).length, 1);
  assert.equal(Object.values(s.items)[0].qty, 2);
});
test('buy, undo, and learned rhythm', () => {
  const s = emptyState(), t0 = 1e12;
  for (const d of [0, 7, 14]) {
    const id = iid();
    apply(s, { t: 'add', iid: id, name: 'חלב', qty: 2, at: t0 + d * D }, t0 + 99 * D);
    apply(s, { t: 'buy', iid: id, at: t0 + d * D }, t0 + 99 * D);
  }
  const m = s.products[norm('חלב')];
  assert.equal(isDue(m, t0 + 17 * D), false);
  assert.equal(isDue(m, t0 + 21 * D), true);
  apply(s, { t: 'snooze', key: m.key, until: t0 + 24 * D }, t0 + 21 * D);
  assert.equal(isDue(m, t0 + 22 * D), false);
  const id = iid();
  apply(s, { t: 'add', iid: id, name: 'חלב' });
  assert.equal(s.items[id].qty, 2, 'remembers the usual quantity');
  apply(s, { t: 'buy', iid: id, at: t0 + 22 * D }, t0 + 99 * D);
  assert.equal(m.hist.length, 4);
  apply(s, { t: 'unbuy', iid: id });
  assert.equal(m.hist.length, 3);
  assert.equal(s.items[id].bought, 0);
});
test('removing something never bought forgets it', () => {
  const s = emptyState(), id = iid();
  apply(s, { t: 'add', iid: id, name: 'טעות' });
  apply(s, { t: 'remove', iid: id });
  assert.deepEqual([s.items, s.products], [{}, {}]);
});
test('bad input is ignored', () => {
  const s = emptyState();
  for (const op of [{ t: 'add' }, { t: 'add', iid: '__proto__', name: 'x' }, { t: 'edit', iid: 'zzzzzzz', patch: {} }, { t: 'forget', key: '__proto__' }, { t: '?' }]) apply(s, op);
  assert.deepEqual(s.items, {});
});
test('quantity text', () => {
  assert.equal(fmtQty({ qty: 1, unit: '' }), '');
  assert.equal(fmtQty({ qty: .5, unit: 'kg' }), '½ ק״ג');
  assert.equal(fmtQty({ qty: 3, unit: 'pack' }), '3 חבילות');
});
