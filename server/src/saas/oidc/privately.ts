// A provider that is not on the internet: a server-side call to its public URL goes to its private address instead, and the
// standard X-Forwarded-Host/-Proto headers name the public origin, so it answers as itself (Zitadel picks its instance by them).
// Without a private address, or for any other origin, the call is unchanged.
export const privately = (publicUrl: string, privateUrl: string | undefined) => {
	const { origin, host, protocol } = new URL(publicUrl);
	const forwarded = { "x-forwarded-host": host, "x-forwarded-proto": protocol.slice(0, -1) };
	const base = privateUrl?.replace(/\/$/, "");
	return (url: string): { url: string; headers: Record<string, string> } =>
		base && url.startsWith(`${origin}/`) ? { url: base + url.slice(origin.length), headers: forwarded } : { url, headers: {} };
};
