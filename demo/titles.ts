/** The invented library of the demo. None of these exist, and all of the artwork was made for this project. */
export interface Title {
	/** The name of its pictures. */
	art: string;
	kind: 'movie' | 'tv';
	title: string;
	/** Years ago. Zero is this year. */
	age: number;
	genres: string[];
	text: string;
	/** Days since it came to the library. Left out when it isn't there. */
	added?: number;
	/** The number of episodes in each season. */
	seasons: number[];
	minutes: number;
	rating: number;
	/** Days until it comes out, for what isn't out yet. */
	soon?: number;
}

const movie = (art: string, title: string, age: number, genres: string, minutes: number, rating: number, added: number | null, text: string, soon?: number): Title =>
	({ art, kind: 'movie', title, age, genres: genres.split(' '), minutes, rating, text, seasons: [], ...(added === null ? {} : { added }), ...(soon ? { soon } : {}) });
const show = (art: string, title: string, age: number, genres: string, seasons: number[], rating: number, added: number | null, text: string, soon?: number): Title =>
	({ art, kind: 'tv', title, age, genres: genres.split(' '), minutes: 44, rating, text, seasons, ...(added === null ? {} : { added }), ...(soon ? { soon } : {}) });

export const TITLES: Title[] = [
	movie('longtide', 'The Long Tide', 0, 'Drama Mystery', 118, 8.1, 1, 'A lighthouse keeper on a remote coast finds a message in a bottle, written in her own handwriting.'),
	movie('saltroad', 'Saltwater Road', 0, 'Adventure Drama', 104, 7.6, 2, 'Two sisters drive a borrowed van to the sea to keep a promise they made at ten.'),
	movie('whale', 'The Whale Choir', 0, 'Family Adventure', 96, 7.9, 3, 'A boy who doesn’t speak is the only one who hears that the whales have changed their song.'),
	movie('orchard', 'The Last Orchard', 0, 'Drama', 122, 7.4, 4, 'One tree still bears fruit, and a whole valley has an opinion about it.'),
	movie('umbrella', 'The Borrowed Umbrella', 0, 'Romance Comedy', 101, 7.2, 6, 'She only wants to give it back. It takes eleven countries.'),
	movie('robot', 'Rusty & June', 1, 'Family Sci-Fi', 93, 8.0, 8, 'A robot built for one summer turns out to have plans for the autumn.'),
	movie('bakery', 'Midnight Bakery', 1, 'Comedy', 99, 7.3, 11, 'The bread is only sold after dark, and nobody will say why.'),
	movie('train', 'Last Train to Varna', 1, 'Mystery Thriller', 113, 7.7, 14, 'Nine passengers, eight tickets and one suitcase that nobody will claim.'),
	movie('harvest', 'Harvest Moon', 1, 'Mystery', 108, 7.0, 19, 'Every autumn one house on the hill goes quiet.'),
	movie('piano', 'Moonlight Repairs', 0, 'Drama Romance', 107, 7.8, 23, 'A piano tuner who only works at night is asked to fix something that isn’t a piano.'),
	movie('north', 'North of Nowhere', 1, 'Adventure', 111, 7.5, 27, 'A postal pilot lands where no town should be.'),
	movie('papermoon', 'Paper Moons', 0, 'Family Fantasy', 88, 7.6, 32, 'A girl folds the moon out of paper, and it floats away.'),
	movie('orbit', 'Low Orbit', 0, 'Sci-Fi Comedy', 102, 7.1, 38, 'The smallest rocket in the world has one seat and two passengers.'),
	movie('penguin', 'Penguin Standard Time', 2, 'Comedy Family', 91, 7.4, 45, 'A research station gets a new clock. The penguins do not approve.'),
	movie('winter', 'Winter Garden', 1, 'Drama', 116, 7.2, 52, 'A greenhouse keeps summer alive in the middle of the snow.'),
	movie('lantern', 'Paper Lanterns', 2, 'Romance Drama', 109, 7.5, 60, 'Each lantern carries a letter that was never sent.'),
	movie('pawn', 'The Ninth Pawn', 2, 'Thriller Drama', 121, 7.9, 71, 'A chess prodigy finds one piece too many on the board, and one player too few.'),
	movie('volcano', 'The Sleeping Mountain', 3, 'Adventure', 127, 6.9, 83, 'The village has a festival for the day it wakes up. This year it does.'),
	movie('crown', 'The Paper Crown', 3, 'Fantasy Family', 98, 7.3, 95, 'The youngest page in the castle is king for a day, and the day will not end.'),
	movie('key', 'The Spare Key', 2, 'Thriller Mystery', 105, 7.6, 110, 'It fits every door in the building but her own.'),
	movie('owl', 'The Owl Who Knew', 4, 'Family Mystery', 86, 7.7, 130, 'Something is missing from the forest, and only one witness was awake.'),
	movie('racer', 'Second Gear', 3, 'Comedy Adventure', 100, 7.0, 150, 'Third place would be fine, if the car had a third gear.'),
	movie('bridge', 'The Long Way Across', 4, 'Drama', 119, 7.8, 170, 'Two men paint the same bridge from both ends for thirty years. Today they meet.'),
	movie('globe', 'A Little Snow', 5, 'Romance Family', 94, 7.1, 200, 'The town inside the snow globe would like it to stop.'),
	movie('dog', 'Good Boy, Biscuit', 4, 'Family Comedy', 89, 8.2, 230, 'He has buried something in every garden of the street. Now they are all for sale.'),
	movie('tea', 'A Strong Cup of Tea', 6, 'Comedy Drama', 97, 7.2, 260, 'Four neighbours, one kettle and a very long power cut.'),
	movie('comet', 'The Comet Club', 5, 'Sci-Fi Family', 103, 7.5, 300, 'They promised to meet again when it comes back, in seventy-one years.'),
	movie('football', 'Sunday Legends', 3, 'Comedy Drama', 106, 7.0, 340, 'The worst team in the league has never missed a match. Then it wins one.'),

	movie('carto', 'The Cartographer', 0, 'Adventure Mystery', 124, 8.0, null, 'He draws places before they exist.', 2),
	movie('deep', 'Deep Field', 0, 'Sci-Fi Drama', 131, 8.3, null, 'Two astronomers find a light that answers back.', 12),
	movie('glass', 'Glass Mountain', 0, 'Adventure Drama', 117, 7.7, null, 'A climber follows a map made by her father.', 16),
	movie('heist', 'The Quiet Heist', 0, 'Thriller Comedy', 109, 7.9, null, 'The plan only works if nobody makes a sound.'),
	movie('moon', 'Moon Janitor', 0, 'Comedy Sci-Fi', 98, 7.8, null, 'Somebody has to sweep up after the first step for mankind.'),
	movie('octopus', 'The Octopus Job', 0, 'Comedy Thriller', 95, 7.6, null, 'Eight safes, one night. They have found just the right partner.', 16),
	movie('submarine', 'Fathom Nine', 0, 'Sci-Fi Thriller', 114, 7.5, null, 'The submarine is on its way up. The knocking comes from below.', 27),
	movie('tin', 'Tin Whistle', 1, 'Drama Family', 92, 7.4, null, 'A tune travels across an island, and nobody remembers who started it.'),
	movie('harp', 'The Harp Maker', 1, 'Drama', 112, 7.8, null, 'An instrument maker takes on one last order, from someone who can’t hear.'),
	movie('harlan', 'Harlan’s Crossing', 1, 'Western Drama', 120, 7.3, null, 'The train hasn’t stopped here in years. Tonight it does.'),
	movie('hard', 'Hard Water', 1, 'Thriller', 104, 7.1, null, 'A dam, a diver and three days.'),
	movie('honey', 'Dust and Honey', 1, 'Western Romance', 110, 7.4, null, 'Two beekeepers claim the last flowering valley in the desert.'),
	movie('cat', 'Nine Lives Later', 2, 'Fantasy Comedy', 97, 7.7, null, 'She remembers all of them, and has a bone to pick with the fourth.'),
	movie('candle', 'Candle Hour', 1, 'Mystery Thriller', 99, 7.0, null, 'The lights go out at nine. Whatever is in the house waits until ten.'),
	movie('stage', 'Understudy', 2, 'Drama Thriller', 108, 7.6, null, 'She knows every line in the play, and one that isn’t in it.'),
	movie('book', 'The Overdue Book', 2, 'Mystery Comedy', 96, 7.5, null, 'It is eighty years late, and the fine has been paid every month.'),
	movie('bike', 'Uphill Both Ways', 3, 'Comedy Adventure', 94, 7.2, null, 'Grandfather always said so. Now they are going to check.'),
	movie('pizza', 'Extra Basil', 1, 'Comedy Romance', 100, 7.3, null, 'Two pizzerias, one wall between them, and a hole that keeps getting bigger.'),
	movie('ufo', 'Parking for Visitors', 2, 'Sci-Fi Comedy', 93, 7.4, null, 'They came in peace. They stay because of the ticket.', 34),
	movie('windmill', 'Windmill Season', 0, 'Romance Drama', 105, 7.5, null, 'The last miller of the valley hires a man who is afraid of the wind.', 24),
	movie('storm', 'Storm Season', 0, 'Adventure Thriller', 116, 7.6, null, 'They chase it for a living. This one turns around.', 5),

	show('kitchen', 'Kitchen Rivals', 2, 'Food Comedy', [8, 8, 8], 7.9, 1, 'Eight cooks, one stove.'),
	show('foxes', 'Little Foxes', 1, 'Family', [10, 10], 8.0, 2, 'Three foxes learn how the forest works.'),
	show('signal', 'Signal Station', 1, 'Sci-Fi Mystery', [8, 6], 8.2, 3, 'Somebody is answering.'),
	show('snail', 'Garden Detectives', 0, 'Family Mystery', [12], 7.8, 5, 'No crime is too small, and no detective either.'),
	show('ferry', 'The Night Ferry', 0, 'Mystery Drama', [6], 7.7, 9, 'The last boat always has one passenger too many.'),
	show('maple', 'Maple Street', 2, 'Drama', [10, 10, 8], 7.4, 16, 'Six houses, one street, and no secrets for long.'),
	show('radio', 'Radio Nights', 1, 'Drama Comedy', [8, 8], 7.6, 25, 'The station has eleven listeners. One of them calls every night.'),
	show('copper', 'Copper Canyon', 2, 'Western', [8, 8], 7.3, 41, 'A rider returns to a town that moved.'),
	show('circus', 'The Smallest Circus', 3, 'Family Comedy', [10], 7.5, 66, 'One tent, one clown, and a great many fleas.'),
	show('bearup', 'The Bear Upstairs', 3, 'Comedy Family', [12, 12], 8.1, 90, 'The new tenant is quiet, pays on time and sleeps all winter.'),
	show('weather', 'Weather People', 4, 'Comedy', [8, 8, 8], 7.7, 140, 'They are always wrong, and always on time.'),
	show('clock', 'Nine Past Midnight', 4, 'Mystery Thriller', [6, 6], 7.9, 210, 'Every night the same minute is missing from the tapes.'),

	show('harbour', 'Harbourmouth', 3, 'Drama Mystery', [6, 6, 6, 6], 7.8, null, 'Everyone in the harbour knows who sank the boat.'),
	show('harrow', 'Harrow Lane', 0, 'Mystery Thriller', [8], 7.9, null, 'The street lamp at number nine never goes out.'),
	show('cafe', 'Cold Case Café', 0, 'Mystery Comedy', [8, 8], 8.0, null, 'Coffee until late, and murders from before the war.', 20),
	show('nightbus', 'Night Bus', 0, 'Drama', [6], 7.7, null, 'The driver knows where everybody gets off, except one.'),
	show('campfire', 'Ghost Stories for Beginners', 0, 'Comedy Mystery', [10], 7.6, null, 'A summer camp for people who are scared of everything. The ghosts are new as well.', 34),
	show('parcel', 'The Island Post', 1, 'Comedy Drama', [8, 8, 6], 7.8, null, 'One postman, two hundred islanders and a parcel nobody wants to open.'),
	show('maze', 'Hedge Maze', 2, 'Sci-Fi Mystery', [8, 8], 7.5, null, 'It was a garden in spring. By autumn it has streets.'),
	// A series, with two others that go by nearly the same name.
	movie('robotone', 'Rusty & June: First Bolt', 4, 'Family Sci-Fi', 88, 7.6, null, 'Before the summer there was a shed, a spark and a great deal of oil.'),
	movie('robottwo', 'Rusty & June 2: Spare Parts', 0, 'Family Sci-Fi', 97, 7.8, null, 'Rusty needs a new arm. June knows somebody who knows a lighthouse.'),
	movie('robotthree', 'Rusty & June 3: The Long Winter', 0, 'Family Sci-Fi', 102, 7.9, null, 'Snow up to the antenna, and no way home but on foot.', 210),
	movie('robotbugs', 'Rusty June Bugs', 1, 'Family Comedy', 84, 6.9, null, 'A garden, a jar and a very small orchestra.'),
	show('robotshow', 'Rusty & June', 0, 'Family Comedy', [12], 7.5, null, 'Short adventures from the workshop.', 62)
];

