import type { ReactNode } from "react";
import Box from "@mui/material/Box";
import { useTheme } from "@mui/material/styles";
import { LAYOUT } from "@/Utils/Theme/constants";
import { useMe } from "@/saas/beacon/api";
import { AgencyBar } from "@/saas/beacon/AgencyBar";
import { Nav } from "@/saas/beacon/Nav";
import { monitoringNav } from "@/saas/beacon/navItems";
import "@/saas/beacon/i18n";

// Checkmate's monitoring screens on a phone in hosted mode (RootLayout): the agency's bar on top, a tab bar below
export const MonitoringPhone = ({ children }: { children: ReactNode }) => {
	const theme = useTheme();
	const me = useMe().data;
	return (
		<Box
			minHeight="100vh"
			display="flex"
			flexDirection="column"
			bgcolor={theme.palette.background.default}
		>
			{me?.client && (
				<Box
					position="sticky"
					top={0}
					zIndex={theme.zIndex.appBar}
				>
					<AgencyBar
						client={me.client.name ?? ""}
						agency={me.name ?? ""}
						home={me.homeTeamId}
					/>
				</Box>
			)}
			<Box
				flex={1}
				p={LAYOUT.SM}
			>
				{children}
			</Box>
			<Nav
				items={monitoringNav}
				phone
			/>
		</Box>
	);
};
