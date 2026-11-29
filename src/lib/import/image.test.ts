import assert from "node:assert/strict";
import test from "node:test";
import sharp from "sharp";
import { prepareAiImage } from "./image";

test("una foto de 4000x3000 sale a 2000 px, en JPEG y sin EXIF", async () => {
  const source = await sharp({
    create: { width: 4000, height: 3000, channels: 3, background: { r: 200, g: 20, b: 20 } },
  })
    .jpeg()
    .withMetadata({ orientation: 6 })
    .toBuffer();

  const prepared = await prepareAiImage({ bytes: new Uint8Array(source), mime: "image/jpeg" });
  const meta = await sharp(prepared.bytes).metadata();

  assert.equal(prepared.mime, "image/jpeg");
  assert.equal(meta.format, "jpeg");
  assert.equal(Math.max(meta.width ?? 0, meta.height ?? 0), 2000);
  assert.equal(meta.exif, undefined);
  assert.equal(meta.orientation, undefined);
});
