import { useState } from "react";
import { useTranslation } from "react-i18next";
import Button from "@mui/material/Button";
import { usePost } from "@/Hooks/UseApi";
import { Dialog } from "@/Components/inputs";
import { siteApi } from "@/saas/beacon/api";

/**
 * Having Beacon fetch a website's pages fresh (admins only): some pages, every sitemap page, or the whole cache
 * cleared. Pages and Site tools both use it; buttons are the two whole-site ones, for a page header.
 */
export const useCacheActions = (hostname: string, onDone?: () => void) => {
	const { t } = useTranslation();
	const { post } = usePost();
	const [busy, setBusy] = useState(false);
	const [confirming, setConfirming] = useState(false); // clearing is the whole site at once, so it is asked first
	const base = siteApi(hostname);
	const act = async (path: string, body: object = {}) => {
		setBusy(true);
		const res = await post(path, body);
		setBusy(false);
		onDone?.();
		return res; // null: it failed, and usePost already said so
	};
	const refresh = (paths?: string[]) => act(`${base}/recache`, paths ? { paths } : {});
	const buttons = (
		<>
			<Button
				variant="outlined"
				disabled={busy}
				onClick={() => setConfirming(true)}
			>
				{t("saas.beacon.pages.clearCache")}
			</Button>
			<Dialog
				open={confirming}
				title={t("saas.beacon.pages.clearCacheTitle", { hostname })}
				content={t("saas.beacon.pages.clearCacheBody")}
				confirmText={t("saas.beacon.pages.clearCache")}
				confirmColor="error"
				onConfirm={async () => {
					await act(`${base}/purge`);
					setConfirming(false);
				}}
				onCancel={() => setConfirming(false)}
				loading={busy}
			/>
			<Button
				variant="contained"
				disabled={busy}
				onClick={() => refresh()}
			>
				{t("saas.beacon.pages.refreshAll")}
			</Button>
		</>
	);
	return { busy, refresh, buttons };
};
