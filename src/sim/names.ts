import { hash, hash01 } from '../shared/rng';

const GIVEN = 'Ada Alba Alder Anwen Arlo Asa Aster Bea Bram Briar Cato Cleo Cora Corin Dara Della Dov Edda Edie Elin Elio Ember Enzo Esme Fable Faye Felix Fern Finn Flora Gale Greta Gus Hale Hana Hazel Hollis Ida Idris Ilse Imre Ines Iris Isla Ivo Jem Jonas Juno Kaya Kit Lark Leif Lena Levi Linus Lior Lotte Luca Lucia Luz Mabel Maren Marlo Mila Milo Mina Mira Moss Nadia Neve Nico Nils Noor Nora Odin Olive Omar Oona Orla Oscar Otis Otto Pela Perrin Petra Pim Pippa Quill Rafa Remy Rhea Robin Roma Rosa Rowan Rufus Runa Sage Sami Sasha Silas Sky Sol Sorrel Stella Sunniva Sylvie Tam Tarn Tess Theo Thea Tilda Tobias Toma Una Vera Vida Wilder Willa Wren Yara Yusuf Zadie Zev Zora'.split(' ');
const FAM_A = 'Ash Barley Birch Black Bramble Brook Cobble Copper Dale Elder Fair Fallow Fen Flint Fox Glen Gold Gray Green Hart Hay Heather Hill Holly Honey Iron Kettle Lamb Long Marsh Meadow Mill Moor Moss North Oak Old Otter Park Pebble Quick Raven Reed Rook Rush Salt Silver Snow Stone Summer Swift Thistle Thorn Water West White Wild Willow Winter Wood'.split(' ');
const FAM_B = 'bank bell berry born bridge by croft dale down ery field fold ford gate grove ham hand hurst land ley low man mere more ridge row shaw smith son stead stock ton wall ward way well wick win wood worth'.split(' ');
const TOWN_A = 'Alder Amber Barrow Brindle Cinder Clover Dapple Elm Fennel Gull Harrow Hollow Juniper Kestrel Larch Linden Mallow Nettle Orchard Pippin Quarrel Rowan Sedge Sparrow Tansy Thimble Umber Vesper Wicker Yarrow'.split(' ');
const TOWN_COAST = ['haven', 'port', 'strand', 'mouth', 'quay'];
const TOWN_HILL = ['fell', 'crag', 'top', 'ridge', 'brow'];
const TOWN_PLAIN = ['wick', 'stead', 'ford', 'mere', 'ley', 'holm', 'by', 'combe'];
const STREET_A = 'Mill Baker Candle Orchard Lantern Weaver Willow Saddle Market Copper Bell Plum Rope Ferry Garden Chapel Heron Larder Acorn Tinker Juniper Swan Harvest Mason Quarry Thistle Kettle Raven Ribbon Barrel Button Cherry Compass Fiddle'.split(' ');
const STREET_B = ['Lane', 'Street', 'Row', 'Road', 'Walk', 'Way'];

const cap = (s: string) => s[0].toUpperCase() + s.slice(1);
export const givenName = (h: number) => GIVEN[h % GIVEN.length];
export function familyName(h: number) {
  const a = FAM_A[h % FAM_A.length];
  const b = FAM_B[hash(h, 3) % FAM_B.length];
  return a.toLowerCase() === b ? a : a + b;
}
export function townName(h: number, where: 'coast' | 'hill' | 'plain', used: string[]) {
  for (let i = 0; ; i++) {
    const list = where === 'coast' ? TOWN_COAST : where === 'hill' ? TOWN_HILL : TOWN_PLAIN;
    const n = cap(TOWN_A[hash(h, i) % TOWN_A.length] + list[hash(h, i, 9) % list.length]);
    if (!used.includes(n) || i > 40) return n;
  }
}
export const streetName = (sid: number, axis: number, line: number) => {
  const h = hash(sid, axis, line, 404);
  return `${STREET_A[h % STREET_A.length]} ${STREET_B[(h >>> 9) % STREET_B.length]}`;
};
const SHOPS = ['Bakery', 'Books', 'Provisions', 'Tailoring', 'Flowers', 'Cheese', 'Hardware', 'Tea Room', 'Toys', 'Records', 'Shoes', 'Spices', 'Bicycles', 'Lamps', 'Pottery'];
const INNS = ['The Sleeping Fox', 'The Copper Kettle', 'The Two Herons', 'The Lantern', 'The Drowsy Bear', 'The Millstone', 'The Blue Door', 'The Last Apple', 'The Quiet Goose', 'The Brass Hare', 'The Long Table', 'The Tin Whistle'];
const CAFES = ['Café Marigold', 'Café Paloma', 'Corner Cup', 'Café Lune', 'The Second Slice', 'Café Tilde', 'Small Hours', 'Café Almanac'];
export function businessName(kind: string, family: string, h: number): string | undefined {
  if (kind === 'shop') return `${family} ${SHOPS[h % SHOPS.length]}`;
  if (kind === 'inn') return INNS[h % INNS.length];
  if (kind === 'cafe') return CAFES[h % CAFES.length];
  if (kind === 'department') return `${family} & Daughters`;
  if (kind === 'factory') return `${family} ${['Works', 'Mill', 'Foundry', 'Cannery'][h % 4]}`;
  return undefined;
}
export const chance = hash01;
