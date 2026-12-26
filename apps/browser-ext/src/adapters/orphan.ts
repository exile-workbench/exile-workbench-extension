// S33 R1, R13: whether a content script outlived its extension: after an update the old script's runtime loses its id and sendMessage throws "Extension context invalidated", so the page answers `updated`. Exports isOrphaned.

/** True when `runtime` lost its id; the typings call the id always present, so it is read as optional here. */
export const isOrphaned = (runtime: { readonly id?: string | undefined }): boolean =>
  runtime.id === undefined;
