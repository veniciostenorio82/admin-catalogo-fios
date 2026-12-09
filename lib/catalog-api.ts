export const PRODUCT_CATEGORIES = [
  "Vestidos", 
  "Tops", 
  "Saias", 
  "Shorts", 
  "Bolsas",
] as const;

export const MAX_PRODUCT_IMAGES = 3;

export type ProductCategory = string;

export type Product = {
  id: string;
  name: string;
  price: number;
  description: string;
  category: ProductCategory;
  images: Array<{ id: string; url: string }>;
};

export type ProductInput = Omit<Product, "id">;

export type CatalogImage = {
  id: string;
  publicId: string;
  url: string;
  mimeType: string;
  size: number;
  createdAt: string;
};

export class CatalogApiError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "CatalogApiError";
  }
}

async function request<T>(
  path: string,
  init?: RequestInit,
): Promise<T> {
  const response = await fetch(path, {
    ...init,
    headers: {
      ...(init?.headers ?? {}),
      ...(init?.body ? { "Content-Type": "application/json" } : {}),
    },
  });

  if (response.status === 204) return undefined as T;
  if (!response.ok) {
    const result = (await response.json()) as { error?: unknown };
    throw new CatalogApiError(
      typeof result.error === "string" && result.error
        ? result.error
        : "A operação do catálogo falhou.",
    );
  }
  return (await response.json()) as T;
}

function serializedImages(images: ProductInput["images"]) {
  if (images.length > MAX_PRODUCT_IMAGES) {
    throw new CatalogApiError("Cada peça pode ter no máximo 3 imagens.");
  }
  return images.map(({ url }) => ({ url }));
}

export async function listProducts(): Promise<Product[]> {
  return request<Product[]>("/api/products");
}

export async function uploadImage(
  file: File,
  token: string,
  purpose = "products",
): Promise<CatalogImage> {
  const formData = new FormData();
  formData.append("file", file);
  formData.append("purpose", purpose);
  const response = await fetch("/api/images", {
    method: "POST",
    headers: { Authorization: `Bearer ${token}` },
    body: formData,
  });

  if (!response.ok) {
    const result = (await response.json()) as { error?: unknown };
    throw new CatalogApiError(
      typeof result.error === "string" && result.error
        ? result.error
        : "O upload da imagem falhou.",
    );
  }
  return (await response.json()) as CatalogImage;
}

export async function deleteImage(id: string, token: string): Promise<void> {
  await request<void>(`/api/images/${encodeURIComponent(id)}`, {
    method: "DELETE",
    headers: { Authorization: `Bearer ${token}` },
  });
}

export async function createProduct(
  product: ProductInput,
  token: string,
): Promise<Product> {
  const images = serializedImages(product.images);
  return request<Product>("/api/products", {
    method: "POST",
    headers: { Authorization: `Bearer ${token}` },
    body: JSON.stringify({ ...product, images }),
  });
}

export async function updateProduct(
  id: string,
  product: Partial<ProductInput>,
  token: string,
): Promise<Product> {
  const body =
    product.images === undefined
      ? product
      : { ...product, images: serializedImages(product.images) };
  return request<Product>(`/api/products/${encodeURIComponent(id)}`, {
    method: "PATCH",
    headers: { Authorization: `Bearer ${token}` },
    body: JSON.stringify(body),
  });
}

export async function deleteProduct(id: string, token: string): Promise<void> {
  await request<void>(`/api/products/${encodeURIComponent(id)}`, {
    method: "DELETE",
    headers: { Authorization: `Bearer ${token}` },
  });
}
