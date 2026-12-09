import { neon } from "@neondatabase/serverless";

export type ProductRow = {
  id: number;
  name: string | null;
  price: string | null;
  description: string | null;
  images: string | null;
  image_id?: string | null;
  extra_images?: Array<{ id: string; url: string }> | string | null;
  category: string | null;
};

export type ProductRecord = {
  id: string;
  name: string;
  price: number;
  description: string;
  category: string;
  images: Array<{ id: string; url: string }>;
};

export function getCatalogSql() {
  const databaseUrl = process.env.DATABASE;
  if (!databaseUrl) {
    throw new Error("A variável de ambiente DATABASE não está configurada.");
  }
  return neon(databaseUrl);
}

let catalogSchema: Promise<void> | null = null;

export function ensureCatalogSchema() {
  if (!catalogSchema) {
    catalogSchema = applyCatalogSchema().catch((error: unknown) => {
      catalogSchema = null;
      throw error;
    });
  }
  return catalogSchema;
}

async function applyCatalogSchema() {
  const sql = getCatalogSql();
  await sql`
    CREATE TABLE IF NOT EXISTS catalog_images (
      id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
      public_id TEXT NOT NULL UNIQUE,
      url TEXT NOT NULL,
      mime_type TEXT NOT NULL CHECK (mime_type IN ('image/jpeg', 'image/png', 'image/webp')),
      size BIGINT NOT NULL CHECK (size > 0 AND size <= 5242880),
      status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'deleting')),
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    )
  `;
  await sql`
    CREATE INDEX IF NOT EXISTS catalog_images_created_at_idx
      ON catalog_images (created_at DESC)
  `;
  await sql`CREATE INDEX IF NOT EXISTS products_images_idx ON products (images)`;

  const columns = await sql`
    SELECT data_type
    FROM information_schema.columns
    WHERE table_schema = 'public'
      AND table_name = 'products'
      AND column_name = 'id'
  `;
  const idType = columns[0]?.data_type === "bigint" ? "bigint" : "integer";
  if (idType === "bigint") {
    await sql`
      CREATE TABLE IF NOT EXISTS catalog_product_images (
        product_id BIGINT NOT NULL REFERENCES products (id) ON DELETE CASCADE,
        position SMALLINT NOT NULL CHECK (position IN (2, 3)),
        image_id UUID REFERENCES catalog_images (id) ON DELETE SET NULL,
        url TEXT NOT NULL,
        PRIMARY KEY (product_id, position)
      )
    `;
  } else {
    await sql`
      CREATE TABLE IF NOT EXISTS catalog_product_images (
        product_id INTEGER NOT NULL REFERENCES products (id) ON DELETE CASCADE,
        position SMALLINT NOT NULL CHECK (position IN (2, 3)),
        image_id UUID REFERENCES catalog_images (id) ON DELETE SET NULL,
        url TEXT NOT NULL,
        PRIMARY KEY (product_id, position)
      )
    `;
  }
  await sql`
    CREATE INDEX IF NOT EXISTS catalog_product_images_image_id_idx
      ON catalog_product_images (image_id)
  `;
}

function extraImages(value: ProductRow["extra_images"]) {
  const parsed: unknown =
    typeof value === "string"
      ? (() => {
          try {
            return JSON.parse(value);
          } catch {
            return [];
          }
        })()
      : value;
  if (!Array.isArray(parsed)) return [];
  return parsed.flatMap((image) => {
    if (
      !image ||
      typeof image !== "object" ||
      !("url" in image) ||
      typeof image.url !== "string" ||
      !image.url.trim()
    ) {
      return [];
    }
    const id =
      "id" in image && typeof image.id === "string" && image.id
        ? image.id
        : image.url;
    return [{ id, url: image.url }];
  });
}

export function toProduct(row: ProductRow): ProductRecord {
  const imageUrl = row.images?.trim() ?? "";
  const isImageUrl =
    /^https?:\/\//i.test(imageUrl) ||
    (imageUrl.startsWith("/") && !imageUrl.startsWith("//"));
  const images = isImageUrl
    ? [{ id: row.image_id ?? String(row.id), url: imageUrl }]
    : [];

  return {
    id: String(row.id),
    name: row.name?.trim() ?? "",
    price: Number(row.price ?? 0),
    description: row.description?.trim() ?? "",
    category: row.category?.trim() ?? "",
    images: [...images, ...extraImages(row.extra_images)].slice(0, 3),
  };
}

export function parseProductId(id: string) {
  if (!/^[1-9]\d*$/.test(id)) return null;
  const numericId = Number(id);
  return Number.isSafeInteger(numericId) ? numericId : null;
}

export function errorResponse(message: string, status: number) {
  return Response.json({ error: message }, { status });
}

export function databaseErrorResponse() {
  if (!process.env.DATABASE) {
    return errorResponse(
      "A variável server-side DATABASE não está configurada.",
      503,
    );
  }
  return errorResponse("Não foi possível concluir a operação no catálogo.", 500);
}
