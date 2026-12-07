import { createServer } from "node:http";
import { readFile } from "node:fs/promises";
import { pathToFileURL } from "node:url";
import { classify } from "./mock-ai.mjs";

const MODEL_TIMEOUT_MS = 300;
const MAX_BODY_BYTES = 1024 * 1024;
const TOPICS = new Set(["delivery", "pricing", "other"]);

const html = await readFile(new URL("./index.html", import.meta.url));

function json(response, status, body) {
  response.writeHead(status, { "Content-Type": "application/json; charset=utf-8" });
  response.end(JSON.stringify(body));
}

function manualReview() {
  return { status: "manual_review", topic: null, draft: null };
}

async function readJsonBody(request) {
  const chunks = [];
  let size = 0;
  for await (const chunk of request) {
    size += chunk.length;
    if (size > MAX_BODY_BYTES) throw new Error("request body too large");
    chunks.push(chunk);
  }
  return JSON.parse(Buffer.concat(chunks).toString("utf8"));
}

export async function triageText(text) {
  let raw;
  try {
    raw = await classify(text, { signal: AbortSignal.timeout(MODEL_TIMEOUT_MS) });
  } catch {
    return manualReview();
  }

  let result;
  try {
    result = JSON.parse(raw);
  } catch {
    return manualReview();
  }

  if (result === null || typeof result !== "object" || Array.isArray(result)) {
    return manualReview();
  }

  const { topic, draft } = result;
  if (!TOPICS.has(topic) || typeof draft !== "string" || draft.trim() === "") {
    return manualReview();
  }

  return { status: "ready", topic, draft };
}

async function handleTriage(request, response) {
  let payload;
  try {
    payload = await readJsonBody(request);
  } catch {
    return json(response, 400, { status: "invalid_input" });
  }

  if (
    payload === null ||
    typeof payload !== "object" ||
    Array.isArray(payload) ||
    typeof payload.text !== "string" ||
    payload.text.trim() === ""
  ) {
    return json(response, 400, { status: "invalid_input" });
  }

  return json(response, 200, await triageText(payload.text));
}

export const server = createServer(async (request, response) => {
  if (request.method === "GET" && request.url === "/") {
    response.writeHead(200, { "Content-Type": "text/html; charset=utf-8" });
    response.end(html);
    return;
  }
  if (request.method !== "POST" || request.url !== "/api/triage") {
    return json(response, 404, { status: "not_found" });
  }
  try {
    await handleTriage(request, response);
  } catch {
    if (!response.headersSent) json(response, 500, { status: "server_error" });
  }
});

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  server.listen(Number(process.env.PORT || 3000), "127.0.0.1");
}
