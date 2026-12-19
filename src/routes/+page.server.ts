import { installLink, list } from '$lib/server/shelf';
import type { PageServerLoad } from './$types';

export const load: PageServerLoad = async ({ platform, url, setHeaders }) => {
	setHeaders({ 'cache-control': 'private, no-store' });
	const entries = await list(platform!.env.BUILDS);
	return {
		builds: entries.map((e) => ({ ...e, token: undefined, install: installLink(e, url.origin) }))
	};
};
