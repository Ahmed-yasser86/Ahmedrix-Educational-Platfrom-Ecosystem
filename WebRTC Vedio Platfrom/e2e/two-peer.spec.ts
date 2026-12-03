import { test, expect } from "@playwright/test";

const room = "7654321";

test("two peers join the same room and exchange a chat message", async ({ browser }) => {
  const context = await browser.newContext({
    permissions: ["camera", "microphone"],
    viewport: { width: 1280, height: 800 }
  });

  const pageA = await context.newPage();
  const pageB = await context.newPage();

  const errors: string[] = [];
  pageA.on("console", (m) => { if (m.type() === "error" && !/favicon\.ico/i.test(m.location()?.url || "")) errors.push(`A: ${m.text()} @ ${m.location()?.url || ""}`); });
  pageB.on("console", (m) => { if (m.type() === "error" && !/favicon\.ico/i.test(m.location()?.url || "")) errors.push(`B: ${m.text()} @ ${m.location()?.url || ""}`); });

  await pageA.goto(`/#${room}`);
  await pageB.goto(`/#${room}`);

  await expect(pageA.getByTestId("room-title")).toContainText(room);
  await expect(pageB.getByTestId("room-title")).toContainText(room);

  await pageA.getByTestId("call-button").click();
  await pageB.getByTestId("call-button").click();

  await expect(pageA.getByTestId("connection-status")).toContainText(/connected|live/i, { timeout: 20000 });
  await expect(pageB.getByTestId("connection-status")).toContainText(/connected|live/i, { timeout: 20000 });

  await pageA.getByTestId("chat-input").fill("e2e-hello-from-a");
  await pageA.getByTestId("chat-send").click();
  await expect(pageB.getByTestId("chat-log")).toContainText("e2e-hello-from-a", { timeout: 20000 });

  await pageA.getByTestId("leave-button").click();
  await pageB.getByTestId("leave-button").click();

  const fatal = errors.filter((e) => !/favicon\.ico/i.test(e));
  expect(fatal, `browser console errors: ${fatal.join(" | ")}`).toEqual([]);

  await context.close();
});

