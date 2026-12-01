import assert from "node:assert/strict";
import test from "node:test";
import { acceptAiDocument } from "../import/schema";
import { esperaPorOcupado, groqBusyMessage } from "./busy";

test("una respuesta 429 de Groq avisa la espera y no se reintenta", async () => {
  const limited = new Response(JSON.stringify({ error: { message: "rate limit" } }), {
    status: 429,
    headers: { "retry-after": "15" },
  });
  assert.equal(
    groqBusyMessage(limited.status, limited.headers.get("retry-after")),
    "La IA está ocupada. Intenta de nuevo en 15 segundos.",
  );
  const withoutHeader = new Response("{}", { status: 429 });
  assert.equal(
    groqBusyMessage(withoutHeader.status, withoutHeader.headers.get("retry-after")),
    "La IA está ocupada. Intenta de nuevo en 60 segundos.",
  );
  assert.equal(groqBusyMessage(500, "15"), null);

  let calls = 0;
  await assert.rejects(
    acceptAiDocument(async () => {
      calls += 1;
      throw new Error(groqBusyMessage(429, "15") ?? "ocupada");
    }),
    /ocupada/,
  );
  assert.equal(calls, 1);
});

test("reconoce el aviso de ocupado y devuelve los segundos a esperar", () => {
  assert.equal(esperaPorOcupado("La IA está ocupada. Intenta de nuevo en 37 segundos."), 37);
  assert.equal(esperaPorOcupado("Llegaste al límite de lecturas con IA de hoy."), null);
  assert.equal(esperaPorOcupado("La IA está ocupada. Intenta de nuevo en 37 segundos. Otra cosa"), null);
});
