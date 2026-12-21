import React from "react";
export function Button({ variant, size, ...props }) {
  return <button {...props} />;
}
export function formatSelectionReference({
  relativePath,
  selection,
  selectedText,
}) {
  return (
    relativePath +
    ":" +
    selection.startLineNumber +
    "-" +
    selection.endLineNumber +
    "\n" +
    selectedText
  );
}
