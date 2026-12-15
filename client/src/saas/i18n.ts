import i18n from "@/Utils/i18n";

// Hosted mode's strings live here, not in upstream's locale files. English only; other languages fall back to it.
i18n.addResourceBundle(
	"en",
	"translation",
	{
		saas: {
			signIn: {
				button: "Sign in with Beacon",
				or: "or use your email",
				signingIn: "Signing you in…",
				error: {
					title: "Beacon sign-in didn't work",
					401: "Beacon couldn't confirm your sign-in. Try again.",
					403: "Your Beacon account isn't linked to a customer yet. Ask your Beacon admin to add you, then try again.",
					409: "This email already signs in with a password here. Use your email and password below.",
					other: "Something went wrong on our side. Try again in a moment.",
				},
			},
		},
	},
	true,
	false
);
