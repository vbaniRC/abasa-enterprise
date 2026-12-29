"use client";

import { useEffect, useRef, useState } from "react";

import { ui } from "@/app/dashboard/_components/ModuleShell";
import type { CommunicationsCopy } from "@/app/dashboard/communications/_lib/i18n";
import { COMMUNICATION_PLACEHOLDERS } from "@/app/dashboard/communications/_lib/placeholders";
import { isSafeCommunicationHref } from "@/app/dashboard/communications/_lib/sanitize";

import styles from "./RichTextEditor.module.css";

export function RichTextEditor({
  value,
  onChange,
  copy,
  labelledBy,
}: {
  value: string;
  onChange: (html: string) => void;
  copy: CommunicationsCopy;
  labelledBy: string;
}) {
  const editorRef = useRef<HTMLDivElement>(null);
  const [linkUrl, setLinkUrl] = useState("");
  const [linkError, setLinkError] = useState<string | null>(null);

  useEffect(() => {
    const node = editorRef.current;
    if (!node) return;
    if (node.innerHTML !== value) {
      node.innerHTML = value;
    }
  }, [value]);

  function emit() {
    onChange(editorRef.current?.innerHTML ?? "");
  }

  function run(command: string, argument?: string) {
    editorRef.current?.focus();
    document.execCommand(command, false, argument);
    emit();
  }

  function applyLink() {
    if (!isSafeCommunicationHref(linkUrl)) {
      setLinkError(copy.errorUnsafeLink);
      return;
    }
    setLinkError(null);
    run("createLink", linkUrl.trim());
  }

  function insertPlaceholder(name: string) {
    editorRef.current?.focus();
    document.execCommand("insertText", false, `{{${name}}}`);
    emit();
  }

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap gap-2" role="toolbar" aria-label={copy.body}>
        <button type="button" className={ui.btnSecondary} onClick={() => run("bold")}>
          {copy.bold}
        </button>
        <button type="button" className={ui.btnSecondary} onClick={() => run("italic")}>
          {copy.italic}
        </button>
        <button type="button" className={ui.btnSecondary} onClick={() => run("underline")}>
          {copy.underline}
        </button>
        <button
          type="button"
          className={ui.btnSecondary}
          onClick={() => run("formatBlock", "p")}
        >
          {copy.paragraph}
        </button>
        <button
          type="button"
          className={ui.btnSecondary}
          onClick={() => run("formatBlock", "h2")}
        >
          {copy.heading}
        </button>
        <button
          type="button"
          className={ui.btnSecondary}
          onClick={() => run("insertOrderedList")}
        >
          {copy.orderedList}
        </button>
        <button
          type="button"
          className={ui.btnSecondary}
          onClick={() => run("insertUnorderedList")}
        >
          {copy.unorderedList}
        </button>
        <button type="button" className={ui.btnSecondary} onClick={() => run("justifyLeft")}>
          {copy.alignLeft}
        </button>
        <button
          type="button"
          className={ui.btnSecondary}
          onClick={() => run("justifyCenter")}
        >
          {copy.alignCenter}
        </button>
        <button type="button" className={ui.btnSecondary} onClick={() => run("justifyRight")}>
          {copy.alignRight}
        </button>
      </div>
      <div className="flex flex-col gap-2 sm:flex-row">
        <label className={`${ui.label} flex-1`}>
          {copy.linkUrl}
          <input
            className={ui.input}
            value={linkUrl}
            onChange={(event) => setLinkUrl(event.target.value)}
          />
        </label>
        <button type="button" className={`${ui.btnSecondary} sm:mt-7`} onClick={applyLink}>
          {copy.applyLink}
        </button>
      </div>
      {linkError ? <p className="text-sm text-danger">{linkError}</p> : null}
      <label className={ui.label}>
        {copy.insertPlaceholder}
        <select
          className={ui.input}
          defaultValue=""
          onChange={(event) => {
            if (event.target.value) {
              insertPlaceholder(event.target.value);
              event.target.value = "";
            }
          }}
        >
          <option value="">{copy.insertPlaceholder}</option>
          {COMMUNICATION_PLACEHOLDERS.map((placeholder) => (
            <option key={placeholder} value={placeholder}>
              {`{{${placeholder}}}`}
            </option>
          ))}
        </select>
      </label>
      <div
        ref={editorRef}
        role="textbox"
        aria-multiline="true"
        aria-labelledby={labelledBy}
        contentEditable
        suppressContentEditableWarning
        className={`${styles.editor} min-h-[220px] rounded-2xl border border-panel bg-panel-inset px-4 py-3 text-sm text-heading focus:border-accent/60 focus:outline-none`}
        onInput={emit}
      />
    </div>
  );
}
