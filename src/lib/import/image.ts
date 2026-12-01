import sharp from "sharp";

const LONG_SIDE = 2000;
const JPEG_QUALITY = 85;
const GROQ_IMAGE_REQUEST_BYTES = 20 * 1024 * 1024;
const IMAGE_TYPES = new Set(["image/jpeg", "image/png", "image/webp"]);

export async function prepareAiImage(file: { bytes: Uint8Array; mime: string }) {
  if (!IMAGE_TYPES.has(file.mime)) return file;
  let output: Buffer;
  try {
    output = await sharp(file.bytes, { failOn: "none" })
      .rotate()
      .resize(LONG_SIDE, LONG_SIDE, { fit: "inside", withoutEnlargement: true })
      .jpeg({ quality: JPEG_QUALITY })
      .toBuffer();
  } catch {
    throw new Error("No se pudo preparar la foto. Prueba con otra imagen JPG, PNG o WebP.");
  }
  if (Buffer.byteLength(output.toString("base64")) > GROQ_IMAGE_REQUEST_BYTES) {
    throw new Error("La foto supera los 20 MB que acepta Groq. Prueba con otra imagen.");
  }
  return { bytes: new Uint8Array(output), mime: "image/jpeg" };
}
