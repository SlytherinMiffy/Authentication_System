"use client";

import { Alert, Box, Button, Flex, FormControl, Input, Text } from "@yamada-ui/react";
import { useRef, useState } from "react";

const kinds = [
	{ id: "article", label: "記事" },
	{ id: "work", label: "成果物" },
	{ id: "account", label: "アカウント" },
] as const;

type Kind = (typeof kinds)[number]["id"];
type Preview = { label: string; revision?: string; banned?: boolean };

export default function ModerationForm() {
	const [kind, setKind] = useState<Kind>("article");
	const [id, setId] = useState("");
	const [preview, setPreview] = useState<Preview | null>(null);
	const [pending, setPending] = useState(false);
	const [notice, setNotice] = useState<{ message: string; error: boolean } | null>(null);
	const locked = useRef(false);
	const account = kind === "account";
	const targetId = id.trim();

	async function submit(apply = false) {
		if (locked.current || !targetId || (apply && (!preview || preview.banned))) return;
		locked.current = true;
		setPending(true);
		setNotice(null);
		setPreview(null);

		try {
			const response = await fetch("/api/admin/moderation", {
				method: "POST",
				headers: { "Content-Type": "application/json" },
				body: JSON.stringify({
					kind,
					id: targetId,
					operation: apply ? "apply" : "preview",
					confirmedId: apply ? targetId : undefined,
					revision: apply ? preview?.revision : undefined,
				}),
			});
			const result = await response.json();
			if (!response.ok || result.ok !== true) {
				setNotice({
					message: result.message ?? "操作できませんでした。ログインと管理者権限を確認してください。",
					error: true,
				});
				return;
			}
			if (apply) {
				setId("");
				setNotice({ message: account ? "アカウントをBANしました。" : "削除を受け付けました。", error: false });
			} else {
				setPreview({ label: result.label, revision: result.revision, banned: result.banned });
			}
		} catch {
			setNotice({ message: "処理結果を確認できませんでした。対象の状態を再確認してください。", error: true });
		} finally {
			locked.current = false;
			setPending(false);
		}
	}

	return (
		<form onSubmit={(event) => { event.preventDefault(); void submit(); }}>
			<Flex direction="column" gap="4" mt="5">
				<Flex gap="2" flexWrap="wrap" role="group" aria-label="管理対象の種類">
					{kinds.map(({ id: option, label }) => (
						<Button
							key={option}
							type="button"
							variant={kind === option ? "solid" : "outline"}
							isDisabled={pending}
							aria-pressed={kind === option}
							onClick={() => {
								setKind(option);
								setId("");
								setPreview(null);
								setNotice(null);
							}}
						>
							{label}
						</Button>
					))}
				</Flex>
				<FormControl
					label={account ? "ClerkのユーザーID" : "microCMSのコンテンツID"}
					helperMessage={account ? "Clerk DashboardのUsersで確認できます。" : "microCMSのコンテンツ詳細で確認できます。"}
				>
					<Input
						value={id}
						maxLength={128}
						autoComplete="off"
						isDisabled={pending}
						onChange={(event) => {
							setId(event.target.value);
							setPreview(null);
							setNotice(null);
						}}
					/>
				</FormControl>
				<Button alignSelf="start" type="submit" isDisabled={pending || !targetId}>
					対象を確認
				</Button>
				{preview && (
					<Box border="1px solid" borderColor="gray.200" bgColor="gray.50" p="5" aria-live="polite">
						<Text fontWeight="bold" overflowWrap="anywhere">{preview.label}</Text>
						<Text mt="2" color="gray.700">
							{preview.banned
								? "このアカウントはすでにBANされています。"
								: account
									? "BANするとセッションが失効し、このアカウントで再ログインできなくなります。"
									: "この操作は投稿を完全に削除します。タイトルとIDを確認してください。"}
						</Text>
						{!preview.banned && (
							<Button mt="4" type="button" colorScheme="red" onClick={() => void submit(true)}>
								{account ? "このアカウントをBAN" : "この投稿を完全削除"}
							</Button>
						)}
					</Box>
				)}
				{notice && <Alert status={notice.error ? "error" : "success"}>{notice.message}</Alert>}
			</Flex>
		</form>
	);
}
