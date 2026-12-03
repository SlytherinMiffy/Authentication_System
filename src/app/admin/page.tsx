import { IconShieldLock } from "@tabler/icons-react";
import { Box, Flex, Heading } from "@yamada-ui/react";
import type { Metadata } from "next";
import { redirect } from "next/navigation";
import RoleBadge from "~/components/auth/RoleBadge";
import Section from "~/components/layout/Section";
import ModerationForm from "~/components/portal/ModerationForm";
import { isClerkConfigured } from "~/lib/auth-config";
import { getPortalAccess } from "~/lib/portal-access";

export const metadata: Metadata = { title: "管理者ページ" };
export const dynamic = "force-dynamic";

export default async function AdminPage() {
	if (!isClerkConfigured()) redirect("/setup");
	const access = await getPortalAccess();
	if (!access.authenticated) redirect("/sign-in?redirect_url=/admin");
	if (!access.authorization.allowed) {
		if (access.authorization.reason === "invite_required") redirect("/join");
		redirect("/access-denied");
	}
	if (access.authorization.role !== "admin")
		redirect("/access-denied");

	return (
		<Flex direction="column" w="full">
			<Flex w="full" justify="center" bgGradient="blue" color="white">
				<Box w="full" maxW="4xl" p={{ base: "16 8", sm: "12 5" }}>
					<RoleBadge permission="admin" />
					<Heading as="h1" size="2xl" mt="6">
						管理者ページ
					</Heading>
				</Box>
			</Flex>
			<Section>
				<IconShieldLock size={36} color="#0E416B" />
				<Heading as="h2" size="lg" mt="5">
					投稿・アカウント管理
				</Heading>
				<ModerationForm />
			</Section>
		</Flex>
	);
}
