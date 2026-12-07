import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import { once } from "node:events";
import { server } from "./server.mjs";

let baseUrl;

before(async () => {
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  baseUrl = `http://127.0.0.1:${server.address().port}`;
});

after(async () => {
  await new Promise((resolve, reject) => {
    server.close((error) => (error ? reject(error) : resolve()));
    server.closeAllConnections?.();
  });
});

async function post(body, { raw = false } = {}) {
  const response = await fetch(`${baseUrl}/api/triage`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: raw ? body : JSON.stringify(body),
  });
  return { status: response.status, body: await response.json() };
}

test("корректная заявка возвращает тему и непустой черновик", async () => {
  const { status, body } = await post({ text: "Когда будет доставка?" });
  assert.equal(status, 200);
  assert.equal(body.status, "ready");
  assert.equal(body.topic, "delivery");
  assert.equal(typeof body.draft, "string");
  assert.ok(body.draft.trim().length > 0);
});

test("пустой ввод отклоняется с кодом 400", async () => {
  for (const payload of [{ text: "" }, { text: "   " }, {}, { text: 42 }, { text: null }]) {
    const { status, body } = await post(payload);
    assert.equal(status, 400);
    assert.deepEqual(body, { status: "invalid_input" });
  }
});

test("битый JSON отклоняется с кодом 400", async () => {
  const { status, body } = await post("{not json", { raw: true });
  assert.equal(status, 400);
  assert.deepEqual(body, { status: "invalid_input" });
});

test("ошибка модели переводит заявку на ручной разбор", async () => {
  const { status, body } = await post({ text: "[error]" });
  assert.equal(status, 200);
  assert.deepEqual(body, { status: "manual_review", topic: null, draft: null });
});

test("некорректные ответы имитатора переводят заявку на ручной разбор", async () => {
  for (const text of ["[bad-json]", "[bad-topic]", "[empty-draft]"]) {
    const { status, body } = await post({ text });
    assert.equal(status, 200);
    assert.deepEqual(body, { status: "manual_review", topic: null, draft: null });
  }
});

test("таймаут модели ограничен 300 мс и переводит заявку на ручной разбор", async () => {
  const started = performance.now();
  const { status, body } = await post({ text: "[timeout]" });
  const elapsed = performance.now() - started;

  assert.equal(status, 200);
  assert.deepEqual(body, { status: "manual_review", topic: null, draft: null });
  assert.ok(elapsed < 1000, `ответ занял ${Math.round(elapsed)} мс`);
});
