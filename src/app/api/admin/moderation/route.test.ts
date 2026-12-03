import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
	getPortalAccess: vi.fn(),
	getUser: vi.fn(),
	banUser: vi.fn(),
}));

vi.mock("~/lib/portal-access", () => ({ getPortalAccess: mocks.getPortalAccess }));
vi.mock("@clerk/nextjs/server", () => ({
	clerkClient: async () => ({
		users: { getUser: mocks.getUser, banUser: mocks.banUser },
	}),
}));

import { POST } from "./route";

const targetId = "user_sampleMember";
const revision = "2026-01-01T00:00:00Z";
const body = { kind: "account", id: targetId, operation: "apply", confirmedId: targetId };
const target = {
	id: targetId,
	banned: false,
	primaryEmailAddressId: "email_1",
	emailAddresses: [{
		id: "email_1",
		emailAddress: "member@school.example",
		verification: { status: "verified" },
	}],
	publicMetadata: { role: "editor" },
};

function submit(payload: object = body, origin = "http://localhost:3100") {
	return POST(new Request("http://localhost:3100/api/admin/moderation", {
		method: "POST",
		headers: { origin, "content-type": "application/json" },
		body: JSON.stringify(payload),
	}));
}

beforeEach(() => {
	vi.resetAllMocks();
	vi.stubEnv("CLERK_SECRET_KEY", "sk_test_unit");
	vi.stubEnv("NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY", "pk_test_unit");
	vi.stubEnv("ALLOWED_EMAIL_DOMAINS", "school.example");
	vi.stubEnv("MICROCMS_SERVICE_ID", "sample");
	vi.stubEnv("MICROCMS_MODERATION_API_KEY", "unit-key");
	vi.stubEnv("MICROCMS_ARTICLE_ENDPOINT", "articles");
	vi.stubEnv("MICROCMS_WORK_ENDPOINT", "works");
	mocks.getUser.mockResolvedValue(target);
	mocks.getPortalAccess.mockResolvedValue({
		authenticated: true,
		userId: "user_admin",
		authorization: { allowed: true, role: "admin" },
	});
});

afterEach(() => {
	vi.unstubAllEnvs();
	vi.unstubAllGlobals();
});

describe("admin moderation", () => {
	it.each([
		{ authenticated: false },
		{ authenticated: true, authorization: { allowed: false, reason: "banned" } },
		{ authenticated: true, authorization: { allowed: false, reason: "invite_required" } },
		{ authenticated: true, authorization: { allowed: true, role: "editor" } },
	])("rejects requests without verified admin access", async (access) => {
		mocks.getPortalAccess.mockResolvedValue(access);
		expect((await submit()).status).toBe(403);
		expect(mocks.getUser).not.toHaveBeenCalled();
		expect(mocks.banUser).not.toHaveBeenCalled();
	});

	it("rejects requests from another origin before calling Clerk", async () => {
		expect((await submit(body, "https://example.invalid")).status).toBe(403);
		expect(mocks.getPortalAccess).not.toHaveBeenCalled();
	});

	it("allows the admin to preview and BAN a member", async () => {
		const preview = await submit({ ...body, operation: "preview" });
		expect(await preview.json()).toEqual({ ok: true, label: "member@school.example", banned: false });
		expect(mocks.banUser).not.toHaveBeenCalled();
		expect((await submit()).status).toBe(200);
		expect(mocks.banUser).toHaveBeenCalledWith(targetId);
	});

	it("blocks self-BAN, administrator BAN and unconfirmed BAN", async () => {
		expect((await submit({ ...body, id: "user_admin", confirmedId: "user_admin" })).status).toBe(403);
		expect((await submit({ ...body, confirmedId: undefined })).status).toBe(400);
		mocks.getUser.mockResolvedValue({ ...target, publicMetadata: { role: "ADMIN" } });
		expect((await submit()).status).toBe(403);
		expect(mocks.banUser).not.toHaveBeenCalled();
	});

	it.each([["article", "articles"], ["work", "works"]])(
		"deletes confirmed content from the configured %s endpoint",
		async (kind, endpoint) => {
			const request = vi.fn()
				.mockResolvedValueOnce(Response.json({ id: "post-42", title: "対象", updatedAt: revision }))
				.mockResolvedValueOnce(new Response(null, { status: 202 }));
			vi.stubGlobal("fetch", request);
			const response = await submit({ kind, id: "post-42", operation: "apply", confirmedId: "post-42", revision });
			expect(response.status).toBe(202);
			expect(request).toHaveBeenNthCalledWith(2, new URL(`https://sample.microcms.io/api/v1/${endpoint}/post-42`),
				expect.objectContaining({ method: "DELETE", redirect: "error" }));
		},
	);

	it("leaves a changed post untouched", async () => {
		const request = vi.fn().mockResolvedValueOnce(Response.json({ id: "post-42", title: "対象", updatedAt: revision }));
		vi.stubGlobal("fetch", request);
		const response = await submit({ kind: "article", id: "post-42", operation: "apply", confirmedId: "post-42", revision: "older" });
		expect(response.status).toBe(409);
		expect(request).toHaveBeenCalledTimes(1);
	});
});
