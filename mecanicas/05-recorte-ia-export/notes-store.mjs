/**
 * Private on-device IndexedDB Note Storage + Markdown / JSON / PNG Exporters.
 * 100% local to the user's tablet/browser — never uploads personal notes to any server or public repo.
 */

const DB_NAME = "spen_study_notes_db_v1";
const STORE_NAME = "notes";
const FALLBACK_KEY = "spen_study_notes_fallback_v1";

function openDb() {
  return new Promise((resolve, reject) => {
    if (typeof indexedDB === "undefined") {
      reject(new Error("IndexedDB unavailable"));
      return;
    }
    const req = indexedDB.open(DB_NAME, 1);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORE_NAME)) {
        const store = db.createObjectStore(STORE_NAME, { keyPath: "id" });
        store.createIndex("updatedAt", "updatedAt", { unique: false });
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error || new Error("IndexedDB open error"));
  });
}

export function createEmptyNote(contextLabel = "") {
  const now = new Date();
  const id = `note_${now.getTime()}_${Math.random().toString(36).slice(2, 7)}`;
  const pad2 = (n) => String(n).padStart(2, "0");
  const stamp = `${now.getFullYear()}-${pad2(now.getMonth() + 1)}-${pad2(now.getDate())} ${pad2(now.getHours())}:${pad2(now.getMinutes())}`;
  return {
    id,
    title: contextLabel ? `${contextLabel}` : `Nota ${stamp}`,
    context: contextLabel || "",
    tag: "aprendizaje", // aprendizaje | duda | error | idea
    text: "",
    sketchDataUrl: "", // Freehand S-Pen canvas PNG dataURL
    attachments: [], // Array of { id, dataUrl, caption, createdAt }
    createdAt: now.toISOString(),
    updatedAt: now.toISOString(),
  };
}

export class NotesStore {
  constructor() {
    this._dbPromise = openDb().catch(() => null);
  }

  async listNotes() {
    const db = await this._dbPromise;
    if (!db) return this._listFallback();
    return new Promise((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, "readonly");
      const req = tx.objectStore(STORE_NAME).getAll();
      req.onsuccess = () => {
        const items = (req.result || []).sort((a, b) => (b.updatedAt || "").localeCompare(a.updatedAt || ""));
        resolve(items);
      };
      req.onerror = () => reject(req.error);
    });
  }

  async saveNote(note) {
    const clean = {
      ...note,
      updatedAt: new Date().toISOString(),
    };
    const db = await this._dbPromise;
    if (!db) return this._saveFallback(clean);
    return new Promise((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, "readwrite");
      tx.objectStore(STORE_NAME).put(clean);
      tx.oncomplete = () => resolve(clean);
      tx.onerror = () => reject(tx.error);
    });
  }

  async deleteNote(id) {
    const db = await this._dbPromise;
    if (!db) return this._deleteFallback(id);
    return new Promise((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, "readwrite");
      tx.objectStore(STORE_NAME).delete(id);
      tx.oncomplete = () => resolve(true);
      tx.onerror = () => reject(tx.error);
    });
  }

  async importNotesArray(notes) {
    if (!Array.isArray(notes)) return 0;
    let count = 0;
    for (const raw of notes) {
      if (!raw || typeof raw !== "object") continue;
      const base = createEmptyNote(raw.context || "");
      const merged = {
        ...base,
        ...raw,
        id: raw.id || base.id,
        attachments: Array.isArray(raw.attachments) ? raw.attachments : [],
      };
      await this.saveNote(merged);
      count++;
    }
    return count;
  }

  _listFallback() {
    try {
      const arr = JSON.parse(localStorage.getItem(FALLBACK_KEY) || "[]");
      return arr.sort((a, b) => (b.updatedAt || "").localeCompare(a.updatedAt || ""));
    } catch {
      return [];
    }
  }

  _saveFallback(note) {
    const arr = this._listFallback().filter((n) => n.id !== note.id);
    arr.unshift(note);
    try {
      localStorage.setItem(FALLBACK_KEY, JSON.stringify(arr));
    } catch {
      // ignore quota error
    }
    return note;
  }

  _deleteFallback(id) {
    const arr = this._listFallback().filter((n) => n.id !== id);
    try {
      localStorage.setItem(FALLBACK_KEY, JSON.stringify(arr));
    } catch {
      // ignore
    }
    return true;
  }
}

/**
 * Format one or all notes as clean, AI-readable Markdown (.md).
 */
export function exportNotesToMarkdown(notes, appTitle = "Eco Corazón · Apuntes S-Pen") {
  const lines = [
    `# ${appTitle}`,
    `> Exportado: ${new Date().toLocaleString("es-CL")}`,
    `> Total de notas: ${notes.length}`,
    "",
  ];
  for (const n of notes) {
    const tagLabel =
      n.tag === "error"
        ? "ERROR / CORREGIR"
        : n.tag === "duda"
          ? "DUDA / REVISAR"
          : n.tag === "idea"
            ? "IDEA / MEJORA"
            : "APRENDIZAJE";
    lines.push(`## [${tagLabel}] ${n.title || "Sin título"}`);
    lines.push(`- **Fecha:** ${n.updatedAt || n.createdAt || ""}`);
    if (n.context) lines.push(`- **Contexto:** ${n.context}`);
    if (n.attachments?.length) lines.push(`- **Capturas anotadas adjuntas:** ${n.attachments.length}`);
    if (n.sketchDataUrl) lines.push(`- **Incluye apunte a mano con S-Pen:** Sí`);
    lines.push("");
    lines.push(n.text ? n.text.trim() : "_(Sin texto escrito; ver dibujo/capturas adjuntas)_");
    lines.push("");
    lines.push("---");
    lines.push("");
  }
  return lines.join("\n");
}

/**
 * Trigger a clean browser download to the tablet's Downloads folder.
 */
export function triggerFileDownload(blobOrText, filename, mimeType = "text/plain;charset=utf-8") {
  const blob = blobOrText instanceof Blob ? blobOrText : new Blob([blobOrText], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  setTimeout(() => {
    a.remove();
    URL.revokeObjectURL(url);
  }, 500);
}

/**
 * Convert a Canvas or DataURL into a PNG Blob and copy it directly to the OS Clipboard
 * (feeds Samsung Galaxy Tab Edge Clipboard sidebar automatically on Android Chrome / Samsung Internet!).
 */
export async function copyCanvasToClipboard(canvas) {
  const blob = await new Promise((resolve) => canvas.toBlob((b) => resolve(b), "image/png"));
  if (!blob) return { ok: false, reason: "blob-failed" };

  if (navigator.clipboard && typeof window.ClipboardItem !== "undefined") {
    try {
      await navigator.clipboard.write([new window.ClipboardItem({ "image/png": blob })]);
      return { ok: true, blob };
    } catch (err) {
      return { ok: false, blob, reason: err?.message || "clipboard-denied" };
    }
  }
  return { ok: false, blob, reason: "clipboard-unsupported" };
}
