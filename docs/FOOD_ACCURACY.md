# Food accuracy: measured, 2026-12-04

Script: `scripts/food-accuracy-bench.mjs` (not a gate; it calls the live model). Raw rows: `docs/food-accuracy-results.json`.

## What was tested

20 typed meal descriptions through the real path: model -> ingredients and grams -> the app's own calorie maths (`mealMath`, with the suggested cooking-oil step). 12 simple foods with a clear portion, 8 mixed dishes. This is the TEXT path only. Photo logging is not measured here.

Reference calories are published or typical values (USDA FoodData Central, McDonald's nutrition page, Singapore HPB / Malaysian MyFCD for local dishes). They are approximations, and for mixed dishes the sources themselves disagree by 15-30%, so treat the mixed-dish numbers as indicative.

## Results (second run, after the oil fix below)

| Group | Answered | Median error | Within 15% | Within 25% |
|---|---|---|---|---|
| All | 19 of 20 | 5.5% | 14 | 15 |
| Simple foods | 11 of 12 | 0% | 10 of 11 | 10 of 11 |
| Mixed dishes | 8 of 8 | 21.6% | 4 of 8 | 5 of 8 |

Average signed error is +5%: slightly high rather than low.

First run (before the fix): median 9.6%, 12 of 19 within 15%, average +17% (too high). The model gives somewhat different answers each time, so expect a few points of variation between runs.

## What the test found

1. **Fixed: the app added cooking oil on top of dishes the model had already priced.** A plain dosa came out at +82% because the model's own per-100 g figure for the dish was counted and then "heavy oil" was added again. A line priced by the model (`ai_density`) is the dish as prepared, so no extra oil is suggested now. `proof:mealmath` has a regression check and a control (126/126).
2. **Not fixed: when the model fails, the backup path is much less accurate.** Two answers came back through the older estimate after a model 503/429/timeout: bread with peanut butter (+82% in run 1), and char kuey teow (-54% in run 2). The main path got bread with peanut butter right (+5%) when the model answered. Fixing this needs a better backup, not a tweak.
3. **Weak spot: mixed dishes.** Nasi lemak +36% (the reference is loose), spaghetti +22%, plain dosa +27%, roti canai -15%.
4. **One miss:** "1 tablespoon of olive oil" returned no items in both runs (the app then asks for a hint).

## What this does and does not show

- It shows simple foods and clear portions are accurate, and that the 'AI names ingredients, app does the maths' design works.
- It does not show photo accuracy, and 20 meals is a small sample.
- Nothing here compares FitFlow to MyFitnessPal or any other app.

## Update, 2026-12-04 evening: mixed dishes, 14-dish set

The mixed-dish set grew from 8 to 14 dishes (six more with firm published values: McDonald's cheeseburger, 6 McNuggets, medium fries, a pepperoni slice, a grande latte, a bagel with cream cheese).

Three changes were made: (1) a portion guide in the server prompt (typical single-person weights, "when unsure give the lower one"; `geminiProxy` redeployed), (2) deep-fried products such as nuggets and tempura no longer get cooking oil added on top (their table rows already include it; `proof:mealmath` 130/130 with a control), (3) the offline parser reads slices and spoons.

| Run | Mixed-dish median error | Within 15% | Within 25% | Average bias |
|---|---|---|---|---|
| Before (current prompt) | 24.6% | 7 of 14 | 8 of 14 | +22% |
| After, run 1 | 16.1% | 6 of 14 | 9 of 14 | +21% |
| After, run 2 | 14.4% | 8 of 14 | 10 of 14 | +15% |
| After, run 3 (with the oil fix) | 14.7% | 8 of 14 | 10 of 14 | +18% |

A fourth run timed out and is not counted.

**Honest reading:** the typical error on a mixed dish fell from about 25% to about 15%. The share of dishes within 15% did not clearly improve, and the model still over-estimates by 15-20% on average. Chicken rice stays at about +87% whenever the model answers (1,136 kcal against 607): the model's own item weights are too big, and the portion guide did not change that. Photo accuracy is still unmeasured. Reference values for hawker dishes are loose (15-30% between sources).
