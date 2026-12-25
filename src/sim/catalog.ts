/** What can be built, what can be learned, and what people do. Data only: add rows to extend the civilization. */

export const ERAS = [
  { name: 'Hearth age', settlement: 'camp' },
  { name: 'Village age', settlement: 'village' },
  { name: 'Guild age', settlement: 'town' },
  { name: 'Steam age', settlement: 'industrial town' },
  { name: 'Electric age', settlement: 'city' },
  { name: 'Garden age', settlement: 'garden city' },
] as const;

export type Place = 'center' | 'near' | 'any' | 'edge' | 'out' | 'water' | 'hill';
export type Cat = 'home' | 'food' | 'wood' | 'stone' | 'goods' | 'trade' | 'civic' | 'leisure' | 'power';

export interface Kind {
  id: string; name: string; cat: Cat;
  /** First and last era in which a settlement will choose to build this. */
  from: number; to: number;
  sizes: [number, number][];
  beds?: number; jobs?: number; job?: string;
  wood: number; stone: number; goods: number; months: number;
  place: Place;
  /** Want one per this many people. */
  per?: number; min?: number;
  tech?: string;
  /** Open-air: people are visible while they are here. */
  open?: boolean;
  /** Announce the first in each settlement. */
  notable?: boolean;
}

const k = (id: string, name: string, cat: Cat, from: number, to: number, sizes: [number, number][], place: Place, cost: [number, number, number, number], extra: Partial<Kind> = {}): Kind =>
  ({ id, name, cat, from, to, sizes, place, wood: cost[0], stone: cost[1], goods: cost[2], months: cost[3], ...extra });

