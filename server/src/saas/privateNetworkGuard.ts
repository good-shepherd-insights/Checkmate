import { AsyncLocalStorage } from "node:async_hooks";
import dgram from "node:dgram";
import dns from "node:dns";
import http from "node:http";
import net from "node:net";
import type { Monitor, MonitorType } from "@/domain/monitors/monitor.type.js";
import type { IProviderRegistry } from "@/service/networkProviders/providerRegistry.js";
import { NETWORK_ERROR, type CheckContext, type MonitorPayloadMap, type MonitorStatusResponse } from "@/types/network.js";

/**
 * Customers' checks and alerts may only reach the public internet, never this host's own network: its loopback
 * services, the LAN, Docker's bridges and socket, Tailscale, cloud metadata. Set only around a check or an alert, so
 * the server's own connections (database, Redis, Zitadel) never run under it. The address is checked when the
 * connection is made, after DNS, so a name that resolves to a private address, or a redirect to one, is refused too.
 */
const customerOutbound = new AsyncLocalStorage<true>();

// IPv4: this network, RFC 1918, CGNAT and Tailscale, loopback, link-local and metadata, IETF, benchmarking, multicast, reserved.
// IPv6: unspecified, loopback, NAT64, ULA and Tailscale, link-local, multicast (BlockList checks IPv4-mapped ones against the IPv4 rules)
const PRIVATE_V4 = ["0.0.0.0/8", "10.0.0.0/8", "100.64.0.0/10", "127.0.0.0/8", "169.254.0.0/16", "172.16.0.0/12", "192.0.0.0/24", "192.168.0.0/16"];
const PRIVATE_V4_RESERVED = ["198.18.0.0/15", "224.0.0.0/4", "240.0.0.0/4"];
const PRIVATE_V6 = ["::/128", "::1/128", "64:ff9b::/96", "fc00::/7", "fe80::/10", "ff00::/8"];
const PRIVATE = new net.BlockList();
for (const subnet of [...PRIVATE_V4, ...PRIVATE_V4_RESERVED, ...PRIVATE_V6]) {
	const [address = "", prefix] = subnet.split("/");
	PRIVATE.addSubnet(address, Number(prefix), net.isIPv6(address) ? "ipv6" : "ipv4");
}

const isPrivate = (ip: string) => PRIVATE.check(ip, net.isIPv6(ip) ? "ipv6" : "ipv4");
const refusal = (target: string) => new Error(`${target} is on a private network. Beacon only checks public addresses.`);

type LookupCallback = (error: Error | null, address?: string | dns.LookupAddress[], family?: number) => void;

// dns.lookup, refusing a name when any address it resolves to is private (the connection may pick any of them)
const guardedLookup =
	(inner: typeof dns.lookup = dns.lookup) =>
	(hostname: string, options: unknown, callback?: LookupCallback) => {
		const done = (typeof options === "function" ? options : callback) as LookupCallback;
		const lookupOptions = (typeof options === "function" ? {} : options) as dns.LookupOptions;
		inner(hostname, lookupOptions, ((error: Error | null, address: string | dns.LookupAddress[], family?: number) => {
			if (error) return done(error);
			const addresses = Array.isArray(address) ? address.map((entry) => entry.address) : [address];
			return addresses.some(isPrivate) ? done(refusal(hostname)) : done(null, address, family);
		}) as never);
	};
const resolvePublic = (hostname: string) =>
	new Promise<string>((resolve, reject) => guardedLookup()(hostname, {}, (error, address) => (error ? reject(error) : resolve(String(address)))));

