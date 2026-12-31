import { fail, redirect } from '@sveltejs/kit';
import { queueOf } from '#lib/rights.ts';
import { audit } from '#lib/server/db.ts';
import { text } from '#lib/server/form.ts';
import { add, filesIn, findJob, forgetActivity, nameOf, reasonOf } from '#lib/server/services/activity.ts';
import { episodesOf, works } from '#lib/server/services/arr.ts';
import { ServiceError } from '#lib/server/services/http.ts';
import { gigabytes } from '#lib/server/text.ts';
import type { Actions, PageServerLoad } from './$types';

const whole = (v: string | null) => (v && /^\d{1,9}$/.test(v) ? Number(v) : 0);

const whose = ({ user, rights }: App.Locals) => queueOf(user!.role === 'admin', rights);

export const load: PageServerLoad = async ({ url, locals }) => {
	const id = url.searchParams.get('id') ?? '';
	try {
		const job = await findJob(id, whose(locals));
		const show = job.arr === 'sonarr';
		const [choices, all] = await Promise.all([filesIn(job), works(job.arr)]);
		const guess = choices[0].work;
		const work = whole(url.searchParams.get('work')) || guess;
		const episodes = show && work ? await episodesOf(work) : [];
		return {
			problem: '', id, show, work, name: nameOf(job), reason: reasonOf(job, 'waiting'),
			works: all.map((w) => ({ id: w.id, name: w.year ? `${w.title} (${w.year})` : w.title })),
			episodes: episodes.map((e) => ({ id: String(e.id), name: `${e.seasonNumber ? `Season ${e.seasonNumber}` : 'Special'}, episode ${e.episodeNumber}${e.title ? `: ${e.title}` : ''}` })),
			files: choices.map(({ file, episodes }) => ({
				path: file.path, name: file.relativePath || file.name || file.path.split(/[\\/]/).at(-1)!, size: gigabytes(file.size ?? 0),
				// A file that holds several episodes keeps them together.
				chosen: work === guess ? episodes.join(',') : ''
			}))
		};
	} catch (error) {
		if (!(error instanceof ServiceError)) throw error;
		return { problem: error.message, id, show: true, work: 0, name: '', reason: '', works: [], episodes: [], files: [] };
	}
};

export const actions: Actions = {
	default: async ({ request, locals }) => {
		const data = await request.formData();
		const no = (message: string) => fail(400, { ok: false, message });
		const work = whole(text(data, 'work'));
		try {
			const job = await findJob(text(data, 'id'), whose(locals));
			const files = await filesIn(job);
			if (!work) return no(`Pick a ${job.arr === 'sonarr' ? 'show' : 'movie'} first.`);
			// Only files that belong to this download, and only episodes of the chosen show.
			const own = job.arr === 'sonarr' ? new Set((await episodesOf(work)).map((e) => e.id)) : new Set<number>();
			const chosen = data.getAll('episodes').map((v) => String(v).split(',').map(whole).filter((n) => own.has(n)));
			const paths = data.getAll('path').map(String);
			const choices = files.flatMap(({ file }) => {
				const episodes = chosen[paths.indexOf(file.path)] ?? [];
				return job.arr === 'radarr' || episodes.length ? [{ file, work, episodes }] : [];
			});
			if (!choices.length) return no('Pick an episode for at least one file.');
			const done = await add(job, choices);
			audit(locals.user!.name, done.log);
		} catch (error) {
			if (!(error instanceof ServiceError)) throw error;
			return no(error.message);
		}
		forgetActivity();
		redirect(303, '/activity?added=1');
	}
};
