# Admin Catálogo

Painel administrativo para o catálogo de peças Fios na Areia, construído com Next.js App Router, React e TypeScript.

## Desenvolvimento

```bash
npm run dev
```

## API e configuração

O servidor usa a conexão PostgreSQL configurada em `DATABASE` (somente server-side) e expõe:

- `GET /api/products` — lista as peças;
- `POST /api/products` — cria uma peça;
- `PATCH /api/products/:id` — atualiza campos enviados;
- `DELETE /api/products/:id` — exclui a peça.
- `POST /api/images` — recebe `multipart/form-data` (`file` e, opcionalmente, `purpose`: `products`, `categories` ou `banners`) e exige `Authorization: Bearer <ADMIN_API_TOKEN>`;
- `GET /api/images` — lista os metadados das imagens;
- `DELETE /api/images/:id` — exclui uma imagem pelo UUID registrado no banco e exige o token administrativo.

As rotas do catálogo usam as colunas existentes `id`, `"productName"`, `price`, `description`, `images` e `category` da tabela `products`. A coluna `images` continua armazenando a URL da primeira imagem, preservando registros e compatibilidade com URLs já cadastradas. A segunda e a terceira imagens são associadas pela tabela `catalog_product_images`. Metadados de arquivos novos são salvos em `catalog_images`; os arquivos binários ficam exclusivamente no Cloudinary.

Antes de usar a API de imagens, execute a migration aditiva `migrations/001_create_catalog_images.sql` no NeonDB. Se a versão anterior dessa migration já tiver sido aplicada, execute-a novamente para criar a tabela de imagens adicionais; os comandos são idempotentes e preservam os dados existentes. Cada peça pode ter até 3 imagens. Upload aceita JPEG, PNG e WebP, com limite de 5 MB por imagem. Configure `CLOUDINARY_CLOUD_NAME`, `CLOUDINARY_API_KEY` e `CLOUDINARY_API_SECRET` somente no ambiente server-side.

Listagem de produtos e imagens não exige token; operações de escrita exigem `ADMIN_API_TOKEN` no servidor e o mesmo token deve ser informado no campo do painel. O token digitado permanece apenas na memória da página e não é registrado em logs. A interface suporta envio de arquivo e mantém compatibilidade para URLs já utilizadas; as categorias existentes são preservadas na edição.

Não há gravação simulada nem acesso do navegador ao banco de dados. Configure `DATABASE`, `ADMIN_API_TOKEN` e as variáveis do Cloudinary no ambiente do servidor; não use prefixo `NEXT_PUBLIC_` nem inclua valores secretos no repositório.

## Verificação

```bash
npm run lint
npm run build
```
