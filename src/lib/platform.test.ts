import assert from "node:assert/strict";
import test from "node:test";
import { ownerWelcomeUrl } from "./platform";

test("en un preview la bienvenida usa el mismo host con ?negocio=", () => {
  const env = { VERCEL_ENV: "preview", VERCEL_URL: "dondenoe-abc-team.vercel.app" };
  assert.equal(
    ownerWelcomeUrl("dondenoe", env),
    "https://dondenoe-abc-team.vercel.app/admin/bienvenida?negocio=dondenoe",
  );
});

test("con dominio de plataforma la bienvenida usa el subdominio del negocio", () => {
  const env = { NEXT_PUBLIC_PLATFORM_DOMAIN: "donde.com.co", VERCEL_ENV: "preview", VERCEL_URL: "x.vercel.app" };
  assert.equal(ownerWelcomeUrl("dondenoe", env), "https://dondenoe.donde.com.co/admin/bienvenida");
});

test("sin Vercel ni dominio la bienvenida sigue en localhost", () => {
  assert.equal(ownerWelcomeUrl("dondenoe", {}), "http://dondenoe.localhost:3000/admin/bienvenida");
});
