import { clerkClient } from "@clerk/nextjs/server";
import { NextResponse } from "next/server";
import { getAuthConfig, isClerkConfigured } from "~/lib/auth-config";
import { authFailure, isSameOrigin } from "~/lib/auth-failure";
import { checkSchoolIdentity, readPortalRole } from "~/lib/authorization";
import {
	getModerationContentConfig,
	requestModerationContent,
} from "~/lib/moderation-cms";
import { getPortalAccess } from "~/lib/portal-access";

export const runtime = "nodejs";

function json(body: object, status = 200) {
	return NextResponse.json(body, {
		status,
		headers: { "Cache-Control": "no-store" },
	});
}

function failed(status: number, message: string) {
	return json({ ok: false, message }, status);
}

async function readInput(request: Request) {
	try {
		if (request.headers.get("content-type")?.split(";")[0] !== "application/json")
			return null;
		const body: unknown = await request.json();
		if (!body || typeof body !== "object") return null;
		const { kind, id, operation, confirmedId, revision } = body as Record<string, unknown>;
		if (
			(kind !== "article" && kind !== "work" && kind !== "account") ||
			(operation !== "preview" && operation !== "apply") ||
			typeof id !== "string" ||
			!/^[a-zA-Z0-9_-]{1,128}$/.test(id) ||
			(kind === "account" && !/^user_[a-zA-Z0-9]+$/.test(id)) ||
			(operation === "apply" && confirmedId !== id) ||
			(kind !== "account" && operation === "apply" &&
				(typeof revision !== "string" || revision.length > 64))
		) return null;
		return { kind, id, operation, revision } as const;
	} catch {
		return null;
	}
}

export async function POST(request: Request) {
	if (!isSameOrigin(request) || !isClerkConfigured()) return authFailure();

	try {
		const access = await getPortalAccess();
		if (!access.authenticated || !access.authorization.allowed ||
			access.authorization.role !== "admin") return authFailure();

		const input = await readInput(request);
		if (!input) return failed(400, "対象IDと確認内容を確認してください。");
		const { id, kind, operation } = input;

		if (kind === "account") {
			if (id === access.userId) return authFailure();
			const client = await clerkClient();
			const target = await client.users.getUser(id);
			const identity = checkSchoolIdentity(target, getAuthConfig().allowedEmailDomains);
			if (target.id !== id || readPortalRole(target.publicMetadata) !== "editor" || !identity.valid)
				return failed(403, "BANできるのは一般メンバーのアカウントです。");
			if (operation === "preview")
				return json({ ok: true, label: identity.email, banned: target.banned });
			if (!target.banned) await client.users.banUser(id);
			return json({ ok: true });
		}

		const config = getModerationContentConfig(kind);
		if (!config) return failed(503, "この種類の投稿は削除の接続設定が必要です。");
		const detail = await requestModerationContent(config, id, "GET");
		if (detail.status === 404) return failed(404, "対象の投稿が見つかりません。");
		if (!detail.ok) return failed(502, "投稿情報を確認できませんでした。");
		const item = (await detail.json()) as { id?: unknown; title?: unknown; updatedAt?: unknown };
		if (item.id !== id || typeof item.title !== "string" || typeof item.updatedAt !== "string")
			return failed(502, "投稿情報を確認できませんでした。");

		if (operation === "preview")
			return json({ ok: true, label: item.title, revision: item.updatedAt });
		if (input.revision !== item.updatedAt)
			return failed(409, "投稿が更新されました。対象をもう一度確認してください。");
		const deletion = await requestModerationContent(config, id, "DELETE");
		if (deletion.status !== 202) return failed(502, "削除を確認できませんでした。");
		return json({ ok: true }, 202);
	} catch {
		return failed(502, "処理を確認できませんでした。対象の状態を確認してから再試行してください。");
	}
}
