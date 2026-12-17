import { useLayoutEffect, useRef, useState } from "react";
import { Paperclip } from "lucide-react";
import { Button } from "@/client/components/ui/button";

export type BundleScript = { name: string; text: string };
type ScriptAuditUploadField = "files" | "bundle" | "comparison" | "log";
const maxLogBytes = 1_000_000;

async function readUtf8(file: File) {
  try {
    return new TextDecoder("utf-8", { fatal: true, ignoreBOM: true }).decode(await file.arrayBuffer());
  } catch {
    throw new Error(`Could not read ${file.name} as UTF-8 text.`);
  }
}

export async function mergeBundleScripts(current: BundleScript[], selected: File[]) {
  if (selected.some((file) => !/\.(ini|txt)$/i.test(file.name))) {
    throw new Error("Choose .ini or .txt scripts.");
  }
  const next = new Map<string, BundleScript | File>(current.map((file) => [file.name.toLowerCase(), file]));
  for (const file of selected) next.set(file.name.toLowerCase(), file);
  const encoder = new TextEncoder();
  const files = [...next.values()];
  if (files.length > 16 || files.reduce((total, file) =>
    total + (file instanceof File ? file.size : encoder.encode(file.text).byteLength), 0) > 1_048_576) {
    throw new Error("Choose up to 16 scripts totaling no more than 1 MiB.");
  }
  return Promise.all(files.map(async (file) =>
    file instanceof File ? { name: file.name, text: await readUtf8(file) } : file));
}

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isBundleScript(value: unknown): value is BundleScript {
  return isObject(value) && typeof value.name === "string" && typeof value.text === "string";
}

async function importFiles(field: ScriptAuditUploadField, value: string, selected: File[]) {
  if (field === "log") {
    const [file] = selected;
    if (selected.length !== 1 || !/\.(log|txt)$/i.test(file.name)) {
      throw new Error("Choose one .log or .txt file.");
    }
    if (file.size > maxLogBytes) throw new Error("Choose a log no larger than 1,000,000 bytes.");
    return readUtf8(file);
  }

  let request: unknown;
  try {
    request = value.trim() ? JSON.parse(value) : field === "files" ? [] : {};
  } catch {
    throw new Error(`Fix the JSON in ${field} before adding scripts.`);
  }
  if (field === "files") {
    if (!Array.isArray(request) || !request.every(isBundleScript)) {
      throw new Error("Existing files must be an array of objects with name and text strings.");
    }
    return JSON.stringify(await mergeBundleScripts(request, selected), null, 2);
  }

  if (!isObject(request)) throw new Error(`${field} must be a JSON object.`);
  const bundle = field === "bundle" ? request : request.bundle === undefined ? {} : request.bundle;
  if (!isObject(bundle)) throw new Error("comparison.bundle must be a JSON object.");
  const current = bundle.files === undefined ? [] : bundle.files;
  if (!Array.isArray(current) || !current.every(isBundleScript)) {
    throw new Error("Existing files must be an array of objects with name and text strings.");
  }
  const files = await mergeBundleScripts(current, selected);
  const updated = { ...bundle, files };
  return JSON.stringify(field === "bundle" ? updated : { ...request, bundle: updated }, null, 2);
}

export function ScriptAuditFileUpload({ field, value, disabled, onChange }: {
  field: ScriptAuditUploadField;
  value: string;
  disabled: boolean;
  onChange: (value: string) => void;
}) {
  const picker = useRef<HTMLInputElement>(null);
  const editorVersion = useRef(0);
  const [reading, setReading] = useState(false);
  const [error, setError] = useState("");
  const isLog = field === "log";

  useLayoutEffect(() => {
    editorVersion.current += 1;
  }, [value, disabled]);

  async function loadFiles(selected: File[]) {
    if (!selected.length || reading || disabled) return;
    setError("");
    const version = editorVersion.current;
    setReading(true);
    try {
      const nextValue = await importFiles(field, value, selected);
      if (!picker.current) return;
      if (editorVersion.current !== version) {
        throw new Error(isLog ? "The log changed while reading the file. Upload it again to replace the current value."
          : "JSON changed while reading scripts. Add them again to use the latest values.");
      }
      onChange(nextValue);
    } catch (cause) {
      if (picker.current) setError(cause instanceof Error ? cause.message : "Could not read the selected files.");
    } finally {
      if (picker.current) setReading(false);
    }
  }

  return (
    <div className="space-y-1">
      <input ref={picker} type="file" accept={isLog ? ".log,.txt" : ".ini,.txt"} multiple={!isLog} hidden onChange={(event) => {
        const selected = Array.from(event.currentTarget.files ?? []);
        event.currentTarget.value = "";
        void loadFiles(selected);
      }} />
      <Button type="button" variant="outline" size="sm" disabled={disabled || reading} onClick={() => picker.current?.click()}>
        <Paperclip aria-hidden="true" /> {isLog ? "Upload log" : "Add scripts"}
      </Button>
      {reading && <p role="status" className="text-xs text-muted-foreground">{isLog ? "Reading log..." : "Reading scripts..."}</p>}
      {error && <p role="alert" className="break-words text-xs text-destructive">{error}</p>}
    </div>
  );
}