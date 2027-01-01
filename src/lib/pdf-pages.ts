import path from "node:path";

// Longest edge of a rendered page, about 200 dpi on A4.
const MAX_EDGE_PX = 2340;

export interface RenderedPage {
  jpeg: Buffer;
  // Page size in PDF points, as displayed (rotation applied).
  width: number;
  height: number;
}

// Renders each page of a PDF to a JPEG. Exports contain these images, never the
// original PDF page.
export async function renderPdfPages(pdfBuf: Buffer): Promise<RenderedPage[]> {
  const pdfjs = await import("pdfjs-dist/legacy/build/pdf.mjs");
  const assets = path.join(process.cwd(), "node_modules", "pdfjs-dist");
  const doc = await pdfjs.getDocument({
    data: new Uint8Array(pdfBuf),
    isEvalSupported: false,
    disableFontFace: true,
    useSystemFonts: false,
    standardFontDataUrl: path.join(assets, "standard_fonts") + path.sep,
    cMapUrl: path.join(assets, "cmaps") + path.sep,
    cMapPacked: true,
  }).promise;

  try {
    const factory = doc.canvasFactory as {
      create(w: number, h: number): {
        canvas: { toBuffer(mime: "image/jpeg", quality?: number): Buffer };
        context: CanvasRenderingContext2D;
      };
    };
    const pages: RenderedPage[] = [];
    for (let n = 1; n <= doc.numPages; n++) {
      const page = await doc.getPage(n);
      const size = page.getViewport({ scale: 1 });
      const scale = MAX_EDGE_PX / Math.max(size.width, size.height);
      const viewport = page.getViewport({ scale });
      const { canvas, context } = factory.create(
        Math.ceil(viewport.width),
        Math.ceil(viewport.height),
      );
      await page.render({
        canvasContext: context,
        viewport,
        background: "#ffffff",
      }).promise;
      pages.push({
        jpeg: canvas.toBuffer("image/jpeg", 88),
        width: size.width,
        height: size.height,
      });
      page.cleanup();
    }
    return pages;
  } finally {
    await doc.destroy();
  }
}
