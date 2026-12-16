import { useLayoutEffect, useRef, useState } from "react";
import { Paperclip } from "lucide-react";
import { Button } from "@/client/components/ui/button";

export type BundleScript = { name: string; text: string };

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
  const decoder = new TextDecoder("utf-8", { fatal: true, ignoreBOM: true });
  return Promise.all(files.map(async (file) => {
    if (!(file instanceof File)) return file;
    try {
      return { name: file.name, text: decoder.decode(await file.arrayBuffer()) };
    } catch {
      throw new Error(`Could not read ${file.name} as UTF-8 text.`);
    }
  }));
}

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isBundleScript(value: unknown): value is BundleScript {
  return isObject(value) && typeof value.name === "string" && typeof value.text === "string";
}

export function BundleScriptUpload({ field, value, disabled, onChange }: {
  field: "bundle" | "comparison";
  value: string;
  disabled: boolean;
  onChange: (value: string) => void;
}) {
  const picker = useRef<HTMLInputElement>(null);
  const editorVersion = useRef(0);
  const [reading, setReading] = useState(false);
  const [error, setError] = useState("");

  useLayoutEffect(() => {
    editorVersion.current += 1;
  }, [value, disabled]);

  async function addScripts(selected: File[]) {
    if (!selected.length || reading || disabled) return;
    setError("");
    const version = editorVersion.current;
    setReading(true);
    try {
      let request: unknown;
      try {
        request = value.trim() ? JSON.parse(value) : {};
      } catch {
        throw new Error(`Fix the JSON in ${field} before adding scripts.`);
      }
      if (!isObject(request)) throw new Error(`${field} must be a JSON object.`);
      const bundle = field === "bundle" ? request : request.bundle === undefined ? {} : request.bundle;
      if (!isObject(bundle)) throw new Error("comparison.bundle must be a JSON object.");
      const current = bundle.files === undefined ? [] : bundle.files;
      if (!Array.isArray(current) || !current.every(isBundleScript)) {
        throw new Error("Existing files must be an array of objects with name and text strings.");
      }
      const files = await mergeBundleScripts(current, selected);
      if (!picker.current) return;
      if (editorVersion.current !== version) {
        throw new Error("JSON changed while reading scripts. Add them again to use the latest values.");
      }
      const updated = { ...bundle, files };
      onChange(JSON.stringify(field === "bundle" ? updated : { ...request, bundle: updated }, null, 2));
    } catch (cause) {
      if (picker.current) setError(cause instanceof Error ? cause.message : "Could not read script files.");
    } finally {
      if (picker.current) setReading(false);
    }
  }

  return (
    <div className="space-y-1">
      <input ref={picker} type="file" accept=".ini,.txt" multiple hidden onChange={(event) => {
        const selected = Array.from(event.currentTarget.files ?? []);
        event.currentTarget.value = "";
        void addScripts(selected);
      }} />
      <Button type="button" variant="outline" size="sm" disabled={disabled || reading} onClick={() => picker.current?.click()}>
        <Paperclip aria-hidden="true" /> Add scripts
      </Button>
      {reading && <p role="status" className="text-xs text-muted-foreground">Reading scripts...</p>}
      {error && <p role="alert" className="break-words text-xs text-destructive">{error}</p>}
    </div>
  );
}