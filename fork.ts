export { RuntimeClient } from "../src/cli/runtime/client";
export { structuredAgentSessionCreateParams } from "../src/shared/agent-session/lifecycle/operations/structured-agent-session-create";
import { useInlineEnvironmentStoreForCli } from "../src/shared/remote-runtime/host-store/runtime-environment-store-execution";
useInlineEnvironmentStoreForCli();
