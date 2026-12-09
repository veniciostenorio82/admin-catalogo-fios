import "server-only";
import { randomUUID } from "node:crypto";
import { Readable } from "node:stream";
import cloudinary, {
  assertCloudinaryConfigured,
} from "@/lib/storage/cloudinary";
import { ensureCatalogSchema, getCatalogSql } from "@/lib/server/catalog-db";

export const MAX_IMAGE_SIZE = 5 * 1024 * 1024;
export const IMAGE_PURPOSES = ["products", "categories", "banners"] as const;

export type ImagePurpose = (typeof IMAGE_PURPOSES)[number];

export type ImageRecord = {
  id: string;
  publicId: string;
  url: string;
  mimeType: string;
  size: number;
  createdAt: string;
};

type ImageRow = {
  id: string;
  public_id: string;
  url: string;
  mime_type: string;
  size: string;
  created_at: string;
};

type StoredImageRow = ImageRow & { status: "active" | "deleting" };

export class ImageServiceError extends Error {
  constructor(
    message: string,
    readonly status: number,
  ) {
    super(message);
    this.name = "ImageServiceError";
  }
}

function toImageRecord(row: ImageRow): ImageRecord {
  return {
    id: row.id,
    publicId: row.public_id,
    url: row.url,
    mimeType: row.mime_type,
    size: Number(row.size),
    createdAt: row.created_at,
  };
}

function hasExpectedSignature(mimeType: string, signature: Uint8Array) {
  if (mimeType === "image/jpeg") {
    return signature[0] === 0xff && signature[1] === 0xd8 && signature[2] === 0xff;
  }
  if (mimeType === "image/png") {
    return (
      signature.length >= 8 &&
      signature[0] === 0x89 &&
      signature[1] === 0x50 &&
      signature[2] === 0x4e &&
      signature[3] === 0x47 &&
      signature[4] === 0x0d &&
      signature[5] === 0x0a &&
      signature[6] === 0x1a &&
      signature[7] === 0x0a
    );
  }
  if (mimeType === "image/webp") {
    return (
      signature.length >= 12 &&
      String.fromCharCode(...signature.slice(0, 4)) === "RIFF" &&
      String.fromCharCode(...signature.slice(8, 12)) === "WEBP"
    );
  }
  return false;
}

export async function validateImageFile(file: File) {
  if (file.size === 0) {
    throw new ImageServiceError("O arquivo está vazio.", 400);
  }
  if (file.size > MAX_IMAGE_SIZE) {
    throw new ImageServiceError("A imagem deve ter no máximo 5 MB.", 413);
  }
  if (!["image/jpeg", "image/png", "image/webp"].includes(file.type)) {
    throw new ImageServiceError("Formato não permitido. Use JPEG, PNG ou WebP.", 415);
  }

  const signature = new Uint8Array(
    await file.slice(0, 12).arrayBuffer(),
  );
  if (!hasExpectedSignature(file.type, signature)) {
    throw new ImageServiceError(
      "O conteúdo do arquivo não corresponde ao formato informado.",
      415,
    );
  }
}

function uploadToCloudinary(
  buffer: Buffer,
  purpose: ImagePurpose,
): Promise<{ publicId: string; url: string; size: number }> {
  return new Promise((resolve, reject) => {
    const stream = cloudinary.uploader.upload_stream(
      {
        folder: `admin-catalogo/${purpose}`,
        public_id: randomUUID(),
        resource_type: "image",
        overwrite: false,
        unique_filename: false,
      },
      (error, result) => {
        if (error) {
          reject(error);
          return;
        }
        if (!result?.public_id || !result.secure_url || !result.bytes) {
          reject(new Error("O Cloudinary retornou uma resposta de upload inválida."));
          return;
        }
        resolve({
          publicId: result.public_id,
          url: result.secure_url,
          size: result.bytes,
        });
      },
    );

    stream.on("error", reject);
    Readable.from([buffer]).pipe(stream);
  });
}

async function destroyCloudinaryAsset(publicId: string) {
  const result: unknown = await cloudinary.uploader.destroy(publicId, {
    resource_type: "image",
  });
  if (
    !result ||
    typeof result !== "object" ||
    !("result" in result) ||
    (result.result !== "ok" && result.result !== "not found")
  ) {
    throw new Error("O Cloudinary não confirmou a exclusão da imagem.");
  }
}

export async function uploadImage(file: File, purpose: ImagePurpose) {
  await validateImageFile(file);
  assertCloudinaryConfigured();

  const uploaded = await uploadToCloudinary(
    Buffer.from(await file.arrayBuffer()),
    purpose,
  );

  try {
    await ensureCatalogSchema();
    const sql = getCatalogSql();
    const rows = await sql`
      INSERT INTO catalog_images (public_id, url, mime_type, size)
      VALUES (${uploaded.publicId}, ${uploaded.url}, ${file.type}, ${uploaded.size})
      RETURNING id::text AS id, public_id, url, mime_type, size::text AS size,
                created_at::text AS created_at
    `;
    return toImageRecord(rows[0] as ImageRow);
  } catch (databaseError) {
    try {
      await destroyCloudinaryAsset(uploaded.publicId);
    } catch (cleanupError) {
      throw new AggregateError(
        [databaseError, cleanupError],
        "O registro da imagem falhou e a limpeza do arquivo no Cloudinary também falhou.",
      );
    }
    throw databaseError;
  }
}

export async function listImages() {
  await ensureCatalogSchema();
  const sql = getCatalogSql();
  const rows = await sql`
    SELECT id::text AS id, public_id, url, mime_type, size::text AS size,
           created_at::text AS created_at
    FROM catalog_images
    WHERE status = 'active'
    ORDER BY created_at DESC
  `;
  return (rows as unknown as ImageRow[]).map(toImageRecord);
}

export async function deleteImage(id: string) {
  await ensureCatalogSchema();
  const sql = getCatalogSql();
  const found = await sql`
    SELECT id::text AS id, public_id, url, mime_type, size::text AS size,
           created_at::text AS created_at, status
    FROM catalog_images
    WHERE id = ${id}::uuid
  `;
  const image = found[0] as StoredImageRow | undefined;
  if (!image) return false;

  await sql.transaction((transaction) => [
    transaction`
      UPDATE catalog_images
      SET status = 'deleting'
      WHERE id = ${id}::uuid
    `,
    transaction`
      UPDATE products
      SET images = NULL
      WHERE images = ${image.url}
    `,
    transaction`
      DELETE FROM catalog_product_images
      WHERE image_id = ${id}::uuid
    `,
  ]);

  assertCloudinaryConfigured();
  await destroyCloudinaryAsset(image.public_id);

  await sql`
    DELETE FROM catalog_images
    WHERE id = ${id}::uuid
  `;
  return true;
}
