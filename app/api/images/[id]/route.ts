import { authorizeAdmin } from "@/lib/server/authorize-admin";
import { deleteImage, ImageServiceError } from "@/lib/server/services/image.service";
import { errorResponse } from "@/lib/server/catalog-db";

const UUID_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

export async function DELETE(
  request: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  const authorizationError = authorizeAdmin(request);
  if (authorizationError) return authorizationError;

  const { id } = await params;
  if (!UUID_PATTERN.test(id)) {
    return errorResponse("Identificador de imagem inválido.", 400);
  }

  try {
    const deleted = await deleteImage(id);
    return deleted
      ? new Response(null, { status: 204 })
      : errorResponse("Imagem não encontrada.", 404);
  } catch (error) {
    if (error instanceof ImageServiceError) {
      return errorResponse(error.message, error.status);
    }
    console.error("Could not delete catalog image.", error);
    return errorResponse(
      "Não foi possível concluir a exclusão da imagem. A operação pode ser repetida.",
      500,
    );
  }
}
