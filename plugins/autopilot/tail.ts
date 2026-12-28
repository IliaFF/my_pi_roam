// Walk newest first across page boundaries. Only a typed compaction is transparent.
export type Event = "summary" | "final" | "own" | "foreign" | "reset" | "other";
export function tailCheck() {
  let foundFinal = false;
  return (event: Event): "match" | "other" | undefined => {
    if (event === "summary") return;
    if (!foundFinal) {
      if (event !== "final") return "other";
      foundFinal = true;
      return;
    }
    if (event === "own") return "match";
    if (event === "foreign" || event === "reset" || event === "final")
      return "other";
  };
}
