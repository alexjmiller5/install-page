import { error, json } from '@sveltejs/kit';
import { installLink, publish } from '$lib/server/shelf';
import type { RequestHandler } from './$types';

/** Upload an .ipa. Cloudflare Access (a per-caller service token) gates this before the Worker runs. */
export const POST: RequestHandler = async ({ request, platform, url }) => {
	const h = request.headers;
	const expires = h.get('x-expires');
	if (!request.body || !h.get('content-length')) error(411, 'a sized .ipa body is required');
	try {
		const entry = await publish(
			platform!.env.BUILDS,
			{
				bundle: h.get('x-bundle') ?? '',
				version: h.get('x-version') ?? '',
				build: h.get('x-build') ?? '',
				title: decodeURIComponent(h.get('x-title') ?? ''),
				expires: expires ? Date.parse(expires) : undefined
			},
			request.body
		);
		return json(
			{ ...entry, page: `${url.origin}/`, install: installLink(entry, url.origin) },
			{ status: 201 }
		);
	} catch (e) {
		if (e instanceof RangeError) error(400, e.message);
		throw e;
	}
};
