import type { ReactNode } from "react";
import Box from "@mui/material/Box";
import { LAYOUT } from "@/Utils/Theme/constants";
import { AgencyBar } from "@/saas/beacon/AgencyBar";
import { monitoringNav } from "@/saas/beacon/navItems";
import { Frame } from "@/saas/beacon/Shell";
import "@/saas/beacon/i18n";

// Checkmate's monitoring screens on a phone in hosted mode (RootLayout): the agency's bar on top, a tab bar below
export const MonitoringPhone = ({ children }: { children: ReactNode }) => (
	<Frame
		top={<AgencyBar />}
		nav={monitoringNav}
	>
		<Box
			flex={1}
			p={LAYOUT.SM}
		>
			{children}
		</Box>
	</Frame>
);
