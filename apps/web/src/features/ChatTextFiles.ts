import { mergeBundleScripts, readUtf8, type BundleScript } from "./BundleScriptUpload.js";

export type ChatTextFile = { name: string; text: string };

export const chatTextAccept = ".ini,.txt,.md,.csv,.json,.pdf,.docx";
export const isBundleScriptName = (name: string) => /\.(ini|txt)$/i.test(name);
const maxTextBytes = 1_048_576;
const maxFileBytes = 10 * maxTextBytes;
const encoder = new TextEncoder();

async function readPdf(file: File) {
  const data = new Uint8Array(await file.arrayBuffer());
  if (!new TextDecoder().decode(data.subarray(0, 1024)).includes("%PDF-")) throw new Error("Invalid PDF header.");
  const [{ getDocument, GlobalWorkerOptions }, { default: workerUrl }] = await Promise.all([
    import("pdfjs-dist"),
    import("pdfjs-dist/build/pdf.worker.mjs?url"),
  ]);
  GlobalWorkerOptions.workerSrc = workerUrl;
  const task = getDocument({ data, stopAtErrors: true, enableXfa: false });
  let timeout: ReturnType<typeof setTimeout> | undefined;

  async function extract() {
    const pdf = await task.promise;
    if (pdf.numPages > 100) throw new Error("PDFs must have no more than 100 pages.");
    const text: string[] = [];
    let bytes = 0;
    for (let index = 1; index <= pdf.numPages; index += 1) {
      const page = await pdf.getPage(index);
      const reader = page.streamTextContent().getReader();
      if (index > 1) {
        text.push("\n\n");
        bytes += 2;
      }
      while (true) {
        const chunk = await reader.read();
        if (chunk.done) break;
        const items = chunk.value.items as Array<{ str?: string; hasEOL?: boolean }>;
        for (const { str, hasEOL } of items) {
          if (!str && !hasEOL) continue;
          const line = `${str ?? ""}${hasEOL ? "\n" : " "}`;
          bytes += encoder.encode(line).byteLength;
          if (bytes > maxTextBytes) throw new Error("The PDF contains more than 1 MiB of text.");
          text.push(line);
        }
      }
    }
    const result = text.join("").trim();
    if (!result) throw new Error("No selectable text was found. Scanned PDFs need OCR before upload.");
    return result;
  }

  try {
    return await Promise.race([extract(), new Promise<never>((_, reject) => {
      timeout = setTimeout(() => reject(new Error("PDF text extraction timed out.")), 20_000);
    })]);
  } catch (cause) {
    if (cause instanceof Error && cause.name === "PasswordException") throw new Error("Password-protected PDFs are not supported.");
    throw cause;
  } finally {
    clearTimeout(timeout);
    await task.destroy().catch(() => undefined);
  }
}

