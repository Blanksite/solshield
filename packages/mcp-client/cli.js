#!/usr/bin/env node
import { createReadStream } from "node:fs";
import { listTools, verifyDomain } from "./index.js";
import { approvalDemo, explainSigningRequest, maxInputBytes } from "./signing-preview.js";

const usage = "Usage: solshield-mcp demo | explain <file.json|-> | serve | tools | domain <hostname-or-url>";
const [command, input, ...rest] = process.argv.slice(2);

async function readRequest(file) {
  const stream = file === "-" ? process.stdin : createReadStream(file);
  const chunks = [];
  let length = 0;
  for await (const chunk of stream) {
    length += chunk.length;
    if (length > maxInputBytes) throw new Error("Request exceeds 128 KiB.");
    chunks.push(chunk);
  }
  return Buffer.concat(chunks).toString("utf8").replace(/^\uFEFF/, "");
}

try {
  if ((!command || command === "--help" || command === "-h") && input === undefined) {
    console.log(usage);
  } else if (command === "serve" && input === undefined) {
    const { serve } = await import("./stdio.js");
    await serve();
  } else if (command === "demo" && rest.length === 0 && (input === undefined || input === "--json")) {
    const examples = approvalDemo();
    if (input === "--json") {
      console.log(JSON.stringify({ examples }, null, 2));
    } else {
      const [grant, revoke] = examples.map(report => report.permissions[0]);
      console.log([
        "What am I signing?  |  Fictional offline examples",
        "Collection  " + grant.contract,
        "Operator    " + grant.permissionRecipient, "",
        "setApprovalForAll(true)        | setApprovalForAll(false)",
        grant.action.padEnd(31) + "| " + revoke.action,
        "Can transfer this collection   | Removes this collection-wide permission",
        "", "Both examples attach 0 wei. No request was signed.",
      ].join("\n"));
    }
  } else if (command === "explain" && input && rest.length === 0) {
    const report = explainSigningRequest(await readRequest(input));
    console.log(JSON.stringify(report, null, 2));
    if (report.status === "unknown") process.exitCode = 1;
  } else if (command === "tools" && input === undefined) {
    console.log((await listTools()).map(tool => tool.name).join("\n"));
  } else if (command === "domain" && input?.trim() && rest.length === 0) {
    console.log(JSON.stringify(await verifyDomain(input), null, 2));
  } else {
    console.error(usage);
    process.exitCode = 2;
  }
} catch (error) {
  console.error(error.message);
  process.exitCode = 1;
}
