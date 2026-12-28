// The hive in the example screenshot, read by eye. Columns left to right, top slot first. * = gifted, ! = coloured level number.
export const COLUMNS = [
  'Brave Commander* Diamond* Tabby*!Attack Fuzzy* Bubble* Rage* Diamond* Frosty* Tadpole',
  'Riley Carpenter* Spicy Bumble* Photon*!Attack Vector Bear* Bucko* Music* Vector',
  'Music* Baby* Spicy Gummy* Fire* Cool* Spicy* Shocked* Honey* Exhausted*',
  'Basic* Baby* Vicious*!Gather_Amount Hasty* Demo* Shy* Bomber* Demon* Stubborn*',
  'Tadpole* Buoyant* Puppy* Cobalt* Lion* Brave* Riley Vector Ninja*',
];
export function truth() {
  const hive = Array.from({ length: 50 }, () => ({ open: false, bee: null, gifted: false, mut: '' }));
  COLUMNS.forEach((col, c) => { const L = col.split(' '); L.forEach((t, k) => {
    const [, bee, g, m] = t.match(/^(\w+?)(\*?)(?:!(\w+))?$/); hive[(L.length - k - 1) * 5 + c] = { open: true, bee, gifted: !!g, mut: (m || '').replace('_', ' ') };
  }); });
  return hive;
}
