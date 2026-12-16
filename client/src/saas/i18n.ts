import i18n from "@/Utils/i18n";

// Hosted mode's strings live here, not in upstream's locale files. English only; other languages fall back to it.
i18n.addResourceBundle(
	"en",
	"translation",
	{
		saas: {
			lockedType: "Not on this plan.",
			notFound: "Page not found",
			signIn: {
				button: "Sign in with Beacon",
				error: {
					title: "Beacon sign-in didn't work",
					401: "Beacon couldn't confirm your sign-in. Try again.",
					403: "Your Beacon account isn't linked to a customer yet. Ask your Beacon admin to add you, then try again.",
					409: "This email already has a separate Checkmate login. Ask your Beacon admin to link it, then try again.",
					other: "Something went wrong on our side. Try again in a moment.",
				},
			},
		},
	},
	true,
	false
);
