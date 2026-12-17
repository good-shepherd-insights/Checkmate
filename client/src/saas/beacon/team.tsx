import { DataTable } from "@/Components/design-elements";
import { useState, type FormEvent, type ReactNode } from "react";
import { useTranslation } from "react-i18next";
import Button from "@mui/material/Button";
import FormControlLabel from "@mui/material/FormControlLabel";
import RadioGroup from "@mui/material/RadioGroup";
import Stack from "@mui/material/Stack";
import { LAYOUT } from "@/Utils/Theme/constants";
import { RadioInput, TextField } from "@/Components/inputs";
import { usePost } from "@/Hooks/UseApi";
import { useIsAdmin } from "@/Hooks/useIsAdmin";
import { useMembers } from "@/saas/beacon/api";
import { Card } from "@/saas/beacon/ui";

// One email field and its button: changing the alert address and inviting someone both use it
export const EmailForm = ({
	initial = "",
	label,
	onSave,
	children,
}: {
	initial?: string;
	label: string;
	onSave: (email: string) => Promise<unknown>;
	children?: ReactNode;
}) => {
	const [email, setEmail] = useState(initial);
	const [busy, setBusy] = useState(false);
	const submit = async (e: FormEvent) => {
		e.preventDefault();
		setBusy(true);
		await onSave(email.trim());
		setBusy(false);
	};
	return (
		<Stack
			component="form"
			onSubmit={submit}
			gap={LAYOUT.XS}
		>
			{children}
			<Stack
				direction={{ xs: "column", sm: "row" }}
				gap={LAYOUT.XS}
				alignItems={{ xs: "stretch", sm: "center" }}
			>
				<TextField
					type="email"
					required
					autoFocus
					value={email}
					onChange={(e) => setEmail(e.target.value)}
					placeholder={label}
					slotProps={{ htmlInput: { "aria-label": label } }}
				/>
				<Button
					type="submit"
					variant="outlined"
					disabled={busy || !email.trim()}
				>
					{label}
				</Button>
			</Stack>
		</Stack>
	);
};

/**
 * The people in the caller's organization and inviting more (admins only). A client's Settings and an agency's Team
 * page both show it; chooseRole lets the inviter make the new person an admin.
 */
export const TeamCard = ({
	title,
	chooseRole = false,
}: {
	title: string;
	chooseRole?: boolean;
}) => {
	const { t } = useTranslation();
	const isAdmin = useIsAdmin();
	const { data: members, refetch } = useMembers();
	const { post } = usePost();
	const [inviting, setInviting] = useState(false);
	const [admin, setAdmin] = useState(false);
	const [firstName, setFirstName] = useState("");
	const [lastName, setLastName] = useState("");
	const invite = async (email: string) => {
		const person = { email, firstName: firstName.trim(), lastName: lastName.trim() };
		if (await post("/saas/team/members", { ...person, admin })) {
			setInviting(false);
			setAdmin(false);
			setFirstName("");
			setLastName("");
			refetch();
		}
	};
	return (
		<Card
			scroll
			title={title}
			aside={
				isAdmin && (
					<Button
						variant="outlined"
						onClick={() => setInviting(!inviting)}
					>
						{t("saas.beacon.settings.invite")}
					</Button>
				)
			}
		>
			{inviting && (
				<EmailForm
					label={t("saas.beacon.settings.sendInvite")}
					onSave={invite}
				>
					<Stack
						direction={{ xs: "column", sm: "row" }}
						gap={LAYOUT.XS}
					>
						<TextField
							required
							value={firstName}
							onChange={(e) => setFirstName(e.target.value)}
							placeholder={t("common.form.name.option.firstName.label")}
							slotProps={{
								htmlInput: { "aria-label": t("common.form.name.option.firstName.label") },
							}}
						/>
						<TextField
							required
							value={lastName}
							onChange={(e) => setLastName(e.target.value)}
							placeholder={t("common.form.name.option.lastName.label")}
							slotProps={{
								htmlInput: { "aria-label": t("common.form.name.option.lastName.label") },
							}}
						/>
					</Stack>
					{chooseRole && (
						<RadioGroup
							row
							value={admin ? "admin" : "member"}
							onChange={(e) => setAdmin(e.target.value === "admin")}
						>
							{(["member", "admin"] as const).map((role) => (
								<FormControlLabel
									key={role}
									value={role}
									control={<RadioInput />}
									label={t(`saas.beacon.team.${role}Role`)}
								/>
							))}
						</RadioGroup>
					)}
				</EmailForm>
			)}
			<DataTable
				data={(members ?? []).map((m) => ({ ...m, id: m.userId }))}
				headers={[
					{
						id: "name",
						content: t("saas.beacon.settings.name"),
						render: (m) => m.name,
					},
					{
						align: "left",
						id: "email",
						content: t("saas.beacon.settings.email"),
						render: (m) => m.email,
					},
					{
						align: "left",
						id: "role",
						content: t("saas.beacon.settings.role"),
						render: (m) => t(`saas.beacon.settings.${m.admin ? "admin" : "member"}`),
					},
				]}
			/>
		</Card>
	);
};