export const KINDS: Kind[] = [
  k('plaza', 'square', 'leisure', 0, 5, [[4, 4]], 'center', [0, 0, 0, 1], { open: true }),
  // Homes
  k('tent', 'tent', 'home', 0, 0, [[2, 2]], 'near', [4, 0, 0, 1], { beds: 4 }),
  k('hut', 'hut', 'home', 0, 1, [[2, 2]], 'near', [10, 2, 0, 2], { beds: 4, tech: 'shelter' }),
  k('cottage', 'cottage', 'home', 1, 1, [[2, 2]], 'near', [18, 5, 0, 3], { beds: 4, tech: 'carpentry' }),
  k('farmhouse', 'farmhouse', 'home', 1, 2, [[3, 2]], 'edge', [26, 8, 0, 4], { beds: 6, tech: 'carpentry' }),
  k('townhouse', 'timbered house', 'home', 2, 2, [[2, 2], [2, 3]], 'near', [26, 14, 3, 4], { beds: 5 }),
  k('stonehouse', 'stone house', 'home', 2, 2, [[3, 2], [3, 3]], 'near', [18, 32, 5, 5], { beds: 7, tech: 'masonry' }),
  k('terrace', 'brick terrace', 'home', 3, 3, [[2, 2], [2, 3]], 'near', [18, 26, 8, 4], { beds: 7 }),
  k('tenement', 'tenement', 'home', 3, 3, [[3, 3], [3, 2]], 'center', [24, 44, 14, 6], { beds: 13 }),
  k('villa', 'villa', 'home', 3, 5, [[3, 3]], 'edge', [24, 26, 12, 4], { beds: 6 }),
  k('walkup', 'apartment house', 'home', 4, 5, [[2, 2], [2, 3], [3, 2]], 'near', [14, 40, 20, 5], { beds: 10 }),
  k('slab', 'apartment block', 'home', 4, 5, [[3, 3], [4, 2], [4, 3]], 'near', [16, 60, 30, 7], { beds: 18, tech: 'concrete' }),
  k('tower', 'residential tower', 'home', 4, 5, [[3, 3]], 'center', [18, 90, 50, 10], { beds: 24, tech: 'concrete' }),
  k('gardentower', 'garden tower', 'home', 5, 5, [[3, 3], [4, 3]], 'center', [40, 70, 60, 10], { beds: 24, tech: 'greenroofs' }),
  // Food
  k('field', 'field', 'food', 0, 5, [[5, 4], [4, 4], [6, 4], [5, 5]], 'out', [2, 0, 0, 2], { jobs: 2, job: 'farmer', tech: 'farming', open: true }),
  k('orchard', 'orchard', 'food', 1, 5, [[4, 4], [5, 4]], 'out', [4, 0, 0, 4], { jobs: 2, job: 'orchard keeper', tech: 'farming', open: true }),
  k('pasture', 'pasture', 'food', 1, 5, [[5, 4], [5, 5]], 'out', [8, 0, 0, 2], { jobs: 2, job: 'shepherd', tech: 'husbandry', open: true }),
  k('barn', 'barn', 'food', 1, 4, [[3, 2]], 'out', [20, 6, 0, 3], { jobs: 2, job: 'farmer', tech: 'carpentry' }),
  k('fishery', 'fishing dock', 'food', 0, 4, [[2, 2]], 'water', [10, 0, 0, 2], { jobs: 3, job: 'fisher', open: true, notable: true }),
  k('greenhouse', 'greenhouse', 'food', 5, 5, [[4, 3]], 'edge', [6, 14, 24, 5], { jobs: 4, job: 'grower', notable: true }),
  // Materials and making
  k('lumber', 'sawmill', 'wood', 0, 4, [[3, 3]], 'out', [6, 2, 0, 2], { jobs: 3, job: 'woodcutter', open: true }),
  k('quarry', 'quarry', 'stone', 0, 4, [[4, 4]], 'out', [8, 0, 0, 2], { jobs: 3, job: 'stonecutter', open: true }),
  k('workshop', 'workshop', 'goods', 1, 2, [[2, 2], [3, 2]], 'any', [20, 8, 0, 3], { jobs: 3, job: 'crafter', tech: 'carpentry' }),
  k('smithy', 'smithy', 'goods', 1, 2, [[2, 2]], 'any', [14, 16, 0, 3], { jobs: 2, job: 'smith', tech: 'metalwork', per: 90, notable: true }),
  k('windmill', 'windmill', 'food', 1, 3, [[2, 2]], 'hill', [26, 14, 0, 4], { jobs: 2, job: 'miller', tech: 'milling', per: 130, notable: true }),
  k('factory', 'factory', 'goods', 3, 4, [[5, 4], [4, 4]], 'edge', [40, 70, 10, 8], { jobs: 12, job: 'factory hand', tech: 'steam', notable: true }),
  k('warehouse', 'warehouse', 'trade', 3, 5, [[4, 3]], 'edge', [30, 30, 6, 4], { jobs: 4, job: 'porter', per: 220 }),
  // Trade
  k('market', 'market', 'trade', 1, 3, [[3, 3], [4, 3]], 'center', [14, 4, 0, 2], { jobs: 4, job: 'trader', per: 110, tech: 'barter', open: true, notable: true }),
  k('inn', 'inn', 'trade', 1, 3, [[2, 3], [3, 2]], 'center', [26, 14, 2, 4], { jobs: 3, job: 'innkeeper', per: 80, tech: 'carpentry', notable: true }),
  k('shop', 'shop', 'trade', 2, 5, [[2, 2]], 'center', [16, 14, 4, 3], { jobs: 3, job: 'shopkeeper', per: 34 }),
  k('cafe', 'café', 'trade', 3, 5, [[2, 2]], 'center', [14, 14, 8, 3], { jobs: 3, job: 'café keeper', per: 70 }),
  k('office', 'office building', 'trade', 4, 5, [[3, 3], [4, 3]], 'center', [16, 70, 50, 9], { jobs: 12, job: 'clerk', tech: 'concrete' }),
  k('department', 'department store', 'trade', 4, 5, [[5, 4]], 'center', [20, 80, 60, 10], { jobs: 12, job: 'shopkeeper', per: 420, min: 220, notable: true, tech: 'motorcar' }),
  // Civic
  k('temple', 'chapel', 'civic', 1, 5, [[3, 4]], 'center', [24, 30, 0, 7], { jobs: 1, job: 'bell keeper', per: 420, min: 28, tech: 'carpentry', notable: true }),
  k('school', 'school', 'civic', 2, 5, [[4, 3]], 'near', [24, 26, 4, 5], { jobs: 4, job: 'teacher', per: 210, min: 50, notable: true }),
  k('library', 'library', 'civic', 2, 5, [[3, 3]], 'center', [18, 36, 10, 6], { jobs: 3, job: 'librarian', per: 500, min: 110, tech: 'printing', notable: true }),
  k('townhall', 'town hall', 'civic', 2, 5, [[4, 3]], 'center', [30, 50, 8, 8], { jobs: 5, job: 'clerk', per: 9999, min: 70, tech: 'masonry', notable: true }),
  k('clinic', 'hospital', 'civic', 3, 5, [[4, 3], [3, 3]], 'near', [20, 50, 20, 7], { jobs: 6, job: 'doctor', per: 380, min: 120, notable: true }),
  k('station', 'tram depot', 'civic', 3, 5, [[4, 3]], 'near', [30, 40, 20, 7], { jobs: 5, job: 'driver', per: 700, min: 150, tech: 'rail', notable: true }),
  k('harbour', 'harbour', 'trade', 2, 5, [[4, 3]], 'water', [40, 24, 6, 6], { jobs: 5, job: 'dock hand', per: 600, min: 60, tech: 'sailing', open: true, notable: true }),
  k('lighthouse', 'lighthouse', 'civic', 2, 5, [[2, 2]], 'water', [8, 40, 8, 7], { jobs: 1, job: 'lighthouse keeper', per: 9999, min: 90, tech: 'sailing', notable: true }),
  k('observatory', 'observatory', 'civic', 3, 5, [[3, 3]], 'hill', [10, 50, 30, 9], { jobs: 2, job: 'astronomer', per: 9999, min: 200, tech: 'electricity', notable: true }),
  k('museum', 'museum', 'civic', 4, 5, [[5, 4]], 'center', [20, 90, 30, 10], { jobs: 4, job: 'curator', per: 9999, min: 260, tech: 'radio', notable: true }),
  // Leisure
  k('park', 'park', 'leisure', 2, 5, [[4, 4], [3, 3], [5, 4]], 'near', [6, 6, 0, 3], { jobs: 1, job: 'gardener', per: 95, open: true, notable: true }),
  k('playground', 'playground', 'leisure', 3, 5, [[2, 2], [3, 2]], 'near', [8, 2, 4, 2], { per: 160, open: true }),
  k('pitch', 'football pitch', 'leisure', 3, 5, [[6, 4]], 'edge', [10, 4, 6, 3], { per: 380, min: 130, open: true, notable: true }),
  k('graveyard', 'graveyard', 'civic', 1, 5, [[3, 3], [4, 3]], 'edge', [4, 8, 0, 2], { per: 600, min: 20, open: true }),
  // Power
  k('powerplant', 'power station', 'power', 4, 4, [[5, 4]], 'out', [20, 90, 40, 9], { jobs: 6, job: 'engineer', per: 700, min: 100, tech: 'electricity', notable: true }),
  k('turbine', 'wind turbine', 'power', 4, 5, [[2, 2]], 'hill', [2, 24, 30, 4], { jobs: 0, per: 130, tech: 'turbines', notable: true }),
  k('solar', 'solar field', 'power', 5, 5, [[5, 4], [4, 4]], 'out', [2, 10, 40, 4], { jobs: 1, job: 'engineer', per: 260, tech: 'solar', open: true, notable: true }),
];
export const KIND: Record<string, Kind> = Object.fromEntries(KINDS.map((d) => [d.id, d]));

