# Knowledge base source (user-supplied)

This folder holds the **source document** that becomes the agent's knowledge
base. It is intentionally **not** included in this repository — you supply your
own so the project carries no third-party copyrighted content.

## How to use

1. Place a PDF here named `azure_guides.pdf` (any Azure reference you have the
   right to use — e.g. your own notes, public Microsoft Learn exports, or another
   openly licensed document).
2. From the repo root, run:

   ```powershell
   npm install
   npm run extract-pdf
   ```

   This generates `skills/azure-vm-ops/azure_guides.md`, which the agent reads.

You can also point the extractor at any path:

```powershell
node scripts/extract-pdf.mjs path/to/your.pdf skills/azure-vm-ops/azure_guides.md
```

> The agent still works without a knowledge base — it just won't answer
> document-grounded questions until you provide one. All VM diagnostics and
> remediation features work regardless.

PDFs in this folder are git-ignored so you never accidentally commit copyrighted
material.
