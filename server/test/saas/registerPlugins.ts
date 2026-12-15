// Import first in a SaaS test file: the plugins reach only models compiled after this runs
import { registerSaasPlugins } from "../../src/saas/register.ts";

registerSaasPlugins();
