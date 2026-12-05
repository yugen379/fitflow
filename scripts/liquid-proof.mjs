// Drinks scanned by barcode must read in millilitres with the pack's serving, solids stay in grams.
// Pure (no network): npm run proof:liquid
import { isLiquidProduct, servingOf } from '../src/services/barcodeUtils.ts';

let pass = 0, fail = 0;
const check = (name, ok) => { if (ok) { pass++; console.log('  PASS', name); } else { fail++; console.log('  FAIL', name); } };
const eq = (a, b) => JSON.stringify(a) === JSON.stringify(b);

console.log('liquid detection');
check('250 ml serving is a drink', isLiquidProduct({ serving_size: '250 ml' }));
check('250ml (no space) is a drink', isLiquidProduct({ serving_size: '250ml' }));
check('1.5 L pack is a drink', isLiquidProduct({ quantity: '1.5 L' }));
check('unit field ml is a drink', isLiquidProduct({ product_quantity_unit: 'ml' }));
check('fl oz is a drink', isLiquidProduct({ serving_size: '12 fl oz' }));
check('CONTROL: 30 g is not a drink', !isLiquidProduct({ serving_size: '30 g' }));
check('CONTROL: "1 slice (25 g)" is not a drink', !isLiquidProduct({ serving_size: '1 slice (25 g)' }));
check('CONTROL: empty record is not a drink', !isLiquidProduct({}));
check('CONTROL: "almond" does not match ml', !isLiquidProduct({ serving_size: 'handful of almond' }));

console.log('serving');
check('numeric serving field wins', eq(servingOf({ serving_quantity: 250, serving_size: '1 can' }, true)?.amount, 250));
check('serving read from the text', eq(servingOf({ serving_size: '250 ml' }, true)?.amount, 250));
check('comma decimal in text', eq(servingOf({ serving_size: '33,5 g' }, false)?.amount, 34));
check('drink with only a pack size uses the pack', eq(servingOf({ product_quantity: '250' }, true)?.amount, 250));
check('CONTROL: a 2 L bottle with only a pack size is not a serving', servingOf({ product_quantity: '2000' }, true) === null);
check('CONTROL: solid with only a pack size has no serving', servingOf({ product_quantity: '304' }, false) === null);
check('CONTROL: 2 g is a pinch, not a serving', servingOf({ serving_quantity: 2 }, false) === null);
check('CONTROL: 5 kg is not a serving', servingOf({ serving_quantity: 5000 }, false) === null);

console.log('the reported case: 19 kcal / 100 ml, 250 ml pack');
const kcal100 = 19, serving = servingOf({ serving_quantity: 250 }, true).amount;
check('250 ml portion = 48 kcal', Math.round(kcal100 * serving / 100) === 48);

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
