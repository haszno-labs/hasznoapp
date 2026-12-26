// The pictures of the owner's products for a drawing of BLUE. BLUE names products, never addresses: what it has read
// somewhere must not make the app open one.

/** Name (p<product id>) → data: address, or why not (for BLUE). */
export type ProductPictures = (products: unknown) => Promise<Record<string, string> | string>
