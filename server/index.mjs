import { createServer } from "node:http";
import {
  requestSchema,
  stylistInferenceAdapter,
  tryOnRendererAdapter,
} from "./providers.mjs";

const origin = `chrome-extension://${process.env.EXTENSION_ID}`;
if (
  !/^[a-p]{32}$/.test(process.env.EXTENSION_ID ?? "") ||
  !process.env.GEMINI_API_KEY
)
  throw Error(
    "Set EXTENSION_ID and GEMINI_API_KEY in extension/.env before starting.",
  );

createServer(async (req, res) => {
  if (
    req.headers.origin !== origin ||
    req.method !== "POST" ||
    req.url !== "/render" ||
    req.headers["content-type"] !== "application/json"
  )
    return res.writeHead(403).end();
  const cancel = new AbortController();
  res.on("close", () => cancel.abort());
  const signal = AbortSignal.any([cancel.signal, AbortSignal.timeout(120000)]);
  const send = (data) => res.write(`data: ${JSON.stringify(data)}\n\n`);
  try {
    let body = "";
    for await (const chunk of req) {
      body += chunk;
      if (body.length > 12_001_000) return res.writeHead(413).end();
    }
    const { model, item } = requestSchema.parse(JSON.parse(body));
    res.writeHead(200, {
      "Content-Type": "text/event-stream",
      "Cache-Control": "no-store",
    });
    send({ ui: 'root = Placement("Analyze")' });
    const mode = await stylistInferenceAdapter([model, item], signal);
    send({ ui: `root = Placement("${mode}")` });
    send({ image: await tryOnRendererAdapter([model, item], mode, signal) });
  } catch (error) {
    if (!res.headersSent) return res.writeHead(400).end();
    if (!signal.aborted) send({ error: error.message });
  }
  res.end();
}).listen(4318, "127.0.0.1", () =>
  console.log("Atelier listening on 127.0.0.1:4318"),
);
