import { expect, test, type Page } from "@playwright/test";
import { TextReader, Uint8ArrayWriter, ZipWriter } from "@zip.js/zip.js";

function textPdf(text: string) {
  const stream = `BT /F1 12 Tf 72 720 Td (${text}) Tj ET\n`;
  const objects = [
    "<< /Type /Catalog /Pages 2 0 R >>",
    "<< /Type /Pages /Kids [3 0 R] /Count 1 >>",
    "<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Contents 4 0 R /Resources << /Font << /F1 5 0 R >> >> >>",
    `<< /Length ${stream.length} >>\nstream\n${stream}endstream`,
    "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>",
  ];
  let pdf = "%PDF-1.4\n";
  const offsets = objects.map((object, index) => {
    const offset = pdf.length;
    pdf += `${index + 1} 0 obj\n${object}\nendobj\n`;
    return `${String(offset).padStart(10, "0")} 00000 n \n`;
  });
  return Buffer.from(`${pdf}xref\n0 ${objects.length + 1}\n0000000000 65535 f \n${offsets.join("")}trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${pdf.length}\n%%EOF\n`);
}

async function textDocx() {
  const zip = new ZipWriter(new Uint8ArrayWriter(), { useWebWorkers: false });
  await zip.add("[Content_Types].xml", new TextReader('<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/></Types>'));
  await zip.add("_rels/.rels", new TextReader('<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/></Relationships>'));
  await zip.add("word/document.xml", new TextReader('<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body><w:p><w:r><w:t>DOCX body marker</w:t></w:r></w:p></w:body></w:document>'));
  return Buffer.from(await zip.close());
}

async function configureFixtureModel(page: Page, baseURL: string) {
  await page.getByTestId("chat-configure-api-key-button").click();
  const dialog = page.getByRole("dialog", { name: "LLM Provider Configuration" });
  await dialog.getByRole("combobox").click();
  await expect(page.getByRole("option")).toHaveText(["OpenAI Compatible"]);
  await page.getByRole("option", { name: "OpenAI Compatible", exact: true }).click();
  await dialog.getByTestId("chat-config-base-url-input").fill(new URL("/mock-provider/v1", baseURL).href);
  await dialog.getByTestId("chat-config-api-key-input").fill("fixture-provider-key");
  await dialog.getByTestId("chat-config-model-select").click();
  await page.getByRole("option", { name: "fixture-model", exact: true }).click();
  await expect(dialog.getByRole("img", { name: "OpenAI", exact: true })).toHaveCount(0);
  await dialog.getByRole("button", { name: "Save Configuration", exact: true }).click();
  return dialog;
}

