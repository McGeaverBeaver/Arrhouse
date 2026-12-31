/** Of the first and the last name, for whoever has no photo. */
export const initials = (name: string) => name.split(' ').filter(Boolean).map((w) => w[0]).filter((_, i, a) => i === 0 || i === a.length - 1).join('');
