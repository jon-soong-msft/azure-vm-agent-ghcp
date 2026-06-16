// One-time extraction of the Azure guides PDF into Markdown so the Copilot
// agent/skill can read it reliably as text (binary PDFs are not reliably
// readable by the agent). Re-run with `npm run extract-pdf` if the PDF changes.
//
// Usage:
//   node scripts/extract-pdf.mjs [inputPdf] [outputMd]
// Defaults:
//   input  = documents/azure_guides.pdf
//   output = skills/azure-vm-ops/azure_guides.md

import { readFile, writeFile, mkdir } from "node:fs/promises";
import { existsSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

// Import the implementation directly. The package's index.js runs a debug
// block that reads a bundled test PDF when imported, which throws in many
// setups; importing lib/pdf-parse.js avoids that.
import pdfParse from "pdf-parse/lib/pdf-parse.js";

const __dirname = dirname(fileURLToPath(import.meta.url));
const repoRoot = resolve(__dirname, "..");

const inputPath = resolve(repoRoot, process.argv[2] ?? "documents/azure_guides.pdf");
const outputPath = resolve(repoRoot, process.argv[3] ?? "skills/azure-vm-ops/azure_guides.md");

/**
 * Light cleanup of raw PDF text:
 * - normalize Windows/Mac line endings
 * - de-hyphenate words split across line breaks
 * - collapse 3+ blank lines into a single blank line
 * - trim trailing spaces
 */
function cleanText(raw) {
  return raw
    .replace(/\r\n?/g, "\n")
    .replace(/([A-Za-z])-\n([a-z])/g, "$1$2")
    .replace(/[ \t]+\n/g, "\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

async function main() {
  if (!existsSync(inputPath)) {
    console.error(
      `No source document found at: ${inputPath}\n` +
        "Supply your own PDF (see documents/README.md), then re-run " +
        "`npm run extract-pdf`. The agent works without a knowledge base; " +
        "it just won't answer document-grounded questions until one exists."
    );
    process.exitCode = 1;
    return;
  }

  console.log(`Reading PDF: ${inputPath}`);
  const buffer = await readFile(inputPath);

  const data = await pdfParse(buffer);
  const cleaned = cleanText(data.text ?? "");

  if (cleaned.length < 200) {
    console.warn(
      "WARNING: Extracted text is very short. The PDF may be image-based " +
        "(scanned) and require OCR, or use a different extraction tool."
    );
  }

  const header = [
    "<!--",
    "  AUTO-GENERATED from documents/azure_guides.pdf by scripts/extract-pdf.mjs.",
    "  Do not edit by hand; re-run `npm run extract-pdf` to regenerate.",
    `  Pages: ${data.numpages ?? "unknown"} | Extracted: ${new Date().toISOString()}`,
    "-->",
    "",
    "# Azure Guides (extracted reference)",
    "",
  ].join("\n");

  await mkdir(dirname(outputPath), { recursive: true });
  await writeFile(outputPath, `${header}${cleaned}\n`, "utf8");

  console.log(`Pages parsed : ${data.numpages ?? "unknown"}`);
  console.log(`Characters   : ${cleaned.length}`);
  console.log(`Wrote        : ${outputPath}`);
}

main().catch((err) => {
  console.error("Extraction failed:", err.message);
  process.exitCode = 1;
});
