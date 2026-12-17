import { expect, test, type Page } from "@playwright/test";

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
      await page.route("**/mock-provider/**", async route => {
        if (route.request().url().endsWith("/models")) return route.fulfill({ json: { data: [{ id: "fixture-model" }] } });
        models.push((route.request().postDataJSON() as { model: string }).model);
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
      await page.getByRole("textbox", { name: "Ask a question or request an action..." }).fill("Reply with the fixture response.");
      await page.getByRole("button", { name: "Send", exact: true }).click();
      await expect(page.getByText("Compatible response fixture", { exact: true }).first()).toBeVisible();
      expect(models[0]).toBe("fixture-model");
      await page.reload();
      await page.getByRole("button", { name: "fixture-model", exact: true }).click();
      await expect(dialog.getByRole("combobox").first()).toContainText("OpenAI Compatible");
      await expect(dialog.getByTestId("chat-config-base-url-input")).toHaveValue(new URL("/mock-provider/v1", baseURL).href);
    });
  }
}

test("chat sends uploaded scripts to the model and validates their original text", async ({ page, baseURL }) => {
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
  const chooser = page.waitForEvent("filechooser");
  await page.getByRole("button", { name: "Attach files" }).click();
  await (await chooser).setFiles([...files, removed].map(({ name, text }) => ({ name, mimeType: "text/plain", buffer: Buffer.from(text) })));
  await page.getByRole("button", { name: "Remove removed.ini" }).click();
  await page.getByRole("textbox", { name: "Ask a question or request an action..." }).fill("Validate the attached scripts.");
  await page.getByRole("button", { name: "Send", exact: true }).click();
  await expect(page.getByText("Validation finished.", { exact: true }).first()).toBeVisible();

  const modelHistory = JSON.stringify(requests[0].messages);
  for (const evidence of ["Validate the attached scripts.", "MAIN_FLOW.ini", "main-marker", "support.txt", "support-marker"]) {
    expect(modelHistory).toContain(evidence);
  }
  expect(modelHistory).not.toContain("removed-marker");
  expect(toolCalls).toEqual([{ files, selected_flow: flow, dialect: "standard" }]);
  const sentScripts = page.getByRole("list", { name: "Sent scripts" });
  await expect(sentScripts.getByRole("listitem")).toHaveText(["MAIN_FLOW.ini", "support.txt"]);
  await expect(page.getByRole("region", { name: "Test script attachments" })).toHaveCount(0);

  await page.getByRole("textbox", { name: "Ask a question or request an action..." }).fill("What is in the supporting script?");
  await page.getByRole("button", { name: "Send", exact: true }).click();
  await expect(page.getByText("Reviewed both scripts.", { exact: true }).first()).toBeVisible();
  const followUpHistory = JSON.stringify(requests[2].messages);
  expect(followUpHistory).toContain("What is in the supporting script?");
  expect(followUpHistory.match(/support-marker/g)).toHaveLength(1);
  expect(toolCalls).toHaveLength(1);
});
