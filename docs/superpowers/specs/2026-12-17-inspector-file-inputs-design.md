# Inspector File Inputs Design

Chat users can attach text-based PDFs, DOCX, Markdown, CSV, and JSON alongside the existing UTF-8 INI and TXT attachments. Keep the existing composer picker and filename chips. Extract text locally, send it only with the submitted message, and keep it in chat history as attachment content. Only INI and TXT remain eligible for Script Audit bundle validation. A mixed batch containing an invalid document must leave the previous draft unchanged.

Support selectable PDF text and DOCX body text, not OCR, layouts, embedded media, spreadsheets, or legacy Office binaries. Cap Chat at 16 attachments, 10 MiB per input, 20 MiB per selection, and 1 MiB of extracted text per draft. Preserve the existing limits for bundle scripts and bound PDF page count and expanded DOCX content before accepting them. Show readable errors for encrypted, corrupt, empty, or oversize documents. Ignore embedded links and document actions.

Tools uses the JSON Schema property extension `"x-inspector-text-upload": true` on non-enum strings. It offers **Upload text** for one UTF-8 TXT, LOG, INI, MD, CSV, or JSON file up to 1,000,000 bytes. Import replaces the editable argument without running the tool. Script Audit advertises the extension on the troubleshooting log; the existing **Upload log** and bundle controls remain compatible with older servers.

## Approaches

- Browser-side text extraction is the approved approach. It works with the current text-based model requests and does not need a file service or provider-specific upload support. It does not preserve layout or images.
- Provider-native uploads could retain more document fidelity, but require provider-specific work and a separate file transfer lifecycle.
- Explicit property markers are the approved Tools approach. Inferring from names or string type alone would show upload controls for paths, IDs, and other arguments that do not accept file contents.
