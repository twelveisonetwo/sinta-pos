export const PRODUCT_IMAGE_BUCKET = "product-images";

export function productImageUrl(path: string | null | undefined): string | null {
  if (!path) return null;
  // Built-in pictures shipped with the app (public/products/...).
  if (path.startsWith("/")) return path;
  const base = process.env.NEXT_PUBLIC_SUPABASE_URL;
  if (!base) return null;
  return `${base}/storage/v1/object/public/${PRODUCT_IMAGE_BUCKET}/${path.split("/").map(encodeURIComponent).join("/")}`;
}
