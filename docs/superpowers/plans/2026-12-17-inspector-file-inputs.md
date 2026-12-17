# Inspector File Inputs Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Attach readable documents in Inspector Chat and import UTF-8 files into marked Tools strings.

**Architecture:** Keep extracted documents in Chat's draft and message flow, separate from Script Audit validation. Resolve a property-level marker in the existing Tools form and reuse the file-to-editor workflow.

**Tech Stack:** React, TypeScript, Vite, Playwright, Rust, and Schemars.

**Spec:** [Inspector File Inputs Design](../specs/2026-12-17-inspector-file-inputs-design.md).

## Global Constraints

Use the limits and formats in the spec. No deployment, DB operations, automatic tool calls, raw document transfer, or commits. Keep earlier worktree changes.

## Review Focus

- A marker on a non-string, an enum, or an unrelated unmarked field must not enable a file picker.
- A rejected text file must leave the argument unchanged.
- An unreadable or oversize document must leave the prior Chat draft intact.
- Removing a file, switching servers, or sending the message must not leak a draft into another request.
- A mixed batch must include documents in Chat context but exclude them from INI validation.

## Tools

- [x] Extend `apps/web/e2e/mcp-use.spec.ts` to exercise a marked string, a wrong-type marker, and unmarked fields. Assert exact file content, an unchanged argument after rejection, and no automatic execution. Run the focused regression and confirm it fails on the missing picker.
- [x] Resolve `x-inspector-text-upload` in the Tools form, reuse the bounded UTF-8 file reader, and rerun the regression.
- [x] Add a focused Rust schema-only test for `LogQuery.log`, confirm it fails, then publish the marker and rerun it without a database.

## Chat

- [x] Extend the mocked-provider attachment test in `apps/web/e2e/accounts.spec.ts` with small PDF and DOCX fixtures and a plain document. Assert the model receives extracted text, invalid files preserve the draft, and bundle validation gets only scripts. Confirm the document assertion fails before implementation.
- [x] Add local, on-demand extraction with the specified bounds. Wire it to the existing composer controls, draft, and message history while keeping the old bundle-only path. Rerun the targeted attachment regression.
- [x] Document formats, limits, and the marker in `README.md`. Run targeted browser checks, web typecheck, production build, and patch whitespace checks.