export interface Tech { id: string; name: string; cost: number; needs: string[]; era: number; line: string; /** Requires one of these buildings standing in the settlement. */ from?: string; minPop?: number }
const t = (id: string, name: string, era: number, cost: number, needs: string[], line: string, extra: Partial<Tech> = {}): Tech => ({ id, name, era, cost, needs, line, ...extra });

export const TECHS: Tech[] = [
  t('shelter', 'Shelter building', 0, 5, [], 'learned to raise walls that stand through winter'),
  t('farming', 'Farming', 0, 10, [], 'planted the first seeds on purpose'),
  t('husbandry', 'Animal keeping', 0, 16, ['farming'], 'began to keep animals'),
  t('carpentry', 'Carpentry', 0, 20, ['shelter'], 'learned to join timber', { from: 'lumber' }),
  t('barter', 'Barter', 1, 26, ['farming'], 'set fair weights for trade'),
  t('metalwork', 'Metalwork', 1, 40, ['carpentry'], 'drew metal from stone', { from: 'quarry' }),
  t('milling', 'Milling', 1, 46, ['carpentry', 'farming'], 'put the wind to work'),
  t('masonry', 'Masonry', 1, 66, ['metalwork'], 'learned to cut and lay stone', { from: 'quarry' }),
  t('sailing', 'Sailing', 1, 70, ['carpentry'], 'rigged a sail and came back safely', { from: 'fishery' }),
  t('guilds', 'Guilds', 1, 90, ['masonry', 'barter'], 'formed the first guilds', { minPop: 55 }),
  t('printing', 'Printing', 2, 170, ['guilds'], 'printed the first pages'),
  t('clockwork', 'Clockwork', 2, 210, ['guilds', 'metalwork'], 'built a clock that keeps time', { from: 'smithy' }),
  t('medicine', 'Medicine', 2, 270, ['printing'], 'began to understand illness', { from: 'school' }),
  t('steam', 'Steam power', 2, 380, ['clockwork', 'printing'], 'boiled water and made it work', { minPop: 120 }),
  t('rail', 'Railways', 3, 560, ['steam'], 'laid the first rails', { from: 'factory' }),
  t('electricity', 'Electricity', 3, 760, ['steam', 'medicine'], 'lit a room without fire', { from: 'factory' }),
  t('concrete', 'Reinforced concrete', 3, 900, ['steam'], 'poured walls taller than trees', { from: 'factory' }),
  t('motorcar', 'The motorcar', 3, 1100, ['rail', 'electricity'], 'drove a carriage with no horse', { minPop: 200 }),
  t('radio', 'Radio', 4, 1500, ['electricity'], 'sent a voice through the air'),
  t('turbines', 'Wind turbines', 4, 2200, ['radio', 'concrete'], 'caught the wind again, for light this time'),
  t('solar', 'Solar power', 4, 3400, ['turbines'], 'made power from plain daylight'),
  t('greenroofs', 'Living roofs', 4, 4300, ['solar'], 'planted the rooftops', { minPop: 260 }),
];
export const TECH: Record<string, Tech> = Object.fromEntries(TECHS.map((d) => [d.id, d]));