async function readDocx(file: File) {
  const { BlobReader, ZipReader } = await import("@zip.js/zip.js");
  const archive = new ZipReader(new BlobReader(file), { useWebWorkers: false });
  const maxXmlBytes = 4 * maxTextBytes;
  const decoder = new TextDecoder("utf-8", { fatal: true });
  const chunks: string[] = [];
  let bytes = 0;
  let found = false;
  try {
    for await (const entry of archive.getEntriesGenerator()) {
      if (entry.filename !== "word/document.xml" || entry.directory) continue;
      if (entry.encrypted) throw new Error("Password-protected DOCX files are not supported.");
      if (entry.uncompressedSize > maxXmlBytes) throw new Error("The DOCX body is too large to extract.");
      await entry.getData(new WritableStream<Uint8Array>({
        write(chunk) {
          bytes += chunk.byteLength;
          if (bytes > maxXmlBytes) throw new Error("The DOCX body is too large to extract.");
          chunks.push(decoder.decode(chunk, { stream: true }));
        },
      }), { checkCrc32: true });
      found = true;
      break;
    }
  } finally {
    await archive.close();
  }
  if (!found) throw new Error("The DOCX has no main document body.");

  const source = chunks.join("") + decoder.decode();
  if (source.includes("<!DOCTYPE")) throw new Error("Invalid DOCX document XML.");
  const xml = new DOMParser().parseFromString(source, "application/xml");
  const namespace = xml.documentElement.namespaceURI;
  if (namespace !== "http://schemas.openxmlformats.org/wordprocessingml/2006/main"
    && namespace !== "http://purl.oclc.org/ooxml/wordprocessingml/main") throw new Error("Invalid DOCX document XML.");
  const body = xml.getElementsByTagNameNS(namespace, "body")[0];
  if (!body) throw new Error("The DOCX has no main document body.");
  const walker = xml.createTreeWalker(body, NodeFilter.SHOW_ELEMENT | NodeFilter.SHOW_TEXT | NodeFilter.SHOW_CDATA_SECTION);
  const parts: string[] = [];
  let textBytes = 0;
  for (let node = walker.nextNode(); node; node = walker.nextNode()) {
    let part = "";
    if (node instanceof Element && node.namespaceURI === namespace) {
      if ((node.localName === "p" && parts.length) || node.localName === "br" || node.localName === "cr") part = "\n";
      if (node.localName === "tab") part = "\t";
    } else if (node instanceof CharacterData && node.parentElement?.namespaceURI === namespace && node.parentElement.localName === "t") {
      part = node.data;
    }
    if (!part) continue;
    textBytes += encoder.encode(part).byteLength;
    if (textBytes > maxTextBytes) throw new Error("The DOCX contains more than 1 MiB of text.");
    parts.push(part);
  }
  const text = parts.join("");
  if (!text.trim()) throw new Error("No text was found in the DOCX body.");
  return text;
}

async function readDocument(file: File) {
  const name = file.name.toLowerCase();
  try {
    if (name.endsWith(".pdf")) return await readPdf(file);
    if (name.endsWith(".docx")) return await readDocx(file);
    const text = await readUtf8(file);
    if (!text.trim()) throw new Error("No text was found.");
    return text;
  } catch (cause) {
    throw new Error(`Could not import ${file.name}: ${cause instanceof Error ? cause.message : "Unreadable document."}`);
  }
}

export async function mergeChatTextFiles(current: ChatTextFile[], scripts: BundleScript[], selected: File[]) {
  if (selected.some((file) => file.size > maxFileBytes)
    || selected.reduce((sum, file) => sum + file.size, 0) > 2 * maxFileBytes) {
    throw new Error("Choose files up to 10 MiB each and 20 MiB per selection.");
  }
  if (selected.some(({ name }) => !chatTextAccept.split(",").some((extension) => name.toLowerCase().endsWith(extension)))) {
    throw new Error("Choose an INI, TXT, Markdown, CSV, JSON, PDF, or DOCX file.");
  }
  const incoming = new Map(selected.map((file) => [file.name.toLowerCase(), file]));
  const retained = new Map(current.map((file) => [file.name.toLowerCase(), file]));
  if (new Set([...retained.keys(), ...incoming.keys()]).size > 16) throw new Error("Choose up to 16 chat files.");

  const nextScripts = await mergeBundleScripts(scripts, [...incoming.values()].filter(({ name }) => isBundleScriptName(name)));
  const byName = new Map(nextScripts.map((file) => [file.name.toLowerCase(), file]));
  let bytes = [...retained].reduce((sum, [name, file]) => sum + (incoming.has(name) ? 0 : encoder.encode(file.text).byteLength), 0);
  for (const [name, file] of incoming) {
    const decoded = byName.get(name) ?? { name: file.name, text: await readDocument(file) };
    bytes += encoder.encode(decoded.text).byteLength;
    if (bytes > maxTextBytes) throw new Error("Chat attachments must total no more than 1 MiB of extracted text.");
    retained.set(name, decoded);
  }
  return { files: [...retained.values()], scripts: nextScripts };
}
