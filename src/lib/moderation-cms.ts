type ContentKind = "article" | "work";

export function getModerationContentConfig(kind: ContentKind) {
	const service = process.env.MICROCMS_SERVICE_ID;
	const key = process.env.MICROCMS_MODERATION_API_KEY;
	const endpoint =
		kind === "article"
			? process.env.MICROCMS_ARTICLE_ENDPOINT
			: process.env.MICROCMS_WORK_ENDPOINT;
	if (
		!key ||
		!service ||
		!endpoint ||
		!/^[a-z0-9][a-z0-9-]{0,62}$/.test(service) ||
		!/^[a-z0-9][a-z0-9_-]{0,63}$/.test(endpoint)
	) return null;
	return { url: `https://${service}.microcms.io/api/v1/${endpoint}`, key };
}

export async function requestModerationContent(
	config: NonNullable<ReturnType<typeof getModerationContentConfig>>,
	id: string,
	method: "GET" | "DELETE",
) {
	const url = new URL(`${config.url}/${encodeURIComponent(id)}`);
	if (method === "GET") url.searchParams.set("fields", "id,title,updatedAt");
	return fetch(url, {
		method,
		headers: { "X-MICROCMS-API-KEY": config.key },
		cache: "no-store",
		redirect: "error",
		signal: AbortSignal.timeout(10_000),
	});
}
