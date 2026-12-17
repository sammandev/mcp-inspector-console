import { useRef, useState } from "react";
import { ArrowRight, FileCheck, FileText, Paperclip, X } from "lucide-react";
import { Button } from "@/client/components/ui/button";
import { downloadJSON } from "@/client/utils/jsonUtils";
import { mergeBundleScripts, type BundleScript } from "./BundleScriptUpload.js";
import { isBundleScriptName, mergeChatTextFiles, type ChatTextFile } from "./ChatTextFiles.js";
import { StyledSelect } from "./StyledSelect.js";

const mainFlowName = "main_flow.ini";
const fieldClass = "min-w-0 w-full";
export const bundleToolName = "validate_ini_bundle";

type BundleArguments = {
  files: BundleScript[];
  dialect: string;
  selected_flow: string;
};

function getTestFlows(files: BundleScript[]) {
  const ordered = [...files].sort((left, right) =>
    Number(right.name.toLowerCase() === mainFlowName) - Number(left.name.toLowerCase() === mainFlowName));
  const flows = new Map<string, { header: string; inMain: boolean }>();
  for (const file of ordered) {
    const inMain = file.name.toLowerCase() === mainFlowName;
    for (const line of file.text.split(/\r?\n/)) {
      const header = line.trim();
      const match = /^\[\s*TEST\s+FLOW\s*:\s*(.+)\]$/i.exec(header);
      if (!match?.[1].split(/#SKU:/i, 1)[0].trim()) continue;
      const key = header.slice(1, -1).trim().toLowerCase();
      if (!flows.has(key)) flows.set(key, { header, inMain });
    }
  }
  return [...flows.values()];
}

export function useBundleValidation({ serverId, connected, chatConnected, validate, openInTools }: {
  serverId?: string;
  connected: boolean;
  chatConnected: boolean;
  validate: (args: BundleArguments) => Promise<unknown>;
  openInTools: () => void;
}) {
  const picker = useRef<HTMLInputElement>(null);
  const [files, setFiles] = useState<BundleScript[]>([]);
  const [draft, setDraft] = useState<{ serverId?: string; files: ChatTextFile[] }>();
  const chatFiles = draft?.serverId === serverId ? draft?.files ?? [] : [];
  const [dialect, setDialect] = useState("standard");
  const [flow, setFlow] = useState("");
  const [pending, setPending] = useState(false);
  const [reading, setReading] = useState(false);
  const [attachmentError, setAttachmentError] = useState("");
  const [validationError, setValidationError] = useState("");
  const [result, setResult] = useState<unknown>();
  const flows = getTestFlows(files);
  const selectedFlow = flows.some((option) => option.inMain && option.header === flow) ? flow : "";
  const hasMainFile = files.some((file) => file.name.toLowerCase() === mainFlowName);
  const busy = pending || reading;
  const canValidate = connected && !busy && hasMainFile && !!selectedFlow;

  async function addScripts(selected: File[], forChat = false) {
    if (!(forChat ? chatConnected : connected) || busy || !selected.length) return;
    setAttachmentError("");
    setReading(true);
    try {
      let decoded: BundleScript[];
      if (forChat) {
        const next = await mergeChatTextFiles(chatFiles, files, selected);
        setDraft({ serverId, files: next.files });
        if (!selected.some(({ name }) => isBundleScriptName(name))) return;
        decoded = next.scripts;
      } else {
        decoded = await mergeBundleScripts(files, selected);
        setDraft((current) => current && {
          ...current, files: current.files.filter((file) => !isBundleScriptName(file.name) || decoded.includes(file)),
        });
      }
      setFiles(decoded);
      if (!getTestFlows(decoded).some((option) => option.inMain && option.header === flow)) setFlow("");
      setValidationError("");
      setResult(undefined);
    } catch (cause) {
      setAttachmentError(cause instanceof Error ? cause.message : "Could not read the selected files.");
    } finally {
      setReading(false);
    }
  }

  async function submit() {
    if (!canValidate) return;
    setPending(true);
    setAttachmentError("");
    setValidationError("");
    setResult(undefined);
    try {
      setResult(await validate({
        files,
        dialect,
        selected_flow: selectedFlow,
      }) ?? null);
    } catch (cause) {
      setValidationError(cause instanceof Error ? cause.message : "Bundle validation failed.");
    } finally {
      setPending(false);
    }
  }

  function removeChatFiles(removed: ChatTextFile[]) {
    setDraft((current) => current && {
      ...current, files: current.files.filter((file) => !removed.includes(file)),
    });
    setAttachmentError("");
  }

  const fileList = (selectedFiles: ChatTextFile[], label: string) => selectedFiles.length > 0 && (
    <ul aria-label={label} className="flex min-w-0 flex-wrap gap-1.5">
      {selectedFiles.map((file) => (
        <li key={file.name} className="flex min-w-0 max-w-full items-center gap-1.5 rounded-md border pl-2">
          <FileText className="size-4 shrink-0 text-muted-foreground" />
          <span className="truncate" title={file.name}>{file.name}</span>
          <Button type="button" variant="ghost" size="icon-sm" aria-label={`Remove ${file.name}`} title={`Remove ${file.name}`} disabled={busy} onClick={() => {
            removeChatFiles([file]);
            if (!isBundleScriptName(file.name)) return;
            const remaining = files.filter((selected) => selected !== file);
            setFiles(remaining);
            if (!getTestFlows(remaining).some((option) => option.inMain && option.header === flow)) setFlow("");
            setValidationError("");
            setResult(undefined);
          }}><X /></Button>
        </li>
      ))}
    </ul>
  );
  const status = <>
    {reading && <p role="status">Reading files...</p>}
    {attachmentError && <p role="alert" className="break-words text-destructive">{attachmentError}</p>}
  </>;

  return {
    addChatFiles: (selected: File[]) => addScripts(selected, true),
    chatFiles,
    removeChatFiles,
    busy,
    chatControls: (showBundleShortcut: boolean) => chatFiles.length || attachmentError || reading ? (
      <section aria-label="Chat file attachments" className="mb-2 min-w-0 rounded-lg border bg-background p-2 text-sm">
        <div className="flex flex-wrap items-start gap-2">
          <div className="max-h-16 min-w-0 flex-1 basis-40 overflow-y-auto">{fileList(chatFiles, "Selected chat files")}</div>
          {showBundleShortcut && chatFiles.some(({ name }) => isBundleScriptName(name)) && (
            <Button type="button" variant="outline" size="sm" disabled={reading} onClick={openInTools}>
              Open in Tools <ArrowRight />
            </Button>
          )}
        </div>
        {status}
      </section>
    ) : null,
    workspace: (
      <section aria-label="INI bundle validator" className="h-full overflow-auto">
        <div className="mx-auto grid w-full max-w-5xl min-w-0 content-start gap-4 p-4 text-sm sm:p-6">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="text-base font-semibold">Validate INI Bundle</h2>
            <input ref={picker} type="file" accept=".ini,.txt" multiple hidden aria-label="Upload test scripts" onChange={(event) => {
              void addScripts(Array.from(event.currentTarget.files ?? []));
              event.currentTarget.value = "";
            }} />
            <Button type="button" size="sm" variant="outline" disabled={!connected || busy} onClick={() => picker.current?.click()}>
              <Paperclip /> Add scripts
            </Button>
          </div>
          {fileList(files, "Selected test scripts")}
          {files.length > 0 && (
            <>
              <div className="flex flex-wrap items-end gap-2">
                <label className="grid min-w-0 flex-1 basis-52 gap-1">
                  Test Flow
                  <StyledSelect
                    label="Test Flow"
                    className={fieldClass}
                    value={selectedFlow}
                    disabled={busy || !flows.length}
                    placeholder={flows.length ? "Select a test flow" : "No TEST FLOW headers found"}
                    options={flows.map(({ header, inMain }) => ({
                      value: header,
                      label: inMain ? header : `${header} (outside MAIN_FLOW.ini)`,
                      disabled: !inMain,
                    }))}
                    onValueChange={(value) => { setFlow(value); setValidationError(""); setResult(undefined); }}
                  />
                </label>
                <Button type="button" disabled={!canValidate} onClick={() => void submit()}>
                  <FileCheck /> {pending ? "Validating..." : "Validate Bundle"}
                </Button>
              </div>
              {!hasMainFile && <p className="text-muted-foreground">MAIN_FLOW.ini is required.</p>}
              <details>
                <summary className="w-fit cursor-pointer text-muted-foreground">Advanced</summary>
                <label className="mt-2 grid max-w-xs gap-1">
                  Script format
                  <StyledSelect
                    label="Script format"
                    className={fieldClass}
                    value={dialect}
                    disabled={busy}
                    options={[
                      { value: "standard", label: "Standard parser" },
                      { value: "checker_legacy", label: "Legacy checker compatibility" },
                    ]}
                    onValueChange={(value) => { setDialect(value); setValidationError(""); setResult(undefined); }}
                  />
                </label>
              </details>
            </>
          )}
          {!files.length && !reading && <p className="text-muted-foreground">No scripts attached. MAIN_FLOW.ini is required.</p>}
          {status}
          {validationError && <p role="alert" className="break-words text-destructive">{validationError}</p>}
          {result !== undefined && (
            <section aria-label="Bundle validation result" aria-live="polite" className="grid min-w-0 gap-2 border-t pt-2">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h3 className="font-medium">Bundle validation result</h3>
                <Button type="button" variant="outline" size="sm" onClick={() => downloadJSON(result, "bundle-validation.json")}>Download JSON</Button>
              </div>
              <BundleReport result={result} />
            </section>
          )}
        </div>
      </section>
    ),
  };
}

type Diagnostic = {
  code: string; severity: string; layer: string; message: string;
  file?: string | null; line?: number | null; field?: string | null; evidence?: string | null;
};

function object(value: unknown): Record<string, unknown> | undefined {
  return value && typeof value === "object" && !Array.isArray(value)
    ? value as Record<string, unknown> : undefined;
}

function isDiagnostic(value: unknown): value is Diagnostic {
  const record = object(value);
  return !!record && [record.code, record.severity, record.layer, record.message].every((field) => typeof field === "string")
    && [record.file, record.evidence].every((field) => field == null || typeof field === "string")
    && (record.line == null || typeof record.line === "number");
}

function BundleReport({ result }: { result: unknown }) {
  const envelope = object(result);
  const blocks = Array.isArray(envelope?.content) ? envelope.content : [];
  let report = object(envelope?.structuredContent) ?? envelope;
  const text = Array.isArray(report?.diagnostics) ? "" : blocks.map((block) => object(block)?.text).filter((value): value is string => typeof value === "string").join("\n");
  if (!Array.isArray(report?.diagnostics) && text) {
    try { report = object(JSON.parse(text)) ?? report; } catch { /* Plain-text tool result. */ }
  }
  if (!Array.isArray(report?.diagnostics)) {
    const message = object(report?.error)?.message ?? report?.message;
    return <p className="max-h-24 overflow-auto whitespace-pre-wrap break-words" role={envelope?.isError ? "alert" : undefined}>
      {typeof message === "string" ? message : text || "No structured validation report returned."}
    </p>;
  }
  return <DiagnosticReport report={report} diagnostics={report.diagnostics.filter(isDiagnostic)} />;
}

function DiagnosticReport({ report, diagnostics }: { report: Record<string, unknown>; diagnostics: Diagnostic[] }) {
  const [severity, setSeverity] = useState("");
  const [layer, setLayer] = useState("");
  const [file, setFile] = useState("");
  const groups = new Map<string, Diagnostic[]>();
  const severityOrder = ["error", "warning", "unsupported"];
  const severities = [...new Set(diagnostics.map((item) => item.severity))];
  const layers = [...new Set(diagnostics.map((item) => item.layer))].sort();
  const files = [...new Set(diagnostics.flatMap((item) => item.file ? [item.file] : []))].sort();
  const summary = severityOrder.flatMap((kind) => {
    const count = diagnostics.filter((item) => item.severity === kind).length;
    return count ? [`${count} ${kind === "unsupported" ? "unsupported checks" : `${kind}${count === 1 ? "" : "s"}`}`] : [];
  });
  const ordered = severityOrder.flatMap((kind) => diagnostics.filter((item) => item.severity === kind));
  ordered.push(...diagnostics.filter((item) => !severityOrder.includes(item.severity)));
  for (const item of ordered) {
    if ((severity && item.severity !== severity) || (layer && item.layer !== layer) || (file && item.file !== file)) continue;
    const key = `${item.severity}:${item.code}`;
    const group = groups.get(key) ?? [];
    group.push(item);
    groups.set(key, group);
  }
  return (
    <>
      <p className="font-medium capitalize">{[typeof report.status === "string" ? report.status : "Validation complete", ...summary].join(" · ")}</p>
      {report.runtime_verification === "unchecked" && report.hardware_verification === "unchecked" && (
        <p className="text-muted-foreground">Runtime and hardware checks were not performed.</p>
      )}
      {diagnostics.length > 0 && (
        <div className="grid gap-2 sm:grid-cols-3">
          <ReportFilter label="Severity" value={severity} options={severities} onChange={setSeverity} />
          <ReportFilter label="Validation layer" value={layer} options={layers} onChange={setLayer} />
          <ReportFilter label="File" value={file} options={files} onChange={setFile} />
        </div>
      )}
      <div className="grid min-w-0 gap-1">
        {[...groups.values()].map((items) => (
          <details key={`${items[0].severity}:${items[0].code}`} className="min-w-0 rounded-md border px-2 py-1">
            <summary className="cursor-pointer break-all"><span>{items[0].code}</span> ({items.length} · {items[0].severity})</summary>
            <ul className="divide-y">
              {items.map((item, index) => (
                <li key={index} className="grid gap-1 py-2 break-words">
                  {item.file && <span className="font-mono text-xs text-muted-foreground">{item.file}{item.line != null ? `:${item.line}` : ""}</span>}
                  <span>{item.message}</span>
                  {item.evidence && <details><summary className="cursor-pointer text-xs">Evidence</summary><pre className="max-h-24 overflow-auto whitespace-pre-wrap break-words text-xs">{item.evidence}</pre></details>}
                </li>
              ))}
            </ul>
          </details>
        ))}
        {!groups.size && <p className="text-muted-foreground">{diagnostics.length ? "No matching diagnostics." : "No diagnostics."}</p>}
      </div>
    </>
  );
}

function ReportFilter({ label, value, options, onChange }: {
  label: string; value: string; options: string[]; onChange: (value: string) => void;
}) {
  const filterPrefix = "filter:";
  return <label className="grid min-w-0 gap-1">{label}
    <StyledSelect
      label={label}
      className={fieldClass}
      value={value ? `${filterPrefix}${value}` : "all"}
      options={[
        { value: "all", label: "All" },
        ...options.map((option) => ({ value: `${filterPrefix}${option}`, label: option })),
      ]}
      onValueChange={(next) => onChange(next === "all" ? "" : next.slice(filterPrefix.length))}
    />
  </label>;
}