let installed = false;
// Every TCP and TLS connection (http, got and its redirects, ws, gRPC, Docker, proxies), every reused HTTP connection and
// every UDP send (game servers)
const install = () => {
	if (installed) return;
	installed = true;
	for (const ip of [
		"127.0.0.1",
		"10.1.2.3",
		"100.100.100.100",
		"169.254.169.254",
		"172.17.0.1",
		"192.168.81.1",
		"::1",
		"fd7a::1",
		"::ffff:127.0.0.1",
	])
		if (!isPrivate(ip)) throw new Error(`Private network guard: ${ip} is not refused`);
	if (isPrivate("1.1.1.1") || isPrivate("2606:4700::1111")) throw new Error("Private network guard: a public address is refused");

	const connect = net.Socket.prototype.connect as (this: net.Socket, ...args: unknown[]) => net.Socket;
	net.Socket.prototype.connect = function (this: net.Socket, ...args: unknown[]) {
		if (!customerOutbound.getStore()) return connect.apply(this, args);
		// net.connect hands over its parsed [options, callback]; a direct call passes (options), (port, host) or (path)
		const [first, ...rest] = (Array.isArray(args[0]) ? args[0] : args) as unknown[];
		const callback = [...rest].reverse().find((arg) => typeof arg === "function");
		const options = (
			typeof first === "object" && first !== null
				? first
				: Number.isInteger(Number(first))
					? { port: Number(first), host: typeof rest[0] === "string" ? rest[0] : "localhost" }
					: { path: String(first) }
		) as net.TcpNetConnectOpts & { path?: string; lookup?: typeof dns.lookup };
		const host = options.path ? "A local socket" : (options.host ?? "localhost");
		// refused, it fails as a failed DNS lookup does, so every client reports the plain message the usual way
		const refuse = (_name: string, _options: unknown, done: LookupCallback) => setImmediate(done, refusal(host));
		if (options.path || (net.isIP(host) && isPrivate(host)))
			return connect.call(this, { port: 1, host: "refused.invalid", lookup: refuse }, callback);
		return connect.call(this, { ...options, lookup: guardedLookup(options.lookup) }, callback);
	};

	// A kept-alive socket, opened earlier outside the guard, is reused without connecting: check where it goes first
	const request = http.ClientRequest.prototype as unknown as { onSocket: (socket: net.Socket, error?: Error) => void };
	const onSocket = request.onSocket;
	request.onSocket = function (this: http.ClientRequest, socket: net.Socket, error?: Error) {
		const address = customerOutbound.getStore() && !error ? socket?.remoteAddress : undefined;
		return onSocket.call(this, socket, address && isPrivate(address) ? refusal(address) : error);
	};

	const send = dgram.Socket.prototype.send;
	dgram.Socket.prototype.send = function (this: dgram.Socket, ...args: unknown[]) {
		if (!customerOutbound.getStore()) return send.apply(this, args as never);
		const callback = args.at(-1);
		const fail = (error: Error) => (typeof callback === "function" ? process.nextTick(callback, error) : this.emit("error", error));
		// send(message, [offset, length,] port, address, callback): the address is the first string after the message
		const at = args.findIndex((arg, i) => i > 0 && typeof arg === "string");
		const host = at === -1 ? "localhost" : (args[at] as string);
		if (at === -1 || (net.isIP(host) && isPrivate(host))) return void fail(refusal(host));
		if (net.isIP(host)) return send.apply(this, args as never);
		resolvePublic(host).then((ip) => send.apply(this, args.with(at, ip) as never), fail);
	} as typeof dgram.Socket.prototype.send;
};

const down = (monitor: Monitor, message: string) =>
	({ monitorId: monitor.id, teamId: monitor.teamId, type: monitor.type, status: false, code: NETWORK_ERROR, message }) as MonitorStatusResponse;

// The host in a monitor's address: "https://host/path", "host:port", "[v6]:port" or a bare address
const hostOf = (value: string) => {
	const bare = value.replace(/^[a-z]+:\/\//i, "").replace(/[/?#].*$/, "");
	return /^\[([^\]]+)\]/.exec(bare)?.[1] ?? (net.isIPv6(bare) ? bare : bare.replace(/:\d*$/, ""));
};

/**
 * Every check runs under the guard. Two kinds don't open their own sockets and are checked first: ping (a
 * subprocess, so it gets the checked address, never the name) and DNS (its server is an address of the customer's).
 */
export const guardProbes = (registry: IProviderRegistry): IProviderRegistry => {
	install();
	return {
		probe: <T extends MonitorType>(monitor: Monitor & { type: T }, ctx?: CheckContext) =>
			customerOutbound.run(true, async () => {
				try {
					if (monitor.type === "ping" && monitor.url) return await registry.probe({ ...monitor, url: await resolvePublic(hostOf(monitor.url)) }, ctx);
					const server = monitor.type === "dns" && monitor.dnsServer ? hostOf(monitor.dnsServer) : null;
					if (server && (!net.isIP(server) || isPrivate(server))) throw refusal(server);
				} catch (error) {
					return down(monitor, error instanceof Error ? error.message : String(error)) as MonitorStatusResponse<MonitorPayloadMap[T]>;
				}
				return registry.probe(monitor, ctx);
			}),
	};
};

// Every alert runs under the guard but email, which goes through the operator's own mail server
export const guardNotifiers = <T extends Record<string, object>>(providers: T): T => {
	install();
	const guard = (provider: object) =>
		new Proxy(provider, {
			get: (target, key, receiver) => {
				const value: unknown = Reflect.get(target, key, receiver);
				return typeof value === "function" ? (...args: unknown[]) => customerOutbound.run(true, () => value.apply(target, args)) : value;
			},
		});
	return Object.fromEntries(Object.entries(providers).map(([type, provider]) => [type, type === "email" ? provider : guard(provider)])) as T;
};
