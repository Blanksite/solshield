import { bisikRelay } from "@/lib/bisik-relay";
import { takeBisik } from "@/lib/terminal-quota";
import { terminalRoute } from "@/lib/terminal-route";

export const runtime = "nodejs";
export const maxDuration = 60;
export const POST = terminalRoute("web-ai", 48_000, (body, ip) => bisikRelay(body, ip, takeBisik));
