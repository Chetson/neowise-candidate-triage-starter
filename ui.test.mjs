import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { test } from "node:test";
import vm from "node:vm";

function createElement(id) {
  return {
    id,
    textContent: "",
    hidden: false,
    disabled: false,
    value: "",
    listeners: {},
    classList: {
      values: new Set(),
      add(name) {
        this.values.add(name);
      },
      remove(name) {
        this.values.delete(name);
      },
      contains(name) {
        return this.values.has(name);
      },
    },
    addEventListener(type, handler) {
      this.listeners[type] = handler;
    },
  };
}

function loadPageScript() {
  return readFile(new URL("./index.html", import.meta.url), "utf8").then((html) => {
    const match = html.match(/<script type="module">([\s\S]*?)<\/script>/);
    assert.ok(match, "inline module script not found in index.html");
    return match[1];
  });
}

test("после успеха и сбоя старый черновик удаляется, а не только скрывается", async () => {
  const elements = {
    form: createElement("form"),
    "#message": createElement("message"),
    button: createElement("button"),
    "#status": createElement("status"),
    "#output": createElement("output"),
    "#topic": createElement("topic"),
    "#draft": createElement("draft"),
  };

  const responses = [
    { status: 200, body: { status: "ready", topic: "delivery", draft: "Старый черновик" } },
    { status: 200, body: { status: "manual_review", topic: null, draft: null } },
  ];
  let request = 0;

  const context = {
    document: {
      querySelector(selector) {
        return elements[selector];
      },
    },
    fetch: async () => {
      const response = responses[request++];
      return { status: response.status, json: async () => response.body };
    },
    console,
  };

  vm.runInNewContext(await loadPageScript(), context, { filename: "index.html" });

  const { form, "#message": message, "#draft": draft, "#output": output, "#status": status } = elements;

  message.value = "Когда будет доставка?";
  await form.listeners.submit({ preventDefault() {} });

  assert.equal(draft.textContent, "Старый черновик");
  assert.equal(output.hidden, false);

  message.value = "[error]";
  await form.listeners.submit({ preventDefault() {} });

  assert.equal(draft.textContent, "", "текст предыдущего черновика должен быть удалён из DOM");
  assert.equal(output.hidden, true);
  assert.match(status.textContent, /ручной разбор/);
});
