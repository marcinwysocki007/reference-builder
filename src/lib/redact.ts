import sharp from "sharp";
import {
  visionDetectPIIBoxes,
  type PIIBox,
  type SupportedImageMime,
} from "./anthropic";
import { namesAgency } from "./agency-name";
import { recognizeWordBoxes, type OCRWord } from "./ocr";
import { locatePIIBoxesViaOCR } from "./pii-locate";

// Finds everything on one page image that must be made unreadable:
//   1. Claude vision names the PII strings (good at meaning, rough on position)
//   2. tesseract returns word boxes (noisy text, exact position)
//   3. both are matched; without OCR we fall back to Claude's rough boxes
// The agency's own name is added from the OCR words.
export async function findRedactions(opts: {
  image: Buffer;
  mediaType: SupportedImageMime;
  caregiverFirstName: string;
}): Promise<PIIBox[]> {
  const claudeBoxes = await visionDetectPIIBoxes({
    imageBuffer: opts.image,
    mediaType: opts.mediaType,
    caregiverFirstName: opts.caregiverFirstName,
  });
  const meta = await sharp(opts.image).metadata();
  let words: OCRWord[];
  try {
    words = await recognizeWordBoxes(
      opts.image,
      meta.width ?? 1,
      meta.height ?? 1,
    );
  } catch (err) {
    console.error("[redact] OCR failed, using Claude boxes:", err);
    return claudeBoxes;
  }
  return [...locatePIIBoxesViaOCR(claudeBoxes, words), ...agencyBoxes(words)];
}

export function agencyBoxes(words: OCRWord[]): PIIBox[] {
  return words
    .filter((w) => namesAgency(w.text))
    .map((w) => ({
      page: 0,
      category: "other",
      excerpt: w.text,
      x: w.x0,
      y: w.y0,
      width: w.x1 - w.x0,
      height: w.y1 - w.y0,
    }));
}
