import { authorizeAdmin } from "@/lib/server/authorize-admin";
import {
  IMAGE_PURPOSES,
  ImageServiceError,
  MAX_IMAGE_SIZE,
  listImages,
  uploadImage,
  type ImagePurpose,
} from "@/lib/server/services/image.service";
import { errorResponse } from "@/lib/server/catalog-db";

function isImagePurpose(value: FormDataEntryValue | null): value is ImagePurpose {
  return (
    typeof value === "string" &&
    IMAGE_PURPOSES.some((purpose) => purpose === value)
  );
}

export async function GET() {
  try {
    return Response.json(await listImages());
  } catch (error) {
    console.error("Could not list catalog images.", error);
    return errorResponse(
      "Não foi possível recuperar as imagens cadastradas.",
      500,
    );
  }
}

export async function POST(request: Request) {
  const authorizationError = authorizeAdmin(request);
  if (authorizationError) return authorizationError;

  const contentLength = Number(request.headers.get("content-length"));
  if (
    Number.isFinite(contentLength) &&
    contentLength > MAX_IMAGE_SIZE + 64 * 1024
  ) {
    return errorResponse("A imagem deve ter no máximo 5 MB.", 413);
  }

  let formData: FormData;
  try {
    formData = await request.formData();
  } catch {
    return errorResponse("Envie um formulário multipart válido.", 400);
  }

  const file = formData.get("file");
  if (!(file instanceof File)) {
    return errorResponse("O campo file deve conter uma imagem.", 400);
  }
  const purposeValue = formData.get("purpose") ?? "products";
  if (!isImagePurpose(purposeValue)) {
    return errorResponse("Finalidade da imagem inválida.", 400);
  }

  try {
    return Response.json(
      await uploadImage(file, purposeValue),
      { status: 201 },
    );
  } catch (error) {
    if (error instanceof ImageServiceError) {
      return errorResponse(error.message, error.status);
    }
    console.error("Could not upload catalog image.", error);
    return errorResponse("Não foi possível armazenar a imagem.", 500);
  }
}