for (const theme of ["light", "dark"]) {
  for (const mobile of [false, true]) {
    test(`anonymous OpenAI Compatible Chat works in ${theme} mode ${mobile ? "on mobile" : "on desktop"}`, async ({ page, baseURL }) => {
      await page.setViewportSize({ width: mobile ? 390 : 1280, height: 844 });
      const server = new URL("/mock-mcp", baseURL).href;
      await page.route("**/mock-mcp", async route => {
        if (route.request().method() !== "POST") return route.fulfill({ status: 405 });
        const message = route.request().postDataJSON() as { id?: number; method: string };
        if (message.id === undefined) return route.fulfill({ status: 202 });
        const results: Record<string, unknown> = {
          initialize: { protocolVersion: "2025-03-26", capabilities: { tools: {}, resources: {}, prompts: {} }, serverInfo: { name: "chat-fixture", version: "1.0.0" } },
          "tools/list": { tools: [] }, "prompts/list": { prompts: [] },
          "resources/list": { resources: [] }, "resources/templates/list": { resourceTemplates: [] },
        };
        await route.fulfill({ json: { jsonrpc: "2.0", id: message.id, result: results[message.method] ?? {} } });
      });
      const models: string[] = [];
      const requests: unknown[] = [];
      await page.route("**/mock-provider/**", async route => {
        if (route.request().url().endsWith("/models")) return route.fulfill({ json: { data: [{ id: "fixture-model" }] } });
        const request = route.request().postDataJSON() as { model: string; messages: unknown[] };
        models.push(request.model);
        requests.push(request.messages);
        const chunk = { id: "fixture", object: "chat.completion.chunk", created: 1, model: "fixture-model",
          choices: [{ index: 0, delta: { role: "assistant", content: "Compatible response fixture" }, finish_reason: null }] };
        const done = { ...chunk, choices: [{ index: 0, delta: {}, finish_reason: "stop" }] };
        await route.fulfill({ contentType: "text/event-stream",
          headers: { "Access-Control-Allow-Origin": new URL(baseURL!).origin, "Access-Control-Allow-Headers": "*" },
          body: `data: ${JSON.stringify(chunk)}\n\ndata: ${JSON.stringify(done)}\n\ndata: [DONE]\n\n` });
      });
      await page.goto(`/mcp/inspector?server=${encodeURIComponent(server)}&tab=chat&theme=${theme}`);
      const dialog = await configureFixtureModel(page, baseURL!);
      await expect(page.getByRole("link", { name: "Sign in", exact: true })).toBeVisible();
      const chooser = page.waitForEvent("filechooser");
      await page.getByRole("button", { name: "Attach files" }).click();
      await (await chooser).setFiles({ name: "context.json", mimeType: "application/json", buffer: Buffer.from('{"value":"No-tools marker"}') });
      await expect(page.getByRole("button", { name: "Remove context.json" })).toBeVisible();
      await expect(page.getByRole("button", { name: "Open in Tools" })).toHaveCount(0);
      await page.getByRole("textbox", { name: "Ask a question or request an action..." }).fill("Reply with the fixture response.");
      await page.getByRole("button", { name: "Send", exact: true }).click();
      await expect(page.getByText("Compatible response fixture", { exact: true }).first()).toBeVisible();
      expect(models[0]).toBe("fixture-model");
      expect(JSON.stringify(requests)).toContain("No-tools marker");
      await page.reload();
      await page.getByRole("button", { name: "fixture-model", exact: true }).click();
      await expect(dialog.getByRole("combobox").first()).toContainText("OpenAI Compatible");
      await expect(dialog.getByTestId("chat-config-base-url-input")).toHaveValue(new URL("/mock-provider/v1", baseURL).href);
    });
  }
}