/** The people of this world. The ones with a photo were cut from the posters. */
export const PEOPLE = ([
	['Ruth Hallam', 'Acting', 1984, 'ruth'], ['Tomas Adeyemi', 'Acting', 1977, 'tomas'], ['Ines Castell', 'Acting', 1986, 'ines'], ['Felix Marlowe', 'Acting', 1979, 'felix'], ['Lena Okoro', 'Acting', 1988, 'lena'],
	['Caleb Whitlock', 'Acting', 1951, 'caleb'], ['Oskar Varga', 'Production', 1974, 'oskar'], ['Hanne Beck', 'Directing', 1953, 'hanne'], ['Idris Santos', 'Acting', 1949, 'idris'], ['Joon Ito', 'Acting', 1990, 'joon'], ['Noor Lindqvist', 'Acting', 1992, 'noor'], ['Pavel Dunmore', 'Acting', 1985, 'pavel'],
	['Mara Ellison', 'Acting', 1981], ['Priya Nair', 'Acting', 1989], ['Wren Adeyemi', 'Acting', 2004], ['Amara Beck', 'Acting', 1995], ['Tomas Ito', 'Directing', 1968], ['Lena Varga', 'Directing', 1980], ['Felix Santos', 'Production', 1966],
	['Priya Castell', 'Acting', 1972], ['Oskar Hallam', 'Acting', 1999], ['Wren Lindqvist', 'Acting', 1983], ['Caleb Nair', 'Directing', 1976], ['Mara Whitlock', 'Production', 1970], ['Idris Marlowe', 'Acting', 1993], ['Amara Okoro', 'Acting', 1987]
] as [name: string, field: string, born: number, photo?: string][]).map(([name, field, born, photo = ''], i) => ({ id: i + 1, name, field, born, photo }));
export type Person = (typeof PEOPLE)[number];
const BIOS: Record<string, string> = {
	'Ruth Hallam': 'Ruth Hallam is an actor from a small fishing town, best known as the keeper in The Long Tide. She began on stage at sixteen, and spent ten years with a travelling theatre before her first movie. She also directed Tin Whistle, about a tune that travels across an island.\n\nShe still lives by the sea, and says that she has never found anything in a bottle.',
	'Hanne Beck': 'Hanne Beck made her first movie with a borrowed camera and eleven neighbours. Most of her stories happen near water, and at least one person in each of them can’t swim.'
};
export const bioOf = (p: Person) => BIOS[p.name] ?? '';

