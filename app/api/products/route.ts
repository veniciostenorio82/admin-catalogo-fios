import {
  databaseErrorResponse,
  ensureCatalogSchema,
  getCatalogSql,
  toProduct,
  type ProductRow,
} from "@/lib/server/catalog-db";
import { authorizeAdmin } from "@/lib/server/authorize-admin";
import { MAX_PRODUCT_IMAGES } from "@/lib/catalog-api";

type ProductImageBody = { url: string };

type ProductBody = {
  name?: unknown;
  price?: unknown;
  description?: unknown;
  category?: unknown;
  images?: unknown;
};

function validateProductBody(body: ProductBody, partial = false) {
  const errors: string[] = [];
  const required = (key: keyof ProductBody) =>
    !partial || Object.hasOwn(body, key);

  if (
    required("name") &&
    (typeof body.name !== "string" || !body.name.trim() || body.name.length > 120)
  ) {
    errors.push("Nome obrigatório com até 120 caracteres.");
  }
  if (
    required("price") &&
    (typeof body.price !== "number" ||
      !Number.isFinite(body.price) ||
      body.price < 0)
  ) {
    errors.push("Preço deve ser um número não negativo.");
  }
  if (
    required("description") &&
    (typeof body.description !== "string" || body.description.length > 1000)
  ) {
    errors.push("Descrição deve ter até 1000 caracteres.");
  }
  if (
    required("category") &&
    (typeof body.category !== "string" ||
      !body.category.trim() ||
      body.category.length > 80)
  ) {
    errors.push("Categoria obrigatória com até 80 caracteres.");
  }
  if (required("images")) {
    if (!Array.isArray(body.images) || body.images.length > MAX_PRODUCT_IMAGES) {
      errors.push("Cada peça pode ter no máximo 3 imagens.");
    } else {
      for (const image of body.images) {
        if (
          !image ||
          typeof image !== "object" ||
          !("url" in image) ||
          typeof image.url !== "string" ||
          !/^(https?:\/\/|\/(?!\/))/.test(image.url)
        ) {
          errors.push("Cada imagem deve ter uma URL HTTP(S) ou um caminho local.");
          break;
        }
      }
    }
  }

  return errors;
}

async function readJson(request: Request): Promise<ProductBody | null> {
  try {
    const body: unknown = await request.json();
    return body && typeof body === "object" && !Array.isArray(body)
      ? (body as ProductBody)
      : null;
  } catch {
    return null;
  }
}

export async function GET() {
  try {
    await ensureCatalogSchema();
    const sql = getCatalogSql();
    const result = await sql`
      SELECT id, "productName" AS name, price::text AS price,
             description, images, category,
             (SELECT ci.id::text FROM catalog_images ci
              WHERE ci.url = products.images AND ci.status = 'active'
              ORDER BY ci.created_at DESC LIMIT 1) AS image_id,
             COALESCE((
               SELECT jsonb_agg(
                 jsonb_build_object(
                   'id', COALESCE(cpi.image_id::text, 'product-' || cpi.position::text),
                   'url', cpi.url
                 ) ORDER BY cpi.position
               )
               FROM catalog_product_images cpi
               WHERE cpi.product_id = products.id
             ), '[]'::jsonb) AS extra_images
      FROM products
      ORDER BY id
    `;
    const rows = result as unknown as ProductRow[];
    return Response.json(rows.map(toProduct));
  } catch (error) {
    console.error("Could not list products.", error);
    return databaseErrorResponse();
  }
}

export async function POST(request: Request) {
  const authorizationError = authorizeAdmin(request);
  if (authorizationError) return authorizationError;

  const body = await readJson(request);
  if (!body) return Response.json({ error: "Corpo JSON inválido." }, { status: 400 });
  const errors = validateProductBody(body);
  if (errors.length) return Response.json({ error: errors.join(" ") }, { status: 400 });

  const images = (body.images as ProductImageBody[]).slice(0, 3);
  const imageUrl = images[0]?.url ?? null;
  try {
    await ensureCatalogSchema();
    const sql = getCatalogSql();
    const result = await sql`
      WITH image_data AS (
        SELECT image->>'url' AS url, ordinality AS position
        FROM jsonb_array_elements(${JSON.stringify(images)}::jsonb)
          WITH ORDINALITY AS item(image, ordinality)
      ),
      created AS (
        INSERT INTO products ("productName", price, description, images, category)
        VALUES (${(body.name as string).trim()}, ${body.price as number},
                ${(body.description as string).trim()}, ${imageUrl},
                ${(body.category as string).trim()})
        RETURNING id, "productName" AS name, price::text AS price,
                  description, images, category
      ),
      saved_extra_images AS (
        INSERT INTO catalog_product_images (product_id, position, image_id, url)
        SELECT created.id, image_data.position::smallint,
               (SELECT ci.id FROM catalog_images ci
                WHERE ci.url = image_data.url AND ci.status = 'active'
                ORDER BY ci.created_at DESC LIMIT 1),
               image_data.url
        FROM created CROSS JOIN image_data
        WHERE image_data.position > 1
        RETURNING product_id
      )
      SELECT created.*,
             (SELECT ci.id::text FROM catalog_images ci
              WHERE ci.url = created.images AND ci.status = 'active'
              ORDER BY ci.created_at DESC LIMIT 1) AS image_id,
             COALESCE((
               SELECT jsonb_agg(
                 jsonb_build_object(
                   'id', COALESCE(ci.id::text, 'product-' || image_data.position::text),
                   'url', image_data.url
                 ) ORDER BY image_data.position
               )
               FROM image_data
               LEFT JOIN catalog_images ci
                 ON ci.url = image_data.url AND ci.status = 'active'
               WHERE image_data.position > 1
             ), '[]'::jsonb) AS extra_images
      FROM created
    `;
    const rows = result as unknown as ProductRow[];
    return Response.json(toProduct(rows[0]), { status: 201 });
  } catch (error) {
    console.error("Could not create product.", error);
    return databaseErrorResponse();
  }
}
