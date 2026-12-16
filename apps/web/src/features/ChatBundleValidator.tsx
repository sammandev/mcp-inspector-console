import { useState } from "react";
import { FileCheck, X } from "lucide-react";
import { Button } from "@/client/components/ui/button";
import { Dialog, DialogContent, DialogTitle, DialogTrigger } from "@/client/components/ui/dialog";

const maxBundleBytes = 1_048_576;
const fieldClass = "w-full min-w-0 rounded-md border bg-background px-2 py-1.5 text-sm";

type BundleArguments = {
  files: { name: string; text: string }[];
  dialect: string;
  selected_flow: string;
};

export function ChatBundleValidator({ connected, validate }: {
  connected: boolean;
  validate: (args: BundleArguments) => Promise<unknown>;
}) {
  const [files, setFiles] = useState<File[]>([]);
  const [dialect, setDialect] = useState("hh5k");
  const [flow, setFlow] = useState("");
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");
  const [result, setResult] = useState("");

  function addFiles(selected: File[]) {
    setError("");
    setResult("");
    if (selected.some((file) => !/\.(ini|txt)$/i.test(file.name))) {
      setError("Select only .ini or .txt files.");
      return;
    }
    const next = new Map(files.map((file) => [file.name.toLowerCase(), file]));
    for (const file of selected) next.set(file.name.toLowerCase(), file);
    if ([...next.values()].reduce((total, file) => total + file.size, 0) > maxBundleBytes) {
      setError("The selected scripts exceed 1 MiB in total.");
      return;
    }
    setFiles([...next.values()]);
  }

  async function submit() {
    if (!connected || pending || !files.length || !flow.trim()) return;
    setPending(true);
    setError("");
    setResult("");
    try {
      const decoder = new TextDecoder("utf-8", { fatal: true, ignoreBOM: true });
      const scripts = await Promise.all(files.map(async (file) => {
        try {
          return { name: file.name, text: decoder.decode(await file.arrayBuffer()) };
        } catch {
          throw new Error(`Could not read ${file.name} as UTF-8 text.`);
        }
      }));
      const response = await validate({ files: scripts, dialect, selected_flow: flow.trim() });
      setResult(JSON.stringify(response, null, 2) ?? "No result returned.");
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Bundle validation failed.");
    } finally {
      setPending(false);
    }
  }

  return (
    <div className="relative z-20 shrink-0 border-b px-3 py-1 sm:px-4">
      <Dialog>
        <DialogTrigger render={<Button type="button" size="sm" variant="outline" disabled={!connected} />}>
          <FileCheck /> Test Script Bundle
        </DialogTrigger>
        <DialogContent size="lg" className="max-h-[85dvh] overflow-y-auto">
          <DialogTitle>Test Script Bundle</DialogTitle>
          <form className="grid min-w-0 gap-4" onSubmit={(event) => { event.preventDefault(); void submit(); }}>
            <label className="grid gap-1 text-sm">
              Upload test scripts (.ini, .txt)
              <input
                aria-label="Upload test scripts"
                className={fieldClass}
                type="file"
                accept=".ini,.txt"
                multiple
                disabled={pending}
                onChange={(event) => {
                  addFiles(Array.from(event.currentTarget.files ?? []));
                  event.currentTarget.value = "";
                }}
              />
            </label>
            {files.length > 0 && (
              <ul aria-label="Selected test scripts" className="max-h-32 overflow-y-auto">
                {files.map((file) => (
                  <li key={file.name} className="flex min-w-0 items-center justify-between gap-2 text-sm">
                    <span className="truncate" title={file.name}>{file.name}</span>
                    <Button type="button" variant="ghost" size="icon-sm" aria-label={`Remove ${file.name}`} title={`Remove ${file.name}`} disabled={pending} onClick={() => {
                      setFiles(files.filter((selected) => selected !== file));
                      setError("");
                      setResult("");
                    }}><X /></Button>
                  </li>
                ))}
              </ul>
            )}
            <div className="grid gap-3 sm:grid-cols-2">
              <label className="grid gap-1 text-sm">
                Bundle dialect
                <select className={fieldClass} value={dialect} disabled={pending} onChange={(event) => { setDialect(event.target.value); setResult(""); }}>
                  <option value="hh5k">HH5K</option>
                  <option value="checker_legacy">Checker Legacy</option>
                </select>
              </label>
              <label className="grid gap-1 text-sm">
                Test flow
                <input className={fieldClass} value={flow} placeholder="[TEST FLOW:Normal]" maxLength={256} required disabled={pending} onChange={(event) => { setFlow(event.target.value); setResult(""); }} />
              </label>
            </div>
            {error && <p role="alert" className="break-words text-sm text-destructive">{error}</p>}
            {result && (
              <section aria-label="Bundle validation result" aria-live="polite" className="min-w-0">
                <h3 className="mb-1 text-sm font-medium">Bundle validation result</h3>
                <pre className="max-h-64 overflow-auto whitespace-pre-wrap break-words rounded-md border p-2 text-xs">{result}</pre>
              </section>
            )}
            <Button className="justify-self-end" type="submit" disabled={!connected || pending || !files.length || !flow.trim()}>
              {pending ? "Validating..." : "Validate Bundle"}
            </Button>
          </form>
        </DialogContent>
      </Dialog>
    </div>
  );
}