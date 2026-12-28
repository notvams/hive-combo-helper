# Hive Combo Helper

A free tool for [Bee Swarm Simulator](https://bee-swarm-simulator.fandom.com/wiki/Hive_Combos). Drop in a screenshot of your hive and it draws the swaps on top of it, so you can build hive combos with as few Royal Jellies as possible.

**Use it: https://bss.vams.dev**

## What it does

- **Reads your hive** from a screenshot: every bee, whether it is gifted, and its mutation. If it gets one wrong, click the slot to fix it.
- **Swaps first, jelly last.** If moving bees around means rerolling 1 bee instead of 3, that is the plan you get.
- **Spells out the rules** of all 204 combos, such as "All 3 must be gifted" or which mutation the bees need.
- **Shows overlaps** between combos that want the same slots.
- **Finds a best plan** within the number of swaps, new bees, gifts and mutations you can afford.

Your screenshot is read in your own browser and is never uploaded.

## Run it yourself

Download `index.html` and double-click it. To change the code you need [Node.js](https://nodejs.org) 22 or newer. There is nothing to install.

```
npm run build    # puts src/ together into index.html
npm test         # checks the combos and the planner
```

## Help make it better

You don't have to code. The most useful thing is telling us when it reads a hive wrong or a combo doesn't match the game: [open an issue](../../issues/new/choose). To change the code, see [CONTRIBUTING.md](CONTRIBUTING.md).

Known gaps, all good places to start:

- The scanner was built around one full hive. It needs trying on other hives, screen sizes, graphics settings and phones.
- Very small screenshots can miss mutations.
- Combos are assumed not to work turned or mirrored. That comes from fan guides and hasn't been confirmed in game.
- Royal Jelly counts are averages based on the odds on the wiki.
- There is no automatic test for the scanner yet.

## Credits and license

- The code is under the [MIT license](LICENSE).
- Combo layouts come from [beeswarm-combo-util](https://github.com/volligator/beeswarm-combo-util) (0BSD).
- The bee faces in `src/data.js` and `index.html` are Bee Swarm Simulator artwork by Onett. They are **not** covered by the MIT license.

Fan-made. Not affiliated with Onett or Roblox.
