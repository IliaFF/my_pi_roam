import type { ToolExecutionResult } from "@earendil-works/pi-roam/v1/worker";

function field(value: unknown): string | undefined {
  if (typeof value !== "object" || value === null || !Object.hasOwn(value, "fullOutputPath")) return;
  const path = (value as Record<string, unknown>).fullOutputPath;
  return typeof path === "string" ? path : undefined;
}

/** A path from runtime-produced metadata only: never parse a filename from stdout or take it from arguments. */
export function spillOf(tool: string, result: Pick<ToolExecutionResult, "details" | "structuredOutput" | "diagnostics">): string | undefined {
  const shell = tool === "bash" || tool === "powershell";
  const path = shell ? field(result.structuredOutput) ?? result.diagnostics?.find((item) => item.code === "full_output")?.message.replace(/^Full output: /, "")
    : tool === "codemode" ? field(result.details) : undefined;
  if (path === undefined || path.length > 4096 || /[\x00-\x1f\x7f]/.test(path)) return;
  const normalized = path.replaceAll("\\", "/");
  if (!/^(?:\/[^/]|[a-zA-Z]:\/)/.test(normalized) || normalized.split("/").some((part) => part === "." || part === "..")) return;
  return (shell ? /\/pi-output-[A-Za-z0-9_-]+\.log$/ : /\/pi-codemode-[A-Za-z0-9_-]+\/output\.txt$/).test(normalized) ? path : undefined;
}