test("chat sends uploaded documents to the model and validates only original scripts", async ({ page, baseURL }) => {
  const server = new URL("/mock-mcp", baseURL).href;
  const flow = "[TEST FLOW:Fixture]";
  const files = [
    { name: "MAIN_FLOW.ini", text: `\uFEFF${flow}\r\nstep=main-marker\r\n` },
    { name: "support.txt", text: "step=support-marker\n" },
  ];
  const removed = { name: "removed.ini", text: "step=removed-marker\n" };
  const toolCalls: unknown[] = [];
  await page.route("**/mock-mcp", async route => {
    if (route.request().method() !== "POST") return route.fulfill({ status: 405 });
    const message = route.request().postDataJSON() as { id?: number; method: string; params?: { name: string; arguments: unknown } };
    if (message.id === undefined) return route.fulfill({ status: 202 });
    if (message.method === "tools/call" && message.params?.name === "validate_ini_bundle") {
      toolCalls.push(message.params.arguments);
    }
    const results: Record<string, unknown> = {
      initialize: { protocolVersion: "2025-03-26", capabilities: { tools: {}, resources: {}, prompts: {} }, serverInfo: { name: "script-fixture", version: "1.0.0" } },
      "tools/list": { tools: [{ name: "validate_ini_bundle", description: "Validate a script bundle", inputSchema: {
        type: "object", required: ["files", "selected_flow"], properties: {
          files: { type: "array", items: { type: "object", required: ["name", "text"], properties: { name: { type: "string" }, text: { type: "string" } } } },
          selected_flow: { type: "string" }, dialect: { type: "string" },
        },
      } }] },
      "tools/call": { content: [{ type: "text", text: "Bundle result fixture" }] },
      "prompts/list": { prompts: [] }, "resources/list": { resources: [] }, "resources/templates/list": { resourceTemplates: [] },
    };
    await route.fulfill({ json: { jsonrpc: "2.0", id: message.id, result: results[message.method] ?? {} } });
  });
  const requests: Array<{ messages: unknown }> = [];
  await page.route("**/mock-provider/**", async route => {
    if (route.request().url().endsWith("/models")) return route.fulfill({ json: { data: [{ id: "fixture-model" }] } });
    const request = route.request().postDataJSON() as { messages: unknown; tools?: unknown[] };
    const isChatTurn = !!request.tools?.length;
    if (isChatTurn) requests.push(request);
    const first = isChatTurn && requests.length === 1;
    const delta = first ? { role: "assistant", tool_calls: [{ index: 0, id: "call-fixture", type: "function", function: {
      name: "validate_ini_bundle", arguments: JSON.stringify({ files: [], selected_flow: flow, dialect: "standard" }),
    } }] } : { role: "assistant", content: !isChatTurn ? "Script validation" : requests.length === 2 ? "Validation finished." : "Reviewed both scripts." };
    const chunk = { id: "fixture", object: "chat.completion.chunk", created: 1, model: "fixture-model",
      choices: [{ index: 0, delta, finish_reason: null }] };
    const done = { ...chunk, choices: [{ index: 0, delta: {}, finish_reason: first ? "tool_calls" : "stop" }] };
    await route.fulfill({ contentType: "text/event-stream",
      headers: { "Access-Control-Allow-Origin": new URL(baseURL!).origin, "Access-Control-Allow-Headers": "*" },
      body: `data: ${JSON.stringify(chunk)}\n\ndata: ${JSON.stringify(done)}\n\ndata: [DONE]\n\n` });
  });

  await page.goto(`/mcp/inspector?server=${encodeURIComponent(server)}&tab=chat`);
  await configureFixtureModel(page, baseURL!);
  const attach = async (selected: Array<{ name: string; mimeType: string; buffer: Buffer }>) => {
    const chooser = page.waitForEvent("filechooser");
    await page.getByRole("button", { name: "Attach files" }).click();
    await (await chooser).setFiles(selected);
  };
  await attach([...files, removed].map(({ name, text }) => ({ name, mimeType: "text/plain", buffer: Buffer.from(text) })));
  await page.getByRole("button", { name: "Remove removed.ini" }).click();
  await attach([
    { name: "report.pdf", mimeType: "application/pdf", buffer: textPdf("PDF body marker") },
    { name: "notes.docx", mimeType: "application/vnd.openxmlformats-officedocument.wordprocessingml.document", buffer: await textDocx() },
    { name: "guide.md", mimeType: "text/markdown", buffer: Buffer.from("# Markdown body marker") },
    { name: "measurements.csv", mimeType: "text/csv", buffer: Buffer.from("id,name\r\n1,CSV body marker\r\n") },
  ]);
  await expect(page.getByRole("button", { name: "Remove notes.docx" })).toBeVisible({ timeout: 30_000 });
  await attach([
    { name: "discard.md", mimeType: "text/markdown", buffer: Buffer.from("Discard this batch") },
    { name: "broken.pdf", mimeType: "application/pdf", buffer: Buffer.from("Corrupt PDF") },
  ]);
  await expect(page.getByRole("alert").filter({ hasText: "broken.pdf" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Remove discard.md" })).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Remove report.pdf" })).toBeVisible();
  expect(requests).toHaveLength(0);
  await page.getByRole("textbox", { name: "Ask a question or request an action..." }).fill("Validate the attached scripts.");
  await page.getByRole("button", { name: "Send", exact: true }).click();
  await expect(page.getByText("Validation finished.", { exact: true }).first()).toBeVisible();

  const modelHistory = JSON.stringify(requests[0].messages);
  for (const evidence of ["Validate the attached scripts.", "MAIN_FLOW.ini", "main-marker", "support.txt", "support-marker",
    "report.pdf", "PDF body marker", "notes.docx", "DOCX body marker", "guide.md", "Markdown body marker", "measurements.csv", "CSV body marker"]) {
    expect(modelHistory).toContain(evidence);
  }
  expect(modelHistory).not.toContain("removed-marker");
  expect(toolCalls).toEqual([{ files, selected_flow: flow, dialect: "standard" }]);
  const sentFiles = page.getByRole("list", { name: "Sent files" });
  await expect(sentFiles.getByRole("listitem")).toHaveText(["MAIN_FLOW.ini", "support.txt", "report.pdf", "notes.docx", "guide.md", "measurements.csv"]);
  await expect(page.getByRole("region", { name: "Chat file attachments" })).toHaveCount(0);

  await page.getByRole("textbox", { name: "Ask a question or request an action..." }).fill("What is in the supporting script?");
  await page.getByRole("button", { name: "Send", exact: true }).click();
  await expect(page.getByText("Reviewed both scripts.", { exact: true }).first()).toBeVisible();
  const followUpHistory = JSON.stringify(requests[2].messages);
  expect(followUpHistory).toContain("What is in the supporting script?");
  expect(followUpHistory.match(/support-marker/g)).toHaveLength(1);
  expect(followUpHistory.match(/PDF body marker/g)).toHaveLength(1);
  expect(toolCalls).toHaveLength(1);
});
