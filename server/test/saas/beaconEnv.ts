// Import first (ES imports run before the importing file's body): stand-ins for Beacon, connect and Zitadel, on this machine
import "./enableSaas.ts";

export const STUB_PORT = 47_311;
Object.assign(process.env, {
	BEACON_API_URL: `http://127.0.0.1:${STUB_PORT}/beacon`,
	BEACON_API_TOKEN: "beacon-test-token",
	CONNECT_API_URL: `http://127.0.0.1:${STUB_PORT}/connect`,
	CONNECT_API_KEY: "connect-test-key",
	ZITADEL_API_URL: `http://127.0.0.1:${STUB_PORT}/zitadel`,
	ZITADEL_API_TOKEN: "zitadel-test-token",
	ZITADEL_PROJECT_ID: "project-test",
	SAAS_OPERATOR_TOKEN: "operator-test-token-operator-test-token",
});
