const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const path = require('node:path');
const html = fs.readFileSync(path.join(__dirname, '..', 'index.html'), 'utf8');
function functionSource(name) {
  const start = html.indexOf('function ' + name + '(');
  assert.ok(start >= 0, name);
  let depth = 0, opened = false;
  for (let i = start; i < html.length; i++) {
    if (html[i] === '{') { depth++; opened = true; }
    if (html[i] === '}' && --depth === 0 && opened) return html.slice(start, i + 1);
  }
  throw new Error('Missing function end: ' + name);
}
const nav = { innerHTML: '', children: [], appendChild(x) { this.children.push(x); } };
let headerHeight = 308;
const scrollProperties = {};
const ctx = {
  categoryHeaderObserver: null,
  categoryOrder: ['G', 'Q', 'V', 'S', 'C', 'X'],
  categoryMap: { G: '雞G類', Q: 'Q彈小點心', V: '清爽時蔬', S: 'Q彈小點心', C: '清爽時蔬', X: '分享好食組' },
  rawProducts: [
    ...Array.from({ length: 5 }, (_, i) => ({ id: 'Q00' + (i + 1), inventoryManaged: true, availableQty: 0 })),
    { id: 'S001', inventoryManaged: true, availableQty: 1, rating: '⭐' },
    { id: 'V001', inventoryManaged: false },
    { id: 'C001', inventoryManaged: true, availableQty: 1 },
    { id: 'G001', inventoryManaged: false }
  ],
  document: {
    getElementById: () => nav, createElement: () => ({}),
    querySelector: () => ({ getBoundingClientRect: () => ({ height: headerHeight }) }),
    documentElement: { style: { setProperty: (key, value) => { scrollProperties[key] = value; } } }
  }
};
vm.createContext(ctx);
vm.runInContext(['getPrefix', 'isProductOrderable', 'productRatingScore', 'compareProductsForDisplay', 'getCategoryGroups', 'updateCategoryScrollOffset', 'renderNavigation'].map(functionSource).join('\n'), ctx);
const groups = ctx.getCategoryGroups();
assert.deepEqual(Array.from(groups, g => g.name), ['雞G類', 'Q彈小點心', '清爽時蔬']);
assert.equal(groups[1].prefix, 'Q');
assert.equal(groups[1].items.length, 6);
assert.equal(groups[1].items[0].id, 'S001');
assert.equal(groups[2].items.length, 2);
assert.equal(groups.flatMap(g => g.items).length, 9);
assert.equal(new Set(groups.flatMap(g => g.items).map(p => p.id)).size, 9);
ctx.renderNavigation();
assert.equal(scrollProperties['--category-scroll-offset'], '320px');
headerHeight = 245.4;
ctx.updateCategoryScrollOffset();
assert.equal(scrollProperties['--category-scroll-offset'], '258px');
assert.equal(nav.children.length, 3);
assert.equal(nav.children[1].href, '#sec-Q');
assert.equal(nav.children[1].innerText, 'Q彈小點心');
assert.ok(functionSource('renderProducts').includes('getCategoryGroups().forEach'));
ctx.categoryOrder.push('Q');
assert.equal(ctx.getCategoryGroups()[1].items.length, 6);
ctx.rawProducts = [];
assert.equal(ctx.getCategoryGroups().length, 0);
assert.ok(html.includes('mailto:brachium1881@gmail.com'));
assert.ok(html.includes('https://maps.app.goo.gl/qyuuqxBRGRzhPzEz6'));
console.log('Category merging, navigation, ordering, empty groups and contact links passed');
