/** Where the player comes from. The first keeps no cookies until somebody plays something, the second is for a proxy that only allows that one. */
export const PLAYERS = ['https://www.youtube-nocookie.com', 'https://www.youtube.com'] as const;

/** YouTube's own search, for a title without a trailer. */
export const findTrailer = (title: string, year: string | number) => `https://www.youtube.com/results?search_query=${encodeURIComponent([title, year, 'trailer'].filter(Boolean).join(' '))}`;