const PARTS = ['The keeper', 'A stranger', 'Her brother', 'The captain', 'The neighbour', 'Aunt Vera', 'The inspector', 'Little Finn', 'The mayor'];
const EPISODES = ['First Light', 'The Wrong Door', 'Salt and Smoke', 'A Quiet Word', 'Half the Map', 'The Long Table', 'Somebody Else’s Coat', 'Low Water', 'Two of a Kind', 'What the Cat Saw', 'The Back Stairs', 'Home by Dark', 'One Good Reason', 'The Guest Room', 'Loose Change', 'Before the Rain', 'Old Friends', 'The Other Key', 'Nothing to Declare', 'Last Orders'];

const of = (field: string) => PEOPLE.filter((p) => p.field === field);
const byName = (...names: string[]) => names.map((n) => PEOPLE.find((p) => p.name === n)!);
/** Who is on the poster comes first. */
const LEADS: Record<string, Person[]> = { longtide: byName('Ruth Hallam', 'Tomas Adeyemi'), umbrella: byName('Ines Castell', 'Tomas Adeyemi', 'Felix Marlowe', 'Lena Okoro'), saltroad: byName('Ruth Hallam', 'Lena Okoro') };
/** The same people every time, and different ones for each title. */
export function castOf(n: number) {
	const actors = of('Acting');
	const leads = LEADS[TITLES[n].art] ?? [];
	const others = Array.from({ length: 6 }, (_, i) => actors[(n * 5 + i * 7) % actors.length]);
	return [...new Set([...leads, ...others])].slice(0, 6).map((p, i) => ({ ...p, role: PARTS[(n + i * 2) % PARTS.length] }));
}
/** Who made it. */
export function crewOf(n: number) {
	const [directors, producers] = [of('Directing'), of('Production')];
	const director = TITLES[n].art === 'tin' ? PEOPLE[0] : TITLES[n].art === 'longtide' ? byName('Hanne Beck')[0] : directors[(n * 3 + 1) % directors.length];
	return [{ ...director, job: 'Director' }, { ...producers[n % producers.length], job: 'Producer' }];
}

export const STUDIOS = ([['Lanternfish Pictures', 'Halifax, Canada', 'lanternfish'], ['Kite Street Films', 'Porto, Portugal', 'kite'], ['Tin Roof', 'Bergen, Norway', 'tinroof'], ['Nightjar', 'Leeds, England', 'nightjar']] as const).map(([name, place, logo], i) => ({ id: i + 1, name, place, logo }));
export const NETWORKS = ([['Harbour TV', 'Halifax, Canada', 'harbourtv'], ['Channel Nine Past', 'Porto, Portugal', 'nine']] as const).map(([name, place, logo], i) => ({ id: i + 1, name, place, logo }));
export const studioOf = (n: number) => (TITLES[n].kind === 'tv' ? NETWORKS : STUDIOS)[(TITLES[n].art === 'longtide' ? 0 : n * 3) % (TITLES[n].kind === 'tv' ? NETWORKS : STUDIOS).length];
export const episodeName = (n: number, season: number, episode: number) => EPISODES[(n * 7 + season * 11 + episode * 3) % EPISODES.length];
