import { NextRequest, NextResponse } from "next/server";
import sharp from "sharp";
import { prisma } from "@/lib/prisma";
import { extractText } from "@/lib/extract-text";
import {
  translateToGerman,
  generateAgencyAttestation,
  extractMetadata,
  visionExtractAndOrient,
  visionDetectDocumentBounds,
  type SupportedImageMime,
} from "@/lib/anthropic";
import { readFile, writeFile } from "@/lib/storage";
import { findRedactions } from "@/lib/redact";
import { renderPdfPages } from "@/lib/pdf-pages";
import { extractLargestImageFromPDF } from "@/lib/pdf-extract-image";
import {
  enhanceDocument,
  autoCropToDocument,
  softVignetteBackground,
} from "@/lib/image";

interface RouteCtx { params: Promise<{ id: string }> }

export const runtime = "nodejs";
export const maxDuration = 300;

// POST /api/documents/:id/process
// body (optional):
//   { steps: ["ocr","metadata","translate","attest","pii"], force: bool }
export async function POST(req: NextRequest, { params }: RouteCtx) {
  const { id } = await params;
  const body = await req.json().catch(() => ({}));
  const steps: string[] = body.steps ?? ["ocr", "metadata", "translate", "attest", "pii"];
  const force: boolean = !!body.force;

  const doc = await prisma.document.findUnique({
    where: { id },
    include: { caregiver: true },
  });
  if (!doc) return NextResponse.json({ error: "not_found" }, { status: 404 });

  await prisma.document.update({ where: { id }, data: { status: "PROCESSING", error: null } });

  try {
    let ocrText = doc.ocrText ?? "";

    // Image-PDFs (phone photo wrapped in a PDF, no text layer) need the same
    // crop + rotate + enhance + vision pipeline as plain image uploads —
    // otherwise they end up in the export sideways and faint. Convert to
    // JPEG once, update the doc record, and the rest of the pipeline treats
    // it as an image from here on.
    if (doc.originalMime === "application/pdf" && (force || !ocrText)) {
      try {
        const buf = await readFile(doc.originalPath);
        const probeText = await extractText({
          path: doc.originalPath,
          mime: doc.originalMime,
        });
        const trimmedLen = probeText.replace(/\s+/g, "").length;
        if (trimmedLen < 80) {
          const extracted = await extractLargestImageFromPDF(buf);
          if (extracted) {
            // 1. Crop to document edges (excludes desk, binder, sleeve, etc.)
            const bounds = await visionDetectDocumentBounds({
              imageBuffer: extracted,
              mediaType: "image/jpeg",
            }).catch(() => null);
            const cropped = await autoCropToDocument(extracted, bounds);
            // 2. Enhance contrast / sharpen for legibility.
            const enhanced = await enhanceDocument(cropped);
            // 3. Soft cream vignette to fade any remaining background.
            const finished = await softVignetteBackground(enhanced);
            const newPath = doc.originalPath.replace(/\.pdf$/i, ".jpg");
            await writeFile(newPath, finished);
            await prisma.document.update({
              where: { id },
              data: {
                originalPath: newPath,
                originalMime: "image/jpeg",
              },
            });
            doc.originalPath = newPath;
            doc.originalMime = "image/jpeg";
          }
        }
      } catch (err) {
        console.error("[process] image-pdf conversion failed:", err);
      }
    }

    // Direct image uploads (and reprocessed PDFs already converted to JPEG):
    // try crop, then always apply the cream vignette so any leftover desk /
    // binder / paper edges fade away. Idempotent on reprocess.
    if (doc.originalMime.startsWith("image/") && (force || !ocrText)) {
      try {
        const buf = await readFile(doc.originalPath);
        const mediaType = (
          ["image/jpeg", "image/png", "image/gif", "image/webp"].includes(
            doc.originalMime,
          )
            ? doc.originalMime
            : "image/jpeg"
        ) as SupportedImageMime;
        const bounds = await visionDetectDocumentBounds({
          imageBuffer: buf,
          mediaType,
        }).catch(() => null);
        const cropped = await autoCropToDocument(buf, bounds);
        const finished = await softVignetteBackground(cropped);
        await writeFile(doc.originalPath, finished);
      } catch (err) {
        console.error("[process] background polish failed:", err);
      }
    }

    if (steps.includes("ocr") && (!ocrText || force)) {
      if (doc.originalMime.startsWith("image/")) {
        // For photographed paper docs we use Claude vision: dramatically
        // better than tesseract on noisy phone scans, and it also tells us
        // whether the image needs rotation to be upright.
        const buf = await readFile(doc.originalPath);
        const mediaType = (
          ["image/jpeg", "image/png", "image/gif", "image/webp"].includes(
            doc.originalMime,
          )
            ? doc.originalMime
            : "image/jpeg"
        ) as SupportedImageMime;
        const vision = await visionExtractAndOrient({
          imageBuffer: buf,
          mediaType,
        });
        if (vision.rotation !== 0) {
          const rotated = await sharp(buf)
            .rotate(vision.rotation)
            .jpeg({ quality: 92, mozjpeg: true })
            .toBuffer();
          await writeFile(doc.originalPath, rotated);
        }
        ocrText = vision.text;
      } else {
        ocrText = await extractText({
          path: doc.originalPath,
          mime: doc.originalMime,
        });
      }
      await prisma.document.update({
        where: { id },
        data: { ocrText },
      });
    }

    if (steps.includes("metadata") && ocrText) {
      const meta = await extractMetadata(ocrText);
      // Auto-uploaded docs get their title derived from the filename — always
      // let AI-extracted metadata win on the first processing pass. Manual
      // edits via PATCH happen after this step, so they're never overwritten.
      await prisma.document.update({
        where: { id },
        data: {
          ...(meta.title && { title: meta.title }),
          ...(meta.issuedBy && (!doc.issuedBy || force) && { issuedBy: meta.issuedBy }),
          ...(meta.issuedAt &&
            (!doc.issuedAt || force) && {
              issuedAt: safeDate(meta.issuedAt),
            }),
          ...(meta.trainingTopic && (!doc.trainingTopic || force) && {
            trainingTopic: meta.trainingTopic,
          }),
          ...(meta.language && (!doc.originalLang || force) && {
            originalLang: meta.language,
          }),
        },
      });
    }

    if (steps.includes("translate") && ocrText) {
      const langNow = (await prisma.document.findUnique({ where: { id } }))?.originalLang;
      if (langNow !== "de" && (!doc.translationText || force)) {
        const translated = await translateToGerman(ocrText);
        await prisma.document.update({
          where: { id },
          data: { translationText: translated },
        });
      }
    }

    if (steps.includes("attest") && (!doc.agencyAttestation || force)) {
      const att = await generateAgencyAttestation({
        type: doc.type,
        issuedBy: doc.issuedBy,
        trainingTopic: doc.trainingTopic,
        text: ocrText,
      });
      await prisma.document.update({
        where: { id },
        data: { agencyAttestation: att },
      });
    }

    if (steps.includes("pii")) {
      // Always replace AI-source boxes — vision detection is the new source
      // of truth. Manual boxes (source="manual") are preserved.
      await prisma.redactionBox.deleteMany({
        where: { documentId: id, source: "ai" },
      });

      // A PDF is checked page by page, as the same images that are exported.
      const buf = await readFile(doc.originalPath);
      const pages =
        doc.originalMime === "application/pdf"
          ? (await renderPdfPages(buf)).map((p) => p.jpeg)
          : [buf];
      const mediaType = (
        ["image/png", "image/gif", "image/webp"].includes(doc.originalMime)
          ? doc.originalMime
          : "image/jpeg"
      ) as SupportedImageMime;
      for (const [page, image] of pages.entries()) {
        const boxes = await findRedactions({
          image,
          mediaType,
          caregiverFirstName: doc.caregiver.firstName,
        });
        await prisma.redactionBox.createMany({
          data: boxes.map((b) => ({
            documentId: id,
            page,
            x: b.x,
            y: b.y,
            width: b.width,
            height: b.height,
            source: "ai",
            approved: true,
            reason: `[${b.category}] ${b.excerpt}`,
          })),
        });
      }
    }

    const final = await prisma.document.update({
      where: { id },
      data: { status: "READY" },
      include: { redactionBoxes: true },
    });
    return NextResponse.json({ document: final });
  } catch (err) {
    console.error("[process]", err);
    await prisma.document.update({
      where: { id },
      data: { status: "ERROR", error: String(err) },
    });
    return NextResponse.json({ error: "processing_failed", message: String(err) }, { status: 500 });
  }
}

function safeDate(s: string): Date | null {
  const d = new Date(s);
  return isNaN(d.getTime()) ? null : d;
}
