CREATE TABLE IF NOT EXISTS catalog_images (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  public_id TEXT NOT NULL UNIQUE,
  url TEXT NOT NULL,
  mime_type TEXT NOT NULL CHECK (mime_type IN ('image/jpeg', 'image/png', 'image/webp')),
  size BIGINT NOT NULL CHECK (size > 0 AND size <= 5242880),
  status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'deleting')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS catalog_images_created_at_idx
  ON catalog_images (created_at DESC);

CREATE INDEX IF NOT EXISTS products_images_idx
  ON products (images);

DO $$
DECLARE
  id_type text;
BEGIN
  SELECT data_type INTO id_type
  FROM information_schema.columns
  WHERE table_schema = 'public'
    AND table_name = 'products'
    AND column_name = 'id';

  IF to_regclass('public.catalog_product_images') IS NULL THEN
    EXECUTE format(
      'CREATE TABLE catalog_product_images (
        product_id %s NOT NULL REFERENCES products (id) ON DELETE CASCADE,
        position SMALLINT NOT NULL CHECK (position IN (2, 3)),
        image_id UUID REFERENCES catalog_images (id) ON DELETE SET NULL,
        url TEXT NOT NULL,
        PRIMARY KEY (product_id, position)
      )',
      CASE WHEN id_type = 'bigint' THEN 'bigint' ELSE 'integer' END
    );
  END IF;
END $$;

CREATE INDEX IF NOT EXISTS catalog_product_images_image_id_idx
  ON catalog_product_images (image_id);