/** What a settlement must have achieved to enter each era. */
export const ERA_RULES: { pop: number; techs: string[]; built: string[] }[] = [
  { pop: 0, techs: [], built: [] },
  { pop: 22, techs: ['farming', 'carpentry'], built: ['field'] },
  { pop: 70, techs: ['guilds'], built: ['market'] },
  { pop: 150, techs: ['steam'], built: ['school'] },
  { pop: 250, techs: ['electricity', 'concrete'], built: ['factory'] },
  { pop: 320, techs: ['solar', 'greenroofs'], built: ['turbine'] },
];

export const TRAITS = ['curious', 'gentle', 'bold', 'cheerful', 'quiet', 'hardworking', 'dreamy', 'sociable', 'stubborn', 'green-fingered', 'musical', 'restless'] as const;
export type Trait = (typeof TRAITS)[number];
export const TRAIT_NOTES: Record<Trait, string> = {
  curious: 'Learns faster, wanders further', gentle: 'Makes friends for life', bold: 'First to join an expedition', cheerful: 'Lingers in the square',
  quiet: 'Likes the shore and the forest', hardworking: 'Up early, home late', dreamy: 'Watches the water', sociable: 'Never misses an evening out',
  stubborn: 'Stays where they were planted', 'green-fingered': 'Drawn to farms and parks', musical: 'Plays in the square', restless: 'Never one job for long',
};
