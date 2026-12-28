# Contributing

Thanks for helping! Small fixes are as welcome as big ones.

## Report a problem

[Open an issue](../../issues/new/choose). For a hive that was read wrong, attach the original screenshot, not a photo or a cropped copy. **Issues are public**, so cover your username and chat first.

## Change the code

1. Fork the repo and make a branch.
2. Edit the files in `src/`. Don't edit `index.html` by hand, because the build overwrites it.
3. Run `npm run build`, then open `index.html` and try it with a real screenshot.
4. Run `npm test`.
5. Open a pull request that includes the rebuilt `index.html`. Say what changed and add a picture if it changes how things look.

For something big, open an issue first so nobody does the work twice.

## Where things are

| File | What it does |
|---|---|
| `src/data.js` | Bees, combos and bee faces |
| `src/scan.js` | Finds the hive in the screenshot and reads each slot |
| `src/plan.js` | Works out the cheapest swaps and rerolls |
| `src/overlay.js` | Draws the arrows and labels |
| `src/ui.js`, `src/page.html`, `src/style.css` | The page itself |
| `test/` | Planner tests and the example hive they use |

There are no packages to install, and we'd like to keep it that way: the page has to work as one file, even offline.

`build.mjs` is very simple. Write imports as `import { a, b } from './file.js';` on one line, and give each export its own line.

## Fix a combo

Each combo is one line in `src/data.js`:

```js
{"id":"HC301","name":"Battle Momentum","mut":"","fx":["..."],"reward":"Stinger x5","cells":[["Hasty",1,1,0],["Ninja",1,2,0],["Lion",1,3,0]]}
```

- `cells` holds `[bee, column, row, must be gifted]`. Use `1` for gifted, `0` if it doesn't matter.
- Columns go 1 to 5 from left to right. Rows go from the bottom up. Columns 2 and 4 sit half a slot higher.
- `mut` is the mutation every bee in the combo needs, or empty if none.

Please add a screenshot of the combo working in game, or a link to where you found it.
