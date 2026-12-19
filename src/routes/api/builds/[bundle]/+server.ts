import { error } from '@sveltejs/kit';
import { withdraw } from '$lib/server/shelf';
import type { RequestHandler } from './$types';

export const DELETE: RequestHandler = async ({ params, platform }) => {
	try {
		await withdraw(platform!.env.BUILDS, params.bundle);
	} catch {
		error(400, 'invalid bundle identifier');
	}
	return new Response(null, { status: 204 });
};